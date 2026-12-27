// Les packs de questions, et qui a le droit de les lire.
//
// Le modèle économique tient en une phrase : dans une partie, un seul joueur
// paie. Les invités tapent un code, ne créent aucun compte et n'installent
// rien — chaque partie est donc une démonstration gratuite à toute la table, et
// c'est le seul canal de distribution réel. On ne vend donc jamais un
// mécanisme du jeu, seulement du contenu : ce qui s'épuise, c'est la banque.
//
// D'où ce module. Les packs vivent dans `packs/`, **hors de `web/`** : un
// fichier posé sous `web/` serait servi en statique à qui le demande, et un
// pack que tout le monde peut télécharger n'est pas un pack payant. Le
// catalogue est public — il faut bien montrer ce qu'on vend — mais le contenu
// ne sort d'ici qu'avec une licence valide.

import { readFile, readdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createHash, timingSafeEqual } from 'node:crypto';

import { verifierTransaction } from './apple.js';
import { accuserReception, verifierAchat } from './google.js';
import { noter, noterUnAchat } from './mesures.js';
import { modeDeVente } from './stripe.js';

const ACHAT_RECENT_MS = 2 * 24 * 3600 * 1000;
const DOSSIER = join(dirname(fileURLToPath(import.meta.url)), '..', 'packs');

/* --- Les licences --------------------------------------------------------- */

// Un stockage à part de celui des salons, et volontairement : un salon expire
// au bout de trois heures, une licence achetée ne doit jamais expirer.

function stockageMemoire() {
  const licences = new Map();
  return {
    kind: 'memory',
    async lire(licence) {
      return licences.get(licence) ?? [];
    },
    async ajouter(licence, packId) {
      const actuels = licences.get(licence) ?? [];
      if (!actuels.includes(packId)) licences.set(licence, [...actuels, packId]);
    },
    async retirer(licence, packId) {
      licences.set(licence, (licences.get(licence) ?? []).filter((p) => p !== packId));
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
  const cle = (licence) => `quizroom:licence:${licence}`;

  return {
    kind: 'redis',
    async lire(licence) {
      return (await appel(['SMEMBERS', cle(licence)])) ?? [];
    },
    async ajouter(licence, packId) {
      // Pas d'expiration : c'est un achat.
      await appel(['SADD', cle(licence), packId]);
    },
    async retirer(licence, packId) {
      await appel(['SREM', cle(licence), packId]);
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

/**
 * Les packs offerts à tout le monde, sans licence.
 *
 * Sert à trois choses : jouer avec la mécanique complète en développement,
 * offrir un pack en promotion, et vérifier la chaîne de bout en bout sans
 * brancher de paiement.
 */
/**
 * Les codes qui ouvrent un pack sans passer par la caisse.
 *
 * Pour offrir, pour faire tester, pour se débloquer soi-même sur un téléphone
 * qui n'a rien acheté — et sans ouvrir la boutique à tout internet, ce que fait
 * `QUIZROOM_PACKS_OFFERTS`. Ils vivent dans l'environnement, jamais dans le
 * dépôt : un code écrit ici serait public le jour du premier `git push`.
 */
function codesCadeau() {
  return (process.env.QUIZROOM_CODES_CADEAU ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Comparaison à durée constante. Le gain est mince — il faudrait des milliers
 * de requêtes pour lire un code au chronomètre — mais c'est un contrôle
 * d'accès, et un `===` sur un secret est le genre de détail qu'on ne veut pas
 * avoir à réexpliquer.
 */
function memeSecret(donne, attendu) {
  const a = Buffer.from(String(donne));
  const b = Buffer.from(String(attendu));
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Ouvre un ou tous les packs à une licence, sur présentation d'un code.
 *
 * Sans identifiant de pack, le code ouvre tout le catalogue : c'est ce qu'on
 * veut pour faire tester la soirée entière, et ça évite de taper un code par
 * pack sur cinq téléphones.
 */
export async function utiliserUnCode(licence, code, packId) {
  const codes = codesCadeau();
  if (!codes.length) {
    throw Object.assign(new Error('Aucun code n’est actif.'), { status: 403 });
  }
  if (!codes.some((attendu) => memeSecret(code, attendu))) {
    throw Object.assign(new Error('Code inconnu.'), { status: 403 });
  }

  const vises = packId ? [packId] : (await tousLesPacks()).map((p) => p.id);
  for (const id of vises) await accorder(licence, id);
  await noter({ code: 1 });
  return { ok: true, packs: vises };
}

function packsOfferts() {
  return (process.env.QUIZROOM_PACKS_OFFERTS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Enregistre un achat. C'est le seul point d'entrée qu'un encaissement doit
 * appeler — un webhook de paiement, une fois la transaction confirmée par le
 * prestataire. Rien dans ce dépôt ne valide un paiement : cette vérification
 * appartient au prestataire, et ce module lui fait confiance en aval.
 */
export async function accorder(licence, packId) {
  const propre = String(licence ?? '').slice(0, 80);
  if (!propre) throw Object.assign(new Error('Licence manquante.'), { status: 400 });
  if (!(await lirePack(packId))) throw Object.assign(new Error('Pack inconnu.'), { status: 404 });
  await coffre().ajouter(propre, packId);
  return { ok: true };
}

/**
 * Verse les packs d'une licence dans une autre.
 *
 * Sert au jour où quelqu'un se connecte : ce qu'il a acheté depuis cet appareil
 * rejoint son compte, et le suit désormais partout. On ne vide jamais la
 * licence d'origine — l'appareil continue de fonctionner tel quel s'il se
 * déconnecte, et un achat ne doit jamais disparaître d'un côté pour apparaître
 * de l'autre.
 *
 * Un achat par carte ne se verse pas : il est déjà sur un compte, et un
 * remboursement ne saurait pas le retrouver sur le second.
 */
export async function verserLesPacks(source, cible) {
  const de = String(source ?? '').slice(0, 80);
  const vers = String(cible ?? '').slice(0, 80);
  if (!de || !vers || de === vers) return [];
  const achetes = (await coffre().lire(de)).filter((p) => !p.startsWith('carte:'));
  for (const packId of achetes) await coffre().ajouter(vers, packId);
  return achetes;
}

/** Tous les packs d'un coup, pour le compte de l'examinateur (`lib/comptes.js`). */
export async function ouvrirToutLeCatalogue(licence) {
  for (const { id } of await tousLesPacks()) await accorder(licence, id);
}

export async function packsDeLaLicence(licence, { sauf = null } = {}) {
  const propre = String(licence ?? '').slice(0, 80);
  const achetes = propre ? await coffre().lire(propre) : [];
  const ouverts = [];
  for (const entree of achetes) ouverts.push(...await ouvertsPar(entree, sauf));
  return [...new Set([...ouverts, ...packsOfferts()])];
}

/* --- Les achats par carte, sur le site -------------------------------------- */

// Rangés avec les autres, mais avec leur paiement : `carte:reel:pi_…:geek`.
// `lib/vente-packs.js` dit pourquoi.
const ligneDe = ({ mode, paiement, article }) => `carte:${mode}:${paiement}:${article}`;

export const inscrireUnPaiement = (licence, achat) => coffre().ajouter(licence, ligneDe(achat));
export const retirerUnPaiement = (licence, achat) => coffre().retirer(licence, ligneDe(achat));

/**
 * Les packs qu'ouvre une ligne de licence. L'offre groupée se déplie à la
 * lecture : un pack ajouté plus tard est compris, comme promis à l'achat.
 */
async function ouvertsPar(entree, sauf) {
  if (!entree.startsWith('carte:')) return [entree];
  const [, mode, paiement, id] = entree.split(':');
  // La préversion partage la base du site : un essai n'y ouvre rien pour de vrai.
  if (paiement === sauf || (mode !== 'reel' && mode !== modeDeVente())) return [];
  return (await lesArticles()).find((a) => a.id === id)?.packs ?? [];
}

/** « 3,99 € » en centimes. Un prix écrit autrement ne se vend pas, plutôt que mal. */
const enCentimes = (prix) => {
  const lu = /^(\d+),(\d\d)\s€$/.exec(prix ?? '');
  return lu ? Number(lu[1]) * 100 + Number(lu[2]) : null;
};

/** Ce qui se vend sur le site : les offres d'abord, puis les packs, au prix du catalogue. */
export async function lesArticles() {
  const packs = await tousLesPacks();
  const offres = await Promise.all((await lesOffres()).map(async (o) => ({ ...o, offre: true, packs: await packsDeLOffre(o) })));
  return [...offres, ...packs.map((p) => ({ ...p, offre: false, packs: [p.id] }))]
    .map(({ id, nom, emoji, resume, prix, offre, packs: ids }) => ({
      id, nom, emoji, resume, prix, offre, packs: ids, centimes: enCentimes(prix),
      nombre: packs.filter((p) => ids.includes(p.id)).reduce((total, p) => total + p.questions.length, 0),
    }))
    .filter((a) => a.centimes && a.packs.length);
}

/* --- Les packs ------------------------------------------------------------ */

// Le fichier des offres groupées vit dans le même dossier, mais n'est pas un
// pack. `estUnFichierDePack` est exporté et non recopié : tout ce qui parcourt
// `packs/` — le chargeur, la génération des clips, les tests — doit écarter les
// mêmes fichiers, sinon une offre finit au catalogue comme un pack sans
// questions, et on ne s'en aperçoit qu'à l'écran.
const PAS_UN_PACK = new Set(['offres.json']);

export const estUnFichierDePack = (nom) => nom.endsWith('.json') && !PAS_UN_PACK.has(nom);

let cache = null;

async function tousLesPacks() {
  if (cache) return cache;
  let fichiers = [];
  try {
    fichiers = (await readdir(DOSSIER)).filter(estUnFichierDePack);
  } catch {
    return (cache = []);          // aucun pack installé : le jeu de base suffit
  }

  const packs = [];
  for (const fichier of fichiers) {
    try {
      packs.push(JSON.parse(await readFile(join(DOSSIER, fichier), 'utf8')));
    } catch (erreur) {
      console.error(`[packs] ${fichier} illisible :`, erreur.message);
    }
  }
  cache = packs.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  return cache;
}

/* --- Les offres groupées --------------------------------------------------- */

// Une offre est un produit App Store de plus, qui ouvre plusieurs packs.
//
// Apple n'a aucun mécanisme de crédit partiel sur les non-consommables : qui a
// déjà acheté un pack et prend ensuite l'offre repaie ce pack. On ne peut pas y
// remédier côté code, seulement l'afficher honnêtement — d'où `dejaPossedes`
// dans la vitrine, qui permet à l'appli de le dire avant l'achat plutôt qu'après.
//
// `packs: "tous"` et non une liste figée : c'est ce que « tout le catalogue »
// veut dire, et un acheteur qui verrait un pack neuf verrouillé après avoir
// payé l'offre aurait raison de se sentir floué. La conséquence est assumée :
// un pack ajouté plus tard est compris, et arrive à la synchronisation suivante.
// Remplacer cette valeur par une liste d'identifiants fige l'offre, si un jour
// le calcul change.

let cacheOffres = null;

export async function lesOffres() {
  if (cacheOffres) return cacheOffres;
  try {
    const brut = JSON.parse(await readFile(join(DOSSIER, 'offres.json'), 'utf8'));
    cacheOffres = Array.isArray(brut) ? brut : [];
  } catch {
    cacheOffres = [];             // pas d'offre groupée : la boutique n'en montre pas
  }
  return cacheOffres;
}

/** Les identifiants de packs qu'une offre ouvre, aujourd'hui. */
async function packsDeLOffre(offre) {
  const tous = (await tousLesPacks()).map((p) => p.id);
  if (offre.packs === 'tous') return tous;
  return (Array.isArray(offre.packs) ? offre.packs : []).filter((id) => tous.includes(id));
}

const lirePack = async (id) => (await tousLesPacks()).find((p) => p.id === id) ?? null;

/**
 * Ce qu'ouvre cet identifiant de produit : un pack, ou tous ceux d'une offre
 * groupée. `produitApple` sert aussi à Google Play, où les huit produits portent
 * exactement les mêmes identifiants. Une liste dans les deux cas, pour que l'appelant n'ait
 * pas à connaître la différence.
 */
const packsDuProduit = async (produitApple) => {
  const pack = (await tousLesPacks()).find((p) => p.produitApple && p.produitApple === produitApple);
  if (pack) return [pack.id];
  const offre = (await lesOffres()).find((o) => o.produitApple === produitApple);
  return offre ? await packsDeLOffre(offre) : [];
};

/**
 * Enregistre des achats faits sur l'App Store.
 *
 * Chaque transaction est vérifiée avant d'ouvrir quoi que ce soit : la
 * signature d'Apple est le seul élément de confiance de toute la chaîne, et
 * elle voyage par un appareil qui, lui, n'en est pas un.
 *
 * Achat et restauration passent par ici sans se distinguer, et c'est voulu :
 * l'application envoie tout ce que StoreKit lui donne, on accorde ce qui est
 * valable. Rendre la restauration obligatoire — c'est une règle d'Apple — ne
 * demande alors aucun code de plus.
 *
 * Une transaction refusée n'annule pas les autres : un remboursement sur un
 * pack ne doit pas coûter à l'utilisateur celui d'à côté, qu'il a payé.
 */
export async function enregistrerAchatsApple(licence, transactions) {
  const propre = String(licence ?? '').slice(0, 80);
  if (!propre) throw Object.assign(new Error('Licence manquante.'), { status: 400 });

  const liste = (Array.isArray(transactions) ? transactions : [])
    .filter((t) => typeof t === 'string')
    .slice(0, 50);                     // une bibliothèque d'achats reste petite
  if (!liste.length) throw Object.assign(new Error('Aucune transaction.'), { status: 400 });

  const bundleId = process.env.APPLE_BUNDLE_ID ?? 'fr.quizentreamis.app';
  const accordes = [];
  const refuses = [];

  for (const jws of liste) {
    try {
      const transaction = await verifierTransaction(jws, { bundleId });
      const ouverts = await packsDuProduit(transaction.productId);
      if (!ouverts.length) {
        refuses.push({ produit: transaction.productId, raison: 'Produit inconnu.' });
        continue;
      }
      // Une offre groupée en ouvre plusieurs d'un coup, un pack un seul :
      // l'appelant n'a pas à savoir laquelle des deux il vient d'encaisser.
      for (const packId of ouverts) {
        await coffre().ajouter(propre, packId);
        accordes.push(packId);
      }
      // Ni les achats d'essai, ni ceux d'avant : une restauration les ramène tous.
      if (transaction.environment === 'Production' && Date.now() - transaction.achatLe < ACHAT_RECENT_MS) {
        await noterUnAchat(`apple:${transaction.originalTransactionId}`, `vente-iphone:${transaction.productId}`);
      }
    } catch (erreur) {
      // Une racine absente n'est pas le problème d'une transaction : c'est une
      // panne de configuration, et elle doit remonter telle quelle.
      if (erreur?.status === 503) throw erreur;
      refuses.push({ raison: erreur?.message ?? 'Transaction refusée.' });
    }
  }

  return { packs: await packsDeLaLicence(propre), accordes, refuses };
}

/**
 * Enregistre des achats faits sur Google Play.
 *
 * Même contrat que pour Apple : tout ce que la caisse a donné arrive en bloc, et
 * un refus n'annule pas les autres. L'ordre, lui, compte : on inscrit le pack
 * PUIS on accuse réception. Dans l'autre sens, une panne entre les deux
 * laisserait un achat encaissé pour de bon et un pack jamais ouvert.
 *
 * Un accusé qui échoue ne retire rien : le pack est ouvert, et l'application
 * représente l'achat à son prochain lancement tant qu'il n'est pas accusé.
 */
export async function enregistrerAchatsGoogle(licence, achats) {
  const propre = String(licence ?? '').slice(0, 80);
  if (!propre) throw Object.assign(new Error('Licence manquante.'), { status: 400 });

  const liste = (Array.isArray(achats) ? achats : [])
    .filter((a) => typeof a === 'string')
    .slice(0, 50);
  if (!liste.length) throw Object.assign(new Error('Aucune transaction.'), { status: 400 });

  const paquet = process.env.GOOGLE_PLAY_PAQUET ?? 'fr.quizentreamis.app';
  const accordes = [];
  const refuses = [];

  for (const achat of liste) {
    try {
      const { productId, accuse, essai } = await verifierAchat(achat, { paquet });
      const ouverts = await packsDuProduit(productId);
      if (!ouverts.length) {
        refuses.push({ produit: productId, raison: 'Produit inconnu.' });
        continue;
      }
      for (const packId of ouverts) {
        await coffre().ajouter(propre, packId);
        accordes.push(packId);
      }
      // Déjà accusé, il a déjà été compté.
      if (!accuse && !essai) await noterUnAchat(`google:${achat}`, `vente-android:${productId}`);
      if (!accuse) {
        await accuserReception(achat, { paquet }).catch((erreur) => {
          console.error('[packs] accusé Google Play :', erreur.message);
        });
      }
    } catch (erreur) {
      // Google injoignable ou mal configuré : ce n'est pas l'achat qui est en
      // cause, et le dire refusé ferait croire à un paiement perdu.
      if (erreur?.status === 503) throw erreur;
      refuses.push({ raison: erreur?.message ?? 'Achat refusé.' });
    }
  }

  return { packs: await packsDeLaLicence(propre), accordes, refuses };
}

/**
 * Le catalogue : tout sauf les questions. C'est la vitrine, elle est publique.
 * `possede` dit ce que cette licence a déjà, pour que l'appli sache quoi
 * proposer et quoi débloquer.
 */
export async function catalogue(licence) {
  const acquis = await packsDeLaLicence(licence);
  return (await tousLesPacks()).map(({ questions, ...vitrine }) => ({
    ...vitrine,
    nombre: questions.length,
    version: versionDe(questions),
    possede: acquis.includes(vitrine.id),
  }));
}

/** Change dès qu'une question est corrigée : l'appareil sait alors reprendre le pack. */
const versionDe = (questions) => createHash('sha256').update(JSON.stringify(questions)).digest('hex').slice(0, 12);

/**
 * Les offres groupées, prêtes à afficher.
 *
 * Trois nombres que l'appli ne peut pas calculer seule, et dont le dernier est
 * le plus important : `dejaPossedes` dit combien des packs de l'offre sont DÉJÀ
 * acquis. Apple ne sachant pas faire de crédit partiel sur un non-consommable,
 * ces packs-là seraient repayés — autant le dire avant l'achat. Une offre dont
 * tout est déjà acquis n'a plus rien à vendre : `possede` passe à vrai et
 * l'appli cesse de la proposer.
 */
export async function offres(licence) {
  const acquis = await packsDeLaLicence(licence);
  const packs = await tousLesPacks();

  return Promise.all((await lesOffres()).map(async (offre) => {
    const ids = await packsDeLOffre(offre);
    const dejaPossedes = ids.filter((id) => acquis.includes(id));
    return {
      id: offre.id,
      nom: offre.nom,
      emoji: offre.emoji,
      resume: offre.resume,
      prix: offre.prix,
      produitApple: offre.produitApple,
      packs: ids,
      nombre: packs.filter((p) => ids.includes(p.id))
        .reduce((total, p) => total + p.questions.length, 0),
      dejaPossedes: dejaPossedes.length,
      possede: ids.length > 0 && dejaPossedes.length === ids.length,
    };
  }));
}

/** La voix servie par défaut, telle que l'annonce `web/quiz/audio/voix.json`. */
export const VOIX_DE_SECOURS = 'troy';

/**
 * Les clips d'un pack, dans une voix donnée.
 *
 * Ils partent avec les questions, dans la même réponse et derrière la même
 * licence — et c'est le point. Un énoncé lu à voix haute EST le contenu du
 * pack : servi en statique, il donnerait gratuitement ce qu'on vend, en plus
 * confortable. D'où `packs/audio/`, hors de `web/`, et d'où ce passage par
 * l'API plutôt qu'une URL de fichier.
 *
 * En base64 : trente clips par pack et par voix, deux mégaoctets et demi. C'est
 * un téléchargement unique après achat, pas un coût de partie — et le rendre
 * clip par clip obligerait à être en ligne au moment de jouer, ce qui est
 * exactement ce que la pré-génération sert à éviter.
 *
 * Une voix inconnue ou pas encore enregistrée ne rend rien plutôt que d'échouer :
 * l'appli sait déjà se rabattre sur la synthèse, alors qu'une erreur ici
 * empêcherait de télécharger les questions elles-mêmes.
 */
async function audioDuPack(packId, voix) {
  if (!/^[a-z0-9_-]+$/i.test(voix ?? '')) return null;
  const racine = join(DOSSIER, 'audio', voix, packId);
  let manifeste;
  try {
    manifeste = JSON.parse(await readFile(join(racine, 'manifeste.json'), 'utf8'));
  } catch {
    return null;
  }
  if (!manifeste?.clips) return null;

  // Ce que cette voix n'a pas, la voix par défaut le dit. Même règle que dans
  // `audio.js` pour la banque de base : une autre voix humaine le temps d'une
  // annonce s'entend moins que la voix de synthèse du téléphone.
  const origines = Object.fromEntries(Object.keys(manifeste.clips).map((id) => [id, racine]));
  if (voix !== VOIX_DE_SECOURS) {
    const secours = join(DOSSIER, 'audio', VOIX_DE_SECOURS, packId);
    const sien = await readFile(join(secours, 'manifeste.json'), 'utf8').then(JSON.parse).catch(() => null);
    if (sien?.format === manifeste.format) {
      for (const [id, duree] of Object.entries(sien.clips ?? {})) {
        if (manifeste.clips[id] != null) continue;
        manifeste.clips[id] = duree;
        origines[id] = secours;
      }
    }
  }

  const donnees = {};
  for (const id of Object.keys(manifeste.clips)) {
    try {
      donnees[id] = (await readFile(join(origines[id], `${id}.${manifeste.format}`))).toString('base64');
    } catch {
      // Un clip manquant retire son entrée : mieux vaut une banque partielle
      // annoncée qu'un identifiant qui promet un fichier absent — un seul clip
      // introuvable fait abandonner tout le passage, donc taire l'animateur.
      delete manifeste.clips[id];
    }
  }
  return { format: manifeste.format, clips: manifeste.clips, donnees };
}

/** Le contenu d'un pack. Ne sort qu'avec la licence qui va avec. */
export async function contenu(id, licence, voix) {
  const pack = await lirePack(id);
  if (!pack) throw Object.assign(new Error('Pack inconnu.'), { status: 404 });

  const acquis = await packsDeLaLicence(licence);
  if (!acquis.includes(pack.id)) {
    throw Object.assign(new Error('Ce pack n’est pas débloqué sur cette licence.'), { status: 402 });
  }
  // On renvoie aussi de quoi afficher la carte : hors-ligne, le catalogue est
  // injoignable et c'est cette copie locale qui sert de vitrine.
  return {
    id: pack.id,
    nom: pack.nom,
    emoji: pack.emoji,
    resume: pack.resume,
    questions: pack.questions,
    version: versionDe(pack.questions),
    audio: await audioDuPack(pack.id, voix),
  };
}

/* --- Routage -------------------------------------------------------------- */

/**
 * Aiguillage commun au serveur Node et à la fonction serverless.
 *
 *   GET  /api/packs?licence=..            → le catalogue
 *   GET  /api/packs?id=..&licence=..      → le contenu, si la licence l'ouvre
 *   GET  /api/packs?id=..&licence=..&voix=..  → le contenu ET ses clips
 *   POST /api/packs                       → des achats App Store ou Google Play
 *   POST /api/packs?id=..                 → un achat encaissé ailleurs
 *
 * Deux écritures, deux preuves. Les achats App Store portent la signature
 * d'Apple, qui se vérifie sans rien demander à personne. L'autre voie attend le
 * secret partagé avec un prestataire de paiement, et reste fermée tant que
 * `QUIZROOM_SECRET_ACHAT` n'est pas configuré — mieux vaut une boutique fermée
 * qu'une boutique où l'on se sert.
 */
export async function handlePackRequest({ method, query, body }) {
  const id = String(query?.id ?? '').slice(0, 40);
  const licence = String(query?.licence ?? body?.licence ?? '').slice(0, 80);
  // La voix des clips à joindre. Bornée ici parce qu'elle finit dans un chemin.
  const voix = String(query?.voix ?? '').slice(0, 40);

  try {
    if (method === 'GET') {
      if (!id) {
        return {
          status: 200,
          body: { packs: await catalogue(licence), offres: await offres(licence) },
        };
      }
      return { status: 200, body: await contenu(id, licence, voix) };
    }

    if (method === 'POST') {
      // Un achat App Store se présente avec ses transactions signées. Aucun
      // secret partagé n'entre en jeu : la signature d'Apple est la preuve, et
      // c'est elle qu'on vérifie.
      //
      // Google Play passe par la même porte et le dit (`boutique`) : une appli
      // iPhone déjà installée n'envoie pas ce champ, et reste donc chez Apple.
      if (body?.transactions && body.boutique === 'google') {
        return { status: 200, body: await enregistrerAchatsGoogle(licence, body.transactions) };
      }
      if (body?.transactions) {
        return { status: 200, body: await enregistrerAchatsApple(licence, body.transactions) };
      }

      // Un code cadeau : pas un achat, mais le même effet. Placé avant le
      // secret d'encaissement, qui lui ne sert qu'aux webhooks de paiement.
      if (body?.code) {
        return { status: 200, body: await utiliserUnCode(licence, body.code, id || null) };
      }

      const secret = process.env.QUIZROOM_SECRET_ACHAT;
      if (!secret || body?.secret !== secret) {
        return { status: 403, body: { error: 'Enregistrement d’achat refusé.' } };
      }
      return { status: 200, body: await accorder(licence, id) };
    }

    return { status: 405, body: { error: 'Méthode non permise.' } };
  } catch (erreur) {
    const status = erreur?.status ?? 500;
    if (status >= 500) console.error('[packs]', erreur);
    return {
      status,
      body: { error: status >= 500 ? 'La boutique a rencontré un problème.' : erreur.message },
    };
  }
}
