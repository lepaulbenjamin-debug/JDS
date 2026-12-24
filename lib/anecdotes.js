// Les quiz personnalisés : récolter des anecdotes sur une personne, ou sur
// chacun de ceux qui joueront, puis en faire des questions.
//
// Trois rôles, et chacun ne voit que ce qui le regarde :
//
//   l'organisateur  crée le quiz, lit les anecdotes, écrit les questions ;
//   les proches     ouvrent le lien de dépôt et déposent. Ils ne lisent jamais
//                   celles des autres : ils joueront, eux aussi. Ils voient en
//                   revanche combien chacun en a, pour équilibrer ;
//   les personnes   dont on parle n'ont rien demandé. Ces anecdotes sont des
//                   données personnelles sur des tiers, et c'est eux que
//                   protègent la durée de vie, la clé à part et l'effacement.
//
// D'où deux secrets et non un : l'identifiant du quiz, qui circule dans une
// conversation et ne permet que de déposer, et la clé de l'organisateur, qui
// ouvre tout et ne quitte pas son lien à lui. Seule l'empreinte de cette clé est
// gardée ici, comme pour les sessions des comptes.
//
// Un compte peut remplacer cette clé : le quiz retient à quel compte il est, et
// une session ouverte sur ce compte suffit. La clé, elle, n'y est jamais copiée.
//
// Tout passe en POST, l'identifiant compris : dans une adresse, il finirait
// dans les journaux de l'hébergeur.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  compteDuJeton, compteExiste, lireLeJeton, quizDuCompte, rangerLesQuiz,
} from './comptes.js';
import { aDroitALaVoix, faireParler, texteDit } from './voix-perso.js';
import { onDevineQui, recitDe, RETARD } from '../web/quiz/js/perso.js';

/* --- Constantes ----------------------------------------------------------- */

// Compté depuis la création et jamais prolongé : le temps de préparer un
// anniversaire, pas de constituer un dossier sur quelqu'un.
export const DUREE_JOURS = 60;
const DUREE_MS = DUREE_JOURS * 24 * 3600 * 1000;

export const PERSONNES_MAX = 20;
export const ANECDOTES_MAX = 100;
export const ANECDOTE_MIN = 10;
export const ANECDOTE_MAX = 300;           // lue à la révélation : plus long, la table décroche
export const RECIT_MAX = 400;              // l'anecdote relue : « cette personne » est plus long qu'un prénom
export const QUESTION_MAX = 160;
export const REPONSE_MAX = 90;             // ce qui tient sur un bouton de téléphone
const PRENOM_MAX = 30;

// Par adresse IP et par heure. Large sur les dépôts, et c'est voulu : toute une
// famille derrière la même box n'a qu'une adresse.
const CREATIONS_PAR_HEURE = 10;
const DEPOTS_PAR_HEURE = 40;
// Deux clips par anecdote : de quoi faire deux grands quiz par jour, pas un studio.
const CLIPS_PAR_JOUR = 400;

const erreur = (status, message) => Object.assign(new Error(message), { status });

/* --- Stockage ------------------------------------------------------------- */

// Un quiz est une table de champs : `quiz` pour la fiche, `p:…` par personne,
// `a:…` par anecdote, `q:…` par question. Un champ par dépôt, et non une liste relue puis réécrite :
// deux téléphones qui envoient au même instant s'effaceraient l'un l'autre.

function stockageMemoire() {
  const tables = new Map();                // clé → { champs, expire }
  const compteurs = new Map();
  const vivante = (cle) => {
    const table = tables.get(cle);
    if (table && table.expire > Date.now()) return table;
    tables.delete(cle);
    return null;
  };

  return {
    kind: 'memory',
    async lire(cle) {
      const table = vivante(cle);
      return table ? structuredClone(table.champs) : null;
    },
    async ecrire(cle, champs, expire) {
      const table = vivante(cle) ?? { champs: {} };
      Object.assign(table.champs, structuredClone(champs));
      table.expire = expire;
      tables.set(cle, table);
    },
    async retirer(cle, ...champs) {
      const table = vivante(cle);
      for (const champ of champs) if (table) delete table.champs[champ];
    },
    async supprimer(cle) {
      tables.delete(cle);
    },
    async compter(cle, ttl) {
      const c = compteurs.get(cle);
      const suivant = c && c.expire > Date.now()
        ? { n: c.n + 1, expire: c.expire } : { n: 1, expire: Date.now() + ttl * 1000 };
      compteurs.set(cle, suivant);
      return suivant.n;
    },
  };
}

function stockageRedis(url, token) {
  const appel = async (commande) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(commande),
    });
    if (!res.ok) throw new Error(`Redis ${res.status}`);
    return (await res.json()).result;
  };

  return {
    kind: 'redis',
    async lire(cle) {
      const plat = await appel(['HGETALL', cle]);
      // Upstash rend soit un objet, soit la liste plate de Redis.
      const brut = Array.isArray(plat)
        ? Object.fromEntries(plat.reduce((p, v, i) => (i % 2 ? p : [...p, [v, plat[i + 1]]]), []))
        : plat ?? {};
      const champs = Object.entries(brut);
      return champs.length ? Object.fromEntries(champs.map(([k, v]) => [k, JSON.parse(v)])) : null;
    },
    async ecrire(cle, champs, expire) {
      await appel(['HSET', cle, ...Object.entries(champs).flatMap(([k, v]) => [k, JSON.stringify(v)])]);
      // Reposée à chaque écriture, toujours à la même date : un dépôt qui
      // croiserait un effacement recréerait sinon une table sans fin de vie.
      await appel(['EXPIREAT', cle, String(Math.floor(expire / 1000))]);
    },
    async retirer(cle, ...champs) {
      await appel(['HDEL', cle, ...champs]);
    },
    async supprimer(cle) {
      await appel(['DEL', cle]);
    },
    async compter(cle, ttl) {
      const n = await appel(['INCR', cle]);
      if (n === 1) await appel(['EXPIRE', cle, String(ttl)]);
      return n;
    },
  };
}

let stockage = null;
function coffre() {
  if (stockage) return stockage;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  stockage = url && token ? stockageRedis(url, token) : stockageMemoire();
  return stockage;
}

/* --- Outils --------------------------------------------------------------- */

const jeton = (octets) => randomBytes(octets).toString('base64url');
const empreinte = (secret) => createHash('sha256').update(String(secret)).digest('hex');

function memeEmpreinte(secret, attendue) {
  const a = Buffer.from(empreinte(secret));
  const b = Buffer.from(String(attendue ?? ''));
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Un texte venu du réseau, ramené à une ligne. Les caractères de contrôle et
 * ceux qui retournent le sens de lecture partent : ils ne servent qu'à faire
 * afficher autre chose que ce qui est écrit. L'échappement HTML, lui, se fait à
 * l'affichage, qui ne passe que par `textContent`.
 */
const net = (valeur) => (typeof valeur === 'string' ? valeur : '')
  .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
  .replace(/[\p{Cc}\s]+/gu, ' ')
  .trim();

function texteBorne(valeur, max, quoi, min = 1) {
  const propre = net(valeur);
  if (propre.length < min) {
    throw erreur(400, min > 1 ? `${quoi} : ${min} caractères au moins.` : `${quoi} : il manque.`);
  }
  // Refusé et non coupé : une anecdote tronquée en silence perd sa chute.
  if (propre.length > max) throw erreur(400, `${quoi} : ${max} caractères au plus.`);
  return propre;
}

const cleDe = (id) => `quizroom:perso:${id}`;

async function limiter(ip, quoi, max) {
  if (!ip) return;
  const n = await coffre().compter(`quizroom:perso-ip:${quoi}:${empreinte(ip).slice(0, 24)}`, 3600);
  if (n > max) throw erreur(429, 'Beaucoup d’envois depuis cette connexion. Réessaie dans une heure.');
}

async function lireLeQuiz(id) {
  const propre = String(id ?? '');
  const table = /^[\w-]{16}$/.test(propre) ? await coffre().lire(cleDe(propre)) : null;
  // Sans sa fiche, une table n'est que le reste d'un quiz effacé.
  if (!table?.quiz) throw erreur(404, 'Ce quiz n’existe pas, ou il a été effacé.');
  return { id: propre, table, quiz: table.quiz };
}

async function lireEnOrganisateur({ id, cle, session }) {
  const lu = await lireLeQuiz(id);
  if (memeEmpreinte(cle, lu.quiz.cle)) return lu;
  const compte = lu.quiz.compte ? await compteDuJeton(session) : null;
  if (compte?.id !== lu.quiz.compte || !compte) throw erreur(403, 'Ce lien ne permet pas de gérer ce quiz.');
  return lu;
}

const rangees = (table, prefixe) => Object.entries(table)
  .filter(([champ]) => champ.startsWith(prefixe))
  .map(([champ, valeur]) => ({ id: champ.slice(prefixe.length), ...valeur }));

// Une anecdote arrivée pendant qu'on retirait sa personne n'est à personne.
const anecdotesDe = (table) => rangees(table, 'a:')
  .filter((a) => table[`p:${a.sur}`])
  .sort((a, b) => a.date - b.date);

/** Les personnes du quiz, et combien d'anecdotes chacune a déjà. */
function personnesDe(table) {
  const anecdotes = anecdotesDe(table);
  return rangees(table, 'p:')
    .sort((a, b) => a.rang - b.rang)
    .map(({ id, nom }) => ({ id, nom, nombre: anecdotes.filter((a) => a.sur === id).length }));
}

/** De nouvelles personnes, prêtes à écrire. Deux « Léa » ne se distingueraient pas. */
function nouvellesPersonnes(noms, table = {}) {
  const presentes = rangees(table, 'p:');
  const liste = (Array.isArray(noms) ? noms : []).slice(0, PERSONNES_MAX + 1)
    .map((nom) => texteBorne(nom, PRENOM_MAX, 'Le prénom'));
  if (!liste.length) throw erreur(400, 'Il faut au moins un prénom.');
  if (presentes.length + liste.length > PERSONNES_MAX) throw erreur(400, `${PERSONNES_MAX} personnes au plus.`);
  const vus = new Set(presentes.map((p) => p.nom.toLocaleLowerCase('fr')));
  for (const nom of liste) {
    const cle = nom.toLocaleLowerCase('fr');
    if (vus.has(cle)) throw erreur(400, `${nom} est déjà dans la liste. Ajoute une initiale pour distinguer.`);
    vus.add(cle);
  }
  const depuis = Math.max(0, ...presentes.map((p) => p.rang)) + 1;
  return Object.fromEntries(liste.map((nom, i) => [
    `p:${randomBytes(4).toString('hex')}`, { nom, rang: depuis + i },
  ]));
}

function anecdoteDe(table, numero) {
  const id = String(numero ?? '');
  if (!Object.hasOwn(table, `a:${id}`)) throw erreur(404, 'Cette anecdote n’existe plus.');
  return { id, ...table[`a:${id}`] };
}

/* --- Les gestes ----------------------------------------------------------- */

async function creer({ personnes, organisateur }, { ip }) {
  const champs = nouvellesPersonnes(personnes);
  const quiz = {
    organisateur: texteBorne(organisateur, PRENOM_MAX, 'Ton prénom'),
    ouvert: true,
    cree: Date.now(),
    expire: Date.now() + DUREE_MS,
    // L'identifiant du quiz dans le jeu. À part de celui du lien : il se lit
    // dans l'adresse de la page, et part sur le relais avec chaque question.
    pack: `perso-${randomBytes(5).toString('hex')}`,
  };
  await limiter(ip, 'creation', CREATIONS_PAR_HEURE);
  const id = jeton(12);
  const cle = jeton(18);
  await coffre().ecrire(cleDe(id), { quiz: { ...quiz, cle: empreinte(cle) }, ...champs }, quiz.expire);
  return { id, cle, expire: quiz.expire };
}

/** Ce que voit un proche qui ouvre le lien. Surtout pas les anecdotes. */
async function voir({ id }) {
  const { quiz, table } = await lireLeQuiz(id);
  return {
    personnes: personnesDe(table),
    organisateur: quiz.organisateur,
    ouvert: quiz.ouvert,
    expire: quiz.expire,
  };
}

async function deposer({ id, sur, texte, auteur, site }, { ip }) {
  // Le pot de miel du formulaire de contact : on remercie, et on jette.
  if (net(site)) return { numero: null, retrait: null };

  const { quiz, table } = await lireLeQuiz(id);
  if (!quiz.ouvert) throw erreur(409, 'La récolte est terminée.');
  if (anecdotesDe(table).length >= ANECDOTES_MAX) {
    throw erreur(409, `Ce quiz a déjà ses ${ANECDOTES_MAX} anecdotes.`);
  }
  const cible = personnesDe(table).find((p) => p.id === sur);
  if (!cible) throw erreur(400, 'Choisis d’abord de qui tu parles.');
  const propre = texteBorne(texte, ANECDOTE_MAX, 'L’anecdote', ANECDOTE_MIN);
  const signature = net(auteur).slice(0, PRENOM_MAX);
  await limiter(ip, 'depot', DEPOTS_PAR_HEURE);

  // De quoi reprendre SON anecdote, et elle seule, depuis le même téléphone.
  const retrait = jeton(12);
  const numero = randomBytes(5).toString('hex');
  await coffre().ecrire(cleDe(id), {
    [`a:${numero}`]: {
      sur: cible.id, texte: propre, auteur: signature, date: Date.now(), retrait: empreinte(retrait),
    },
  }, quiz.expire);
  return { numero, retrait };
}

async function retirer({ id, numero, retrait }) {
  const { table } = await lireLeQuiz(id);
  const anecdote = anecdoteDe(table, numero);
  if (!memeEmpreinte(retrait, anecdote.retrait)) throw erreur(403, 'Cette anecdote n’est pas la tienne.');
  await coffre().retirer(cleDe(id), `a:${anecdote.id}`, `q:${anecdote.id}`);
  return { ok: true };
}

async function gerer(demande) {
  const { quiz, table } = await lireEnOrganisateur(demande);
  const { cle, compte, ...fiche } = quiz;
  return {
    ...fiche,
    range: Boolean(compte),
    voix: aDroitALaVoix(await compteDuJeton(demande.session)),
    personnes: personnesDe(table),
    anecdotes: anecdotesDe(table).map(({ retrait, ...a }) => ({ ...a, question: table[`q:${a.id}`] ?? null })),
  };
}

/**
 * Une anecdote devient une question. À plusieurs, son texte suffit : on devine de
 * qui elle parle, et les autres personnes du quiz font les mauvaises réponses.
 * Sur une seule personne, il faut un énoncé, la bonne réponse et trois fausses.
 */
async function preparer(demande) {
  const { id, quiz, table } = await lireEnOrganisateur(demande);
  const anecdote = anecdoteDe(table, demande.numero);
  const { texte, bonne, fausses } = demande.question ?? {};

  if (fausses === undefined && personnesDe(table).length > 1) {
    const question = { texte: texteBorne(texte, RECIT_MAX, 'L’anecdote', ANECDOTE_MIN) };
    await coffre().ecrire(cleDe(id), { [`q:${anecdote.id}`]: question }, quiz.expire);
    return { question };
  }
  if (!Array.isArray(fausses) || fausses.length !== 3) throw erreur(400, 'Il faut trois fausses réponses.');

  const question = {
    texte: texteBorne(texte, QUESTION_MAX, 'La question'),
    bonne: texteBorne(bonne, REPONSE_MAX, 'La bonne réponse'),
    fausses: fausses.map((f, i) => texteBorne(f, REPONSE_MAX, `La fausse réponse ${i + 1}`)),
  };
  const toutes = [question.bonne, ...question.fausses].map((r) => r.toLocaleLowerCase('fr'));
  if (new Set(toutes).size < 4) throw erreur(400, 'Deux réponses sont identiques.');

  await coffre().ecrire(cleDe(id), { [`q:${anecdote.id}`]: question }, quiz.expire);
  return { question };
}

async function ecarter(demande) {
  const { id, table } = await lireEnOrganisateur(demande);
  const anecdote = anecdoteDe(table, demande.numero);
  await coffre().retirer(cleDe(id), `a:${anecdote.id}`, `q:${anecdote.id}`);
  return { ok: true };
}

async function ajouter(demande) {
  const { id, quiz, table } = await lireEnOrganisateur(demande);
  await coffre().ecrire(cleDe(id), nouvellesPersonnes(demande.personnes, table), quiz.expire);
  return { ok: true };
}

/** Quelqu'un ne veut pas en être : il part avec tout ce qu'on a raconté sur lui. */
async function enlever(demande) {
  const { id, table } = await lireEnOrganisateur(demande);
  const personnes = personnesDe(table);
  if (!personnes.some((p) => p.id === demande.personne)) throw erreur(404, 'Cette personne n’est plus dans le quiz.');
  if (personnes.length === 1) throw erreur(409, 'Il faut garder au moins une personne.');
  const siennes = rangees(table, 'a:').filter((a) => a.sur === demande.personne);
  await coffre().retirer(cleDe(id), `p:${demande.personne}`, ...siennes.flatMap((a) => [`a:${a.id}`, `q:${a.id}`]));
  return { ok: true };
}

async function ouvrir(demande) {
  const { id, quiz } = await lireEnOrganisateur(demande);
  const ouvert = Boolean(demande.ouvert);
  await coffre().ecrire(cleDe(id), { quiz: { ...quiz, ouvert } }, quiz.expire);
  return { ouvert };
}

/** L'organisateur a voulu lire : il connaît les réponses, et le jeu en tient compte. */
async function lire(demande) {
  const { id, quiz } = await lireEnOrganisateur(demande);
  await coffre().ecrire(cleDe(id), { quiz: { ...quiz, lu: true } }, quiz.expire);
  return { lu: true };
}

async function exigerUnCompte(session) {
  const compte = await compteDuJeton(session);
  if (!compte) throw erreur(401, 'Connecte-toi à ton compte.');
  return compte;
}

/** L'organisateur, son lien en main, range le quiz dans son compte. */
async function ranger({ id, cle, session }) {
  const lu = await lireEnOrganisateur({ id, cle });      // la clé, et elle seule
  const compte = await exigerUnCompte(session);
  const { quiz } = lu;
  if (quiz.compte && quiz.compte !== compte.id && await compteExiste(quiz.compte)) {
    throw erreur(409, 'Ce quiz est déjà dans un autre compte.');
  }
  const autres = (await quizDuCompte(compte.id)).filter((q) => q.id !== lu.id);
  await rangerLesQuiz(compte.id, [...autres, { id: lu.id, expire: quiz.expire }]);
  await coffre().ecrire(cleDe(lu.id), { quiz: { ...quiz, compte: compte.id } }, quiz.expire);
  return { range: true };
}

/** Les quiz du compte. Ceux qu'on a effacés depuis sortent de la liste. */
async function miens({ session }) {
  const compte = await exigerUnCompte(session);
  const notes = await quizDuCompte(compte.id);
  const tables = await Promise.all(notes.map((q) => coffre().lire(cleDe(q.id))));
  const vivants = notes.map((q, i) => ({ ...q, table: tables[i] }))
    .filter(({ table }) => table?.quiz?.compte === compte.id);
  if (vivants.length < notes.length) {
    await rangerLesQuiz(compte.id, vivants.map(({ id, expire }) => ({ id, expire })));
  }
  return {
    quiz: vivants.map(({ id, expire, table }) => ({
      id, expire, personnes: personnesDe(table).map((p) => p.nom),
    })),
  };
}

/**
 * Fait lire une anecdote par l'animateur. Le texte est composé ici, jamais reçu :
 * cette route ne doit pas devenir une voix gratuite pour dire n'importe quoi.
 */
async function parler(demande) {
  const { table } = await lireEnOrganisateur(demande);
  const compte = await exigerUnCompte(demande.session);
  if (!aDroitALaVoix(compte)) throw erreur(403, 'La voix n’est pas ouverte à ce compte.');
  const personnes = personnesDe(table);
  if (!onDevineQui(personnes)) throw erreur(409, 'La voix ne lit que les quiz où l’on devine de qui on parle.');
  const pique = demande.quoi === 'retard' ? RETARD[demande.rang] : null;
  const anecdote = demande.quoi === 'retard' ? null : anecdoteDe(table, demande.numero);
  const { nom } = personnes.find((p) => p.id === (anecdote ? anecdote.sur : demande.numero)) ?? {};
  if (!nom || !(pique || ['question', 'reponse'].includes(demande.quoi))) throw erreur(400, 'Rien à lire ici.');
  const n = await coffre().compter(`quizroom:perso-voix:${compte.id}`, 24 * 3600);
  if (n > CLIPS_PAR_JOUR) throw erreur(429, 'Beaucoup d’enregistrements aujourd’hui. Reprends demain.');

  if (pique) return faireParler(pique.replaceAll('{nom}', nom));
  const recit = recitDe({ ...anecdote, question: table[`q:${anecdote.id}`] ?? null }, nom);
  const rang = anecdotesDe(table).findIndex((a) => a.id === anecdote.id);
  return faireParler(texteDit(demande.quoi, { recit, nom, rang }));
}

async function supprimer(demande) {
  const { id } = await lireEnOrganisateur(demande);
  await coffre().supprimer(cleDe(id));
  return { ok: true };
}

/* --- La route ------------------------------------------------------------- */

const GESTES = {
  creer, voir, deposer, retirer, gerer, preparer, ecarter, ajouter, enlever, ouvrir, lire, ranger, miens, parler,
  supprimer,
};

/** POST /api/anecdotes, le geste dans `action`. Rend toujours `{ status, body }`. */
export async function handleAnecdotesRequest({ method, body, headers }) {
  if (method !== 'POST') return { status: 405, body: { error: 'Méthode non permise.' } };
  const demande = {
    ...(body && typeof body === 'object' ? body : {}),
    // Le jeton du compte ne voyage que dans son en-tête, comme partout ailleurs.
    session: lireLeJeton(headers, null),
  };
  const geste = Object.hasOwn(GESTES, String(demande.action)) ? GESTES[demande.action] : null;
  if (!geste) return { status: 404, body: { error: 'Action inconnue.' } };

  // Ne sert qu'aux compteurs horaires, et n'y entre que hachée.
  const ip = String(headers?.['x-forwarded-for'] ?? '').split(',')[0].trim();
  try {
    return { status: 200, body: await geste(demande, { ip }) };
  } catch (e) {
    const status = e?.status ?? 500;
    if (status >= 500) console.error('[anecdotes]', e);
    return {
      status,
      body: { error: status >= 500 ? 'Le service a rencontré un problème. Réessaie.' : e.message },
    };
  }
}
