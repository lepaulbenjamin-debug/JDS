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
// Il faut un compte pour créer un quiz, et ce compte peut remplacer la clé : le
// quiz retient à qui il est, et une session ouverte suffit. Les quiz d'avant cette
// règle peuvent n'être à personne : leur clé les ouvre toujours. La clé, elle, n'y est jamais copiée.
//
// Depuis l'ouverture de la vente, un nouveau quiz se joue gratuitement avec cinq
// anecdotes, et en entier une fois payé. Le verrou est ICI : le navigateur ne
// reçoit que ces cinq-là, il n'a donc rien à cacher. Les quiz d'avant la vente ne
// portent pas `vente` et restent entiers.
//
// Tout passe en POST, l'identifiant compris : dans une adresse, il finirait
// dans les journaux de l'hébergeur.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  compteDuJeton, compteExiste, lireLeJeton, quizDuCompte, rangerLesQuiz,
} from './comptes.js';
import { modeDeVente, origineDe, ouvrirUneCaisse, PRIX_CENTIMES, PRODUIT } from './stripe.js';
import { iaDisponible, imaginer, relire } from './fausses-reponses.js';
import { noter } from './mesures.js';
import { aDroitALaVoix, faireParler, texteDit } from './voix-perso.js';
import { onDevineQui, recitDe, RETARD, sansLePrenom } from '../web/quiz/js/perso.js';

/* --- Constantes ----------------------------------------------------------- */

// Compté depuis la création : le temps de préparer un anniversaire, pas de
// constituer un dossier sur quelqu'un. Seul un achat repousse la date, une fois.
export const DUREE_JOURS = 60;
const JOUR_MS = 24 * 3600 * 1000;
const DUREE_MS = DUREE_JOURS * JOUR_MS;

export const GRATUITES = 5;                // anecdotes jouables sans payer
export const MOIS_PAYES = 6;               // à compter de l'achat
const REPIT_REMBOURSE_MS = 7 * JOUR_MS;    // remboursé après 60 jours : pas effacé sur-le-champ
const CAISSE_MS = 60 * 60 * 1000;          // Stripe veut entre 30 minutes et 24 heures

export const PERSONNES_MAX = 20;
export const ANECDOTES_MAX = 100;          // celles qui jouent : retirée du jeu, une anecdote rend sa place
export const GARDEES_MAX = 200;            // avec les retirées, qui restent là pour pouvoir revenir
export const ANECDOTE_MIN = 10;
export const ANECDOTE_MAX = 300;           // lue à la révélation : plus long, la table décroche
export const RECIT_MAX = 400;              // l'anecdote relue : « cette personne » est plus long qu'un prénom
export const QUESTION_MAX = 160;
export const REPONSE_MAX = 90;             // ce qui tient sur un bouton de téléphone
const PRENOM_MAX = 30;
export const NOM_MAX = 40;                 // un titre : il tient sur deux lignes de téléphone

// Par adresse IP et par heure. Large sur les dépôts, et c'est voulu : toute une
// famille derrière la même box n'a qu'une adresse.
const CREATIONS_PAR_HEURE = 10;
const DEPOTS_PAR_HEURE = 40;
// Deux clips par anecdote : de quoi faire deux grands quiz par jour, pas un studio.
const CLIPS_PAR_JOUR = 480;
// Pour un quiz payé, en tout. Le plus gros possible en demande 400 (cent anecdotes,
// vingt personnes) : il reste de quoi refaire ce qui a été corrigé. Le second
// plafond suit ce qui se paie vraiment, les caractères.
export const CLIPS_PAR_QUIZ = 480;
const SIGNES_PAR_QUIZ = 60_000;
const CAISSES_PAR_HEURE = 20;
// Chaque proposition de l'IA se paie, et n'importe qui peut créer un quiz : le
// plafond du jour, tous quiz confondus, est ce qui borne la facture.
export const PROPOSITIONS_PAR_HEURE = 40;
export const PROPOSITIONS_PAR_QUIZ = 150;
export const PROPOSITIONS_PAR_JOUR = 300;
// La relecture se fait par lots : cent anecdotes d'un coup dépasseraient la minute.
export const LOT = 10;
export const LOTS_PAR_QUIZ = 40;
export const LOTS_PAR_JOUR = 300;

const erreur = (status, message) => Object.assign(new Error(message), { status });

/* --- Stockage ------------------------------------------------------------- */

// Un quiz est une table de champs : `quiz` pour la fiche, `p:…` par personne,
// `a:…` par anecdote, `q:…` par question, `t:…` par relecture de l'IA. Un champ par dépôt, et non une liste relue puis réécrite :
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
    async prolonger(cle, expire) {
      const table = vivante(cle);
      if (table) table.expire = expire;
    },
    async supprimer(cle) {
      tables.delete(cle);
    },
    async compter(cle, ttl, pas = 1) {
      const c = compteurs.get(cle);
      const suivant = c && c.expire > Date.now()
        ? { n: c.n + pas, expire: c.expire } : { n: pas, expire: Date.now() + ttl * 1000 };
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
    async prolonger(cle, expire) {
      await appel(['EXPIREAT', cle, String(Math.floor(expire / 1000))]);
    },
    async supprimer(cle) {
      await appel(['DEL', cle]);
    },
    async compter(cle, ttl, pas = 1) {
      const n = await appel(['INCRBY', cle, String(pas)]);
      if (n === pas) await appel(['EXPIRE', cle, String(ttl)]);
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
const cleAchat = (paiement) => `quizroom:perso-achat:${paiement}`;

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
  // Payé ou remboursé, c'est l'achat qui dit la fin. Il a son champ à lui : les
  // gestes de l'organisateur réécrivent la fiche entière, et l'effaceraient.
  const quiz = { ...table.quiz, expire: table.paiement?.expire ?? table.quiz.expire };
  return { id: propre, table, quiz };
}

async function lireEnOrganisateur({ id, cle, session }) {
  const lu = await lireLeQuiz(id);
  if (memeEmpreinte(cle, lu.quiz.cle)) return lu;
  const compte = lu.quiz.compte ? await compteDuJeton(session) : null;
  if (compte?.id !== lu.quiz.compte || !compte) throw erreur(403, 'Ce lien ne permet pas de gérer ce quiz.');
  return lu;
}

/**
 * L'heure de fin, si l'organisateur en a mis une et qu'elle est à venir. `reste`
 * part avec : l'horloge d'un téléphone peut être fausse, pas ce qu'il reste.
 */
function clotureDe({ quiz, table }) {
  const reste = (table.cloture?.fin ?? 0) - Date.now();
  return quiz.ouvert && reste > 0 ? { fin: table.cloture.fin, reste } : null;
}

/** Fermée à la main, ou parce que l'heure est passée. Rien à déclencher : on regarde l'heure. */
const estOuverte = (lu) => lu.quiz.ouvert && (!lu.table.cloture || Boolean(clotureDe(lu)));

const rangees = (table, prefixe) => Object.entries(table)
  .filter(([champ]) => champ.startsWith(prefixe))
  .map(([champ, valeur]) => ({ id: champ.slice(prefixe.length), ...valeur }));

// Une anecdote arrivée pendant qu'on retirait sa personne n'est à personne.
const anecdotesDe = (table) => rangees(table, 'a:')
  .filter((a) => table[`p:${a.sur}`])
  .sort((a, b) => a.date - b.date);

/** Les places encore libres. Une anecdote mise de côté, un doublon par exemple, n'en prend plus. */
function placesDe(table) {
  const toutes = anecdotesDe(table);
  const enJeu = toutes.filter((a) => !table[`t:${a.id}`]?.hors).length;
  return Math.max(0, Math.min(ANECDOTES_MAX - enJeu, GARDEES_MAX - toutes.length));
}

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

/* --- Ce qui est ouvert ----------------------------------------------------- */

const estPaye = (table) => Boolean(table.paiement && !table.paiement.rembourse);

/**
 * Ce que cette demande peut voir. Un compte à qui la voix est offerte a tout le
 * quiz avec : lui lire cinq anecdotes sur soixante n'aurait pas de sens.
 *
 * Un quiz créé pendant les essais se rouvre dès que les vraies ventes commencent :
 * il ne serait plus possible de le payer.
 */
async function accesDe({ table, quiz }, session) {
  const offert = aDroitALaVoix(await compteDuJeton(session));
  const paye = estPaye(table);
  const aVendre = quiz.vente === 'reel' || (quiz.vente === 'test' && modeDeVente() === 'test');
  return {
    paye,
    complet: !aVendre || paye || offert,
    voix: offert || (paye && Boolean(process.env.ELEVENLABS_API_KEY)),
    offert,
  };
}

/**
 * Les cinq anecdotes gratuites, choisies une fois pour toutes. Une anecdote
 * retirée n'est pas remplacée : sinon, en jeter cinq en montrerait cinq autres.
 */
async function apercuDe({ id, table, quiz }) {
  const toutes = anecdotesDe(table);
  const montrees = table.apercu ?? [];
  const neuves = toutes.map((a) => a.id).filter((n) => !montrees.includes(n))
    .slice(0, Math.max(0, GRATUITES - montrees.length));
  const choisies = [...montrees, ...neuves];
  if (neuves.length) await coffre().ecrire(cleDe(id), { apercu: choisies }, quiz.expire);
  return toutes.filter((a) => choisies.includes(a.id));
}

function anecdoteDe(table, numero) {
  const id = String(numero ?? '');
  if (!Object.hasOwn(table, `a:${id}`)) throw erreur(404, 'Cette anecdote n’existe plus.');
  return { id, ...table[`a:${id}`] };
}

/* --- Les gestes ----------------------------------------------------------- */

/** Le nom que l'organisateur donne à son quiz. Vide, les prénoms servent de titre. */
const nomPropre = (nom) => (net(nom) ? texteBorne(nom, NOM_MAX, 'Le nom du quiz') : '');

async function creer({ personnes, organisateur, nom, session }, { ip }) {
  // Les prénoms d'abord : mieux vaut corriger une faute avant d'aller se connecter.
  const champs = nouvellesPersonnes(personnes);
  const signature = texteBorne(organisateur, PRENOM_MAX, 'Ton prénom');
  const titre = nomPropre(nom);
  const compte = await exigerUnCompte(session);
  const quiz = {
    organisateur: signature,
    compte: compte.id,
    ouvert: true,
    vente: modeDeVente(),                  // null : créé hors vente, gratuit pour toujours
    cree: Date.now(),
    expire: Date.now() + DUREE_MS,
    // L'identifiant du quiz dans le jeu. À part de celui du lien : il se lit
    // dans l'adresse de la page, et part sur le relais avec chaque question.
    pack: `perso-${randomBytes(5).toString('hex')}`,
  };
  await limiter(ip, 'creation', CREATIONS_PAR_HEURE);
  const id = jeton(12);
  const cle = jeton(18);
  await coffre().ecrire(cleDe(id), {
    quiz: { ...quiz, cle: empreinte(cle) }, ...champs, ...(titre ? { nom: titre } : {}),
  }, quiz.expire);
  await noterDansLeCompte(compte.id, id, quiz.expire);
  await noter({ perso: 1 });
  return { id, cle, expire: quiz.expire };
}

/** À plusieurs, on devine de qui l'on parle : il n'y a rien à inventer. */
const iaUtile = (table) => iaDisponible() && personnesDe(table).length === 1;

/** À plusieurs, l'organisateur joue aussi : l'IA peut relire sans qu'il découvre rien. */
const triPossible = (table) => iaDisponible() && onDevineQui(personnesDe(table));

/** Ce que voit un proche qui ouvre le lien. Surtout pas les anecdotes. */
async function voir({ id }) {
  const lu = await lireLeQuiz(id);
  const { quiz, table } = lu;
  return {
    nom: table.nom ?? '',
    personnes: personnesDe(table),
    organisateur: quiz.organisateur,
    ouvert: estOuverte(lu),
    cloture: clotureDe(lu),
    expire: quiz.expire,
    ia: iaDisponible(),                    // à dire à qui dépose, avant qu'il n'écrive
  };
}

async function deposer({ id, sur, texte, auteur, site }, { ip }) {
  // Le pot de miel du formulaire de contact : on remercie, et on jette.
  if (net(site)) return { numero: null, retrait: null };

  const lu = await lireLeQuiz(id);
  const { quiz, table } = lu;
  if (!estOuverte(lu)) throw erreur(409, 'La récolte est terminée.');
  if (!placesDe(table)) {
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
  await noter({ anecdote: 1 });
  return { numero, retrait };
}

async function retirer({ id, numero, retrait }) {
  const { table } = await lireLeQuiz(id);
  const anecdote = anecdoteDe(table, numero);
  if (!memeEmpreinte(retrait, anecdote.retrait)) throw erreur(403, 'Cette anecdote n’est pas la tienne.');
  await coffre().retirer(cleDe(id), `a:${anecdote.id}`, `q:${anecdote.id}`, `t:${anecdote.id}`);
  return { ok: true };
}

const dansSixMois = (date) => new Date(date).setMonth(new Date(date).getMonth() + MOIS_PAYES);
const offreDe = () => ({
  centimes: PRIX_CENTIMES, gratuites: GRATUITES, mois: MOIS_PAYES, jusquau: dansSixMois(Date.now()),
});

/** Ce qui se vend en ce moment, pour l'annoncer avant même de créer un quiz. */
const tarif = async () => ({ offre: modeDeVente() ? offreDe() : null });

async function gerer(demande) {
  const lu = await lireEnOrganisateur(demande);
  const { id, quiz, table } = lu;
  const { cle, compte, vente, ...fiche } = quiz;
  const acces = await accesDe(lu, demande.session);
  // Un dépôt parti juste avant l'achat a pu reposer l'ancienne date de fin.
  if (acces.paye) await coffre().prolonger(cleDe(id), quiz.expire);
  const total = anecdotesDe(table).length;
  const visibles = acces.complet ? anecdotesDe(table) : await apercuDe(lu);
  return {
    ...fiche,
    ouvert: estOuverte(lu),
    cloture: clotureDe(lu),
    nom: table.nom ?? '',
    range: Boolean(compte),
    voix: acces.voix,
    complet: acces.complet,
    paye: acces.paye,
    ia: iaUtile(table),
    tri: triPossible(table),
    // Rien à proposer si l'on ne peut pas payer : le bouton mènerait à un refus.
    offre: !acces.complet && vente === modeDeVente() ? offreDe() : null,
    total,
    places: placesDe(table),
    personnes: personnesDe(table),
    anecdotes: visibles.map(({ retrait, ...a }) => ({
      ...a, question: table[`q:${a.id}`] ?? null, tri: table[`t:${a.id}`] ?? null,
    })),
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
  const question = questionNette({ texte, bonne, fausses });
  await coffre().ecrire(cleDe(id), { [`q:${anecdote.id}`]: question }, quiz.expire);
  return { question };
}

/** Une question complète et propre, qu'elle vienne de l'organisateur ou de l'IA. */
function questionNette({ texte, bonne, fausses }) {
  if (!Array.isArray(fausses) || fausses.length !== 3) throw erreur(400, 'Il faut trois fausses réponses.');
  const question = {
    texte: texteBorne(texte, QUESTION_MAX, 'La question'),
    bonne: texteBorne(bonne, REPONSE_MAX, 'La bonne réponse'),
    fausses: fausses.map((f, i) => texteBorne(f, REPONSE_MAX, `La fausse réponse ${i + 1}`)),
  };
  const toutes = [question.bonne, ...question.fausses].map((r) => r.toLocaleLowerCase('fr'));
  if (new Set(toutes).size < 4) throw erreur(400, 'Deux réponses sont identiques.');
  return question;
}

/** L'IA propose une question. Rien n'est gardé : c'est `preparer` qui enregistre. */
async function proposer(demande, { ip }) {
  const lu = await lireEnOrganisateur(demande);
  const { id, quiz, table } = lu;
  if (!iaDisponible()) throw erreur(503, 'L’IA n’est pas disponible. Écris les réponses toi-même.');
  if (!iaUtile(table)) throw erreur(409, 'À plusieurs, il n’y a pas de fausses réponses à inventer.');
  const anecdote = anecdoteDe(table, demande.numero);
  // La proposition raconte l'anecdote : elle ne doit pas ouvrir celles qui se paient.
  if (!(await accesDe(lu, demande.session)).complet
    && !(await apercuDe(lu)).some((a) => a.id === anecdote.id)) {
    throw erreur(403, 'Cette anecdote fait partie du quiz complet.');
  }
  const prenom = table[`p:${anecdote.sur}`]?.nom;
  if (!prenom) throw erreur(404, 'Cette anecdote n’existe plus.');

  // Du plus étroit au plus large : un abus s'arrête avant d'entamer la part des autres.
  await limiter(ip, 'ia', PROPOSITIONS_PAR_HEURE);
  const reste = Math.max(60, Math.ceil((quiz.expire - Date.now()) / 1000));
  if (await coffre().compter(`quizroom:perso-ia-quiz:${id}`, reste) > PROPOSITIONS_PAR_QUIZ) {
    throw erreur(429, 'L’IA a déjà beaucoup aidé sur ce quiz. Écris les dernières réponses toi-même.');
  }
  const jour = new Date().toISOString().slice(0, 10);
  if (await coffre().compter(`quizroom:perso-ia-jour:${jour}`, 24 * 3600) > PROPOSITIONS_PAR_JOUR) {
    throw erreur(429, 'L’IA a beaucoup travaillé aujourd’hui. Réessaie demain, ou écris les réponses toi-même.');
  }

  const brut = await imaginer({ prenom, anecdote: anecdote.texte });
  try {
    return { question: questionNette(brut) };
  } catch {
    // Trop longue ou en double : la faute n'est pas à l'organisateur.
    throw erreur(503, 'L’IA s’est emmêlée. Réessaie.');
  }
}

/**
 * L'IA relit à la place de l'organisateur, un lot par appel : la page rappelle
 * tant qu'il en reste. Elle corrige seule, mais ne retire rien. Ce qui pose
 * question est classé, et c'est l'organisateur qui tranche, voir `mettreDeCote`.
 *
 * L'original reste dans `a:`. Une anecdote corrigée à la main n'est pas réécrite.
 */
async function trier(demande) {
  const lu = await lireEnOrganisateur(demande);
  const { id, quiz, table } = lu;
  if (!iaDisponible()) throw erreur(503, 'L’IA n’est pas disponible.');
  if (!triPossible(table)) throw erreur(409, 'Avec une seule personne, c’est à toi de préparer les questions.');
  const ouvertes = (await accesDe(lu, demande.session)).complet ? anecdotesDe(table) : await apercuDe(lu);
  const attente = ouvertes.filter((a) => !table[`t:${a.id}`]);
  // Une personne à la fois : ses doublons tombent dans le même lot.
  const lot = attente.sort((a, b) => a.sur.localeCompare(b.sur) || a.date - b.date).slice(0, LOT);
  if (!lot.length) return { relues: 0, reste: 0 };

  const reste = Math.max(60, Math.ceil((quiz.expire - Date.now()) / 1000));
  if (await coffre().compter(`quizroom:perso-tri-quiz:${id}`, reste) > LOTS_PAR_QUIZ) {
    throw erreur(429, 'L’IA a déjà beaucoup relu ce quiz.');
  }
  const jour = new Date().toISOString().slice(0, 10);
  if (await coffre().compter(`quizroom:perso-tri-jour:${jour}`, 24 * 3600) > LOTS_PAR_JOUR) {
    throw erreur(429, 'L’IA a beaucoup travaillé aujourd’hui. Reprends demain : elle continuera où elle s’est arrêtée.');
  }

  const sujets = new Set(lot.map((a) => a.sur));
  const autres = ouvertes.filter((a) => sujets.has(a.sur) && !lot.includes(a));
  const numerotees = [...lot, ...autres];
  const pourLIA = (a) => ({ n: numerotees.indexOf(a) + 1, prenom: table[`p:${a.sur}`].nom, texte: a.texte });
  const lignes = await relire({ aRelire: lot.map(pourLIA), dejaLa: autres.map(pourLIA) });

  // Pendant ce temps, un proche a pu reprendre la sienne : rien ne doit la faire revenir.
  const { table: apres } = await lireLeQuiz(id);
  const champs = {};
  const doublons = new Set(Object.entries(apres)
    .filter(([k, t]) => k.startsWith('t:') && t.avis === 'doublon').map(([k]) => k.slice(2)));
  for (const a of lot) {
    if (!apres[`a:${a.id}`]) continue;
    const { nom } = table[`p:${a.sur}`];
    const ligne = lignes.find((l) => l.n === numerotees.indexOf(a) + 1);
    // Oubliée par l'IA : elle repassera au prochain lot.
    if (!ligne) continue;
    const jumelle = numerotees[ligne.doublon_de - 1];
    const double = jumelle && jumelle !== a && jumelle.sur === a.sur && apres[`a:${jumelle.id}`] && !doublons.has(jumelle.id);
    if (double) doublons.add(a.id);
    const texte = sansLePrenom(net(ligne.texte), nom);
    const change = !apres[`q:${a.id}`] && ligne.avis !== 'refus' && texte !== sansLePrenom(a.texte, nom)
      && texte.length >= ANECDOTE_MIN && texte.length <= RECIT_MAX;
    if (change) champs[`q:${a.id}`] = { texte };
    champs[`t:${a.id}`] = { avis: ligne.avis === 'ok' && double ? 'doublon' : ligne.avis, change, hors: false };
  }
  const relues = Object.keys(champs).filter((k) => k.startsWith('t:')).length;
  if (!relues) throw erreur(503, 'L’IA s’est emmêlée. Réessaie.');
  await coffre().ecrire(cleDe(id), champs, quiz.expire);
  return { relues, reste: attente.length - relues };
}

/** Sortir du jeu des anecdotes relues, ou les y remettre. Rien n'est effacé. */
async function mettreDeCote(demande) {
  const { id, quiz, table } = await lireEnOrganisateur(demande);
  const numeros = (Array.isArray(demande.numeros) ? demande.numeros : []).slice(0, GARDEES_MAX);
  const champs = Object.fromEntries(numeros.map((n) => `t:${anecdoteDe(table, n).id}`)
    .filter((k) => table[k]).map((k) => [k, { ...table[k], hors: Boolean(demande.hors) }]));
  if (!Object.keys(champs).length) throw erreur(400, 'Rien à changer.');
  // Sa place a pu être reprise entre-temps : la remettre dépasserait la limite.
  const enJeu = anecdotesDe({ ...table, ...champs }).filter((a) => !(champs[`t:${a.id}`] ?? table[`t:${a.id}`])?.hors).length;
  if (!demande.hors && enJeu > ANECDOTES_MAX) {
    throw erreur(409, `Plus assez de place : ${ANECDOTES_MAX} anecdotes au plus dans le jeu. Retires-en d’autres d’abord.`);
  }
  await coffre().ecrire(cleDe(id), champs, quiz.expire);
  return { ok: true };
}

async function ecarter(demande) {
  const { id, table } = await lireEnOrganisateur(demande);
  const anecdote = anecdoteDe(table, demande.numero);
  await coffre().retirer(cleDe(id), `a:${anecdote.id}`, `q:${anecdote.id}`, `t:${anecdote.id}`);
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
  await coffre().retirer(cleDe(id), `p:${demande.personne}`, ...siennes.flatMap((a) => [`a:${a.id}`, `q:${a.id}`, `t:${a.id}`]));
  return { ok: true };
}

/**
 * Renommer. Le nom a son champ à lui : les autres gestes réécrivent la fiche
 * entière, et deux appareils à la fois s'effaceraient l'un l'autre.
 */
async function nommer(demande) {
  const { id, quiz } = await lireEnOrganisateur(demande);
  const nom = nomPropre(demande.nom);
  if (nom) await coffre().ecrire(cleDe(id), { nom }, quiz.expire);
  else await coffre().retirer(cleDe(id), 'nom');
  return { nom };
}

async function ouvrir(demande) {
  const { id, quiz } = await lireEnOrganisateur(demande);
  const ouvert = Boolean(demande.ouvert);
  // L'heure de fin ne survit pas au geste : passée, elle refermerait aussitôt.
  await coffre().retirer(cleDe(id), 'cloture');
  await coffre().ecrire(cleDe(id), { quiz: { ...quiz, ouvert } }, quiz.expire);
  return { ouvert };
}

/** L'heure à laquelle la récolte se fermera seule. Son champ à elle, comme le nom. Vide, elle s'enlève. */
async function minuter(demande) {
  const lu = await lireEnOrganisateur(demande);
  const { id, quiz, table } = lu;
  if (demande.fin == null) {
    await coffre().retirer(cleDe(id), 'cloture');
    return { cloture: null };
  }
  const { fin } = demande;
  if (!estOuverte(lu)) throw erreur(409, 'Rouvre d’abord la récolte.');
  if (!Number.isSafeInteger(fin) || fin <= Date.now()) throw erreur(400, 'Choisis une heure à venir.');
  if (fin >= quiz.expire) throw erreur(400, 'C’est trop loin : le quiz sera déjà effacé.');
  await coffre().ecrire(cleDe(id), { cloture: { fin } }, quiz.expire);
  return { cloture: clotureDe({ quiz, table: { ...table, cloture: { fin } } }) };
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

async function noterDansLeCompte(compteId, id, expire) {
  const autres = (await quizDuCompte(compteId)).filter((q) => q.id !== id);
  await rangerLesQuiz(compteId, [...autres, { id, expire }]);
}

/** Pour un quiz né sans compte, ou dont le compte n'existe plus : la clé suffit à le ranger. */
async function ranger({ id, cle, session }) {
  const lu = await lireEnOrganisateur({ id, cle });      // la clé, et elle seule
  const compte = await exigerUnCompte(session);
  const { quiz } = lu;
  if (quiz.compte && quiz.compte !== compte.id && await compteExiste(quiz.compte)) {
    throw erreur(409, 'Ce quiz est déjà dans un autre compte.');
  }
  await noterDansLeCompte(compte.id, lu.id, quiz.expire);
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
      id, expire, nom: table.nom ?? '', personnes: personnesDe(table).map((p) => p.nom),
    })),
  };
}

/**
 * Fait lire une anecdote par l'animateur. Le texte est composé ici, jamais reçu :
 * cette route ne doit pas devenir une voix gratuite pour dire n'importe quoi.
 */
async function parler(demande) {
  const lu = await lireEnOrganisateur(demande);
  const { id, quiz, table } = lu;
  const { offert, voix } = await accesDe(lu, demande.session);
  if (!voix) {
    await exigerUnCompte(demande.session);
    throw erreur(403, 'La voix n’est pas ouverte à ce quiz.');
  }
  const personnes = personnesDe(table);
  if (!onDevineQui(personnes)) throw erreur(409, 'La voix ne lit que les quiz où l’on devine de qui on parle.');
  const pique = demande.quoi === 'retard' ? RETARD[demande.rang] : null;
  const anecdote = demande.quoi === 'retard' ? null : anecdoteDe(table, demande.numero);
  const { nom } = personnes.find((p) => p.id === (anecdote ? anecdote.sur : demande.numero)) ?? {};
  if (!nom || !(pique || ['question', 'reponse'].includes(demande.quoi))) throw erreur(400, 'Rien à lire ici.');

  const dire = () => {
    if (pique) return pique.replaceAll('{nom}', nom);
    const recit = recitDe({ ...anecdote, question: table[`q:${anecdote.id}`] ?? null }, nom);
    const rang = anecdotesDe(table).findIndex((a) => a.id === anecdote.id);
    return texteDit(demande.quoi, { recit, nom, rang });
  };
  const texte = dire();

  if (offert) {
    const compte = await compteDuJeton(demande.session);
    await parJour(compte.id);
    return faireParler(texte);
  }
  // Payé avec une fausse carte, un quiz d'essai coûte de vrais crédits.
  if (quiz.vente === 'test') await parJour('essais');
  const reste = Math.max(60, Math.ceil((quiz.expire - Date.now()) / 1000));
  const clips = await coffre().compter(`quizroom:perso-voix-quiz:${id}`, reste);
  const signes = await coffre().compter(`quizroom:perso-signes-quiz:${id}`, reste, texte.length);
  if (clips > CLIPS_PAR_QUIZ || signes > SIGNES_PAR_QUIZ) {
    throw erreur(429, 'Ce quiz a utilisé tous ses enregistrements. Écris-nous si tu es bloqué.');
  }
  try {
    return await faireParler(texte);
  } catch (e) {
    // Les crédits sont notre affaire, pas celle de quelqu'un qui a payé.
    if (e.status !== 402) throw e;
    throw erreur(503, 'La voix est indisponible pour le moment. Ton achat reste valable : réessaie plus tard.');
  }
}

async function parJour(qui) {
  const n = await coffre().compter(`quizroom:perso-voix:${qui}`, 24 * 3600);
  if (n > CLIPS_PAR_JOUR) throw erreur(429, 'Beaucoup d’enregistrements aujourd’hui. Reprends demain.');
}

/* --- L'achat --------------------------------------------------------------- */

/** Ouvre la page de paiement de CE quiz. Rien n'est débloqué ici. */
async function acheter(demande, { ip, origine }) {
  const lu = await lireEnOrganisateur(demande);
  const { id, quiz, table } = lu;
  if ((await accesDe(lu, demande.session)).complet) throw erreur(409, 'Ce quiz est déjà complet.');
  if (quiz.vente !== modeDeVente()) throw erreur(409, 'La vente est fermée pour le moment.');
  if (demande.accord !== true) throw erreur(400, 'Coche d’abord la case au-dessus du bouton.');

  // La même page pour deux onglets : une caisse ne se paie qu'une fois.
  const ouverte = table.caisse;
  if (ouverte?.origine === origine && ouverte.fin - Date.now() > 5 * 60 * 1000) return { url: ouverte.url };

  await limiter(ip, 'caisse', CAISSES_PAR_HEURE);
  const fin = Date.now() + CAISSE_MS;
  const retour = (issue) => `${origine}/quiz-perso/?retour=${issue}#${id}`;
  const url = await ouvrirUneCaisse({
    nom: 'Quiz personnalisé complet',
    description: 'Toutes les anecdotes, la voix de Troy et ses piques. Paiement unique, sans abonnement.',
    centimes: PRIX_CENTIMES,
    marque: { produit: PRODUIT, quiz: id },
    succes: retour('paye'),
    abandon: retour('annule'),
    reference: id,
    fin,
    codes: true,
  });
  await coffre().ecrire(cleDe(id), { caisse: { url, fin, origine } }, quiz.expire);
  return { url };
}

/**
 * Stripe annonce un paiement. L'issue dit quoi en faire :
 *   `ouvert`  le quiz l'est, et l'acheteur attend sa confirmation ;
 *   `deja`    vu et confirmé, il n'y a rien à refaire ;
 *   `rien`    ce paiement n'ouvre rien, il est à rendre.
 */
export async function encaisser({ id, paiement, date, mode }) {
  const lu = await lireLeQuiz(id).catch((e) => { if (e.status === 404) return null; throw e; });
  if (!lu || lu.quiz.vente !== mode) {
    // Un quiz payé, joué puis supprimé ne se rembourse pas parce que Stripe se répète.
    return { issue: await coffre().lire(cleAchat(paiement)) ? 'deja' : 'rien' };
  }
  const { table, quiz } = lu;
  if (table.paiement?.id === paiement) {
    if (table.paiement.rembourse || table.confirme === paiement) return { issue: 'deja' };
    return { issue: 'ouvert', date: table.paiement.date, expire: table.paiement.expire };
  }
  if (estPaye(table)) return { issue: 'rien' };

  // Daté par Stripe et non par l'heure d'ici : reçu deux fois en même temps, le
  // même événement écrit deux fois la même chose.
  const achat = { date, expire: dansSixMois(date) };
  await coffre().ecrire(cleDe(id), { paiement: { id: paiement, ...achat } }, achat.expire);
  await coffre().ecrire(cleAchat(paiement), { vu: true }, date + 400 * JOUR_MS);
  await coffre().retirer(cleDe(id), 'caisse');
  // Le compte note la date de fin de ses quiz : l'ancienne le ferait oublier trop tôt.
  if (quiz.compte) {
    const notes = await quizDuCompte(quiz.compte);
    await rangerLesQuiz(quiz.compte, notes.map((q) => (q.id === lu.id ? { ...q, expire: achat.expire } : q)));
  }
  return { issue: 'ouvert', ...achat };
}

/** L'acheteur a reçu sa confirmation. */
export async function confirmer(id, paiement) {
  const { quiz } = await lireLeQuiz(id);
  await coffre().ecrire(cleDe(id), { confirme: paiement }, quiz.expire);
}

/** Remboursé en entier : le quiz redevient gratuit, avec ses cinq anecdotes. */
export async function annuler({ id, paiement, date }) {
  const lu = await lireLeQuiz(id).catch((e) => { if (e.status === 404) return null; throw e; });
  if (!lu) return;
  const { table, quiz } = lu;
  // Le remboursement d'un paiement en double ne referme pas celui qui compte.
  if (table.paiement && table.paiement.id !== paiement) return;
  const expire = Math.max(quiz.cree + DUREE_MS, date + REPIT_REMBOURSE_MS);
  // Noté même si le paiement n'est pas encore arrivé : dans l'autre ordre, il
  // rouvrirait un quiz déjà remboursé.
  await coffre().ecrire(cleDe(id), { paiement: { id: paiement, date, expire, rembourse: true } }, expire);
}

async function supprimer(demande) {
  const { id } = await lireEnOrganisateur(demande);
  await coffre().supprimer(cleDe(id));
  return { ok: true };
}

/* --- La route ------------------------------------------------------------- */

const GESTES = {
  creer, voir, deposer, retirer, gerer, preparer, proposer, trier, mettreDeCote, ecarter, ajouter, enlever, nommer, ouvrir, minuter, lire, ranger, miens, parler,
  supprimer, tarif, acheter,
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
    return { status: 200, body: await geste(demande, { ip, origine: origineDe(headers) }) };
  } catch (e) {
    const status = e?.status ?? 500;
    if (status >= 500) console.error('[anecdotes]', e);
    return {
      status,
      // Une panne prévue a déjà sa phrase ; une autre ne montre pas ses entrailles.
      body: { error: e?.status ? e.message : 'Le service a rencontré un problème. Réessaie.' },
    };
  }
}
