// Le tableau de bord du propriétaire : des totaux, et rien qui désigne quelqu'un.
//
// Trois sources. Nos compteurs (`lib/mesures.js`) pour ce qui se passe chaque
// jour ; la base pour ce qui existe déjà ; Stripe pour les ventes, parce que
// c'est lui qui sait ce qui a été payé, remboursé et prélevé.
//
// Chacune peut manquer sans emporter les autres : une base muette ne doit pas
// cacher les ventes.
//
// Rien ne sort d'ici sur le contenu des quiz personnalisés, même pas un titre :
// le propriétaire y joue aussi.

import { compteDuJeton, lireLeJeton } from './comptes.js';
import { baseBranchee, demander, jourDe, lireLesMesures } from './mesures.js';
import { catalogue, lesArticles, offres } from './packs.js';
import { lireLesCaisses, modeDeVente, PRODUIT, PRODUIT_PACK } from './stripe.js';

const PAR_LOT = 100;
const JOUR_MS = 24 * 3600 * 1000;

const erreur = (status, message) => Object.assign(new Error(message), { status });

/* --- Qui entre -------------------------------------------------------------- */

const admins = () => (process.env.QUIZROOM_ADMINS ?? '')
  .split(',').map((a) => a.trim().toLowerCase()).filter(Boolean);

/**
 * L'adresse prouvée par un code reçu dans la boîte, et elle seule : celle que
 * transmettent Apple ou Google ne suffit pas pour cette porte-ci.
 */
async function exigerUnAdmin(headers) {
  const compte = await compteDuJeton(lireLeJeton(headers, null));
  if (!compte) throw erreur(401, 'Connecte-toi pour ouvrir le tableau de bord.');
  if (!admins().length) {
    throw erreur(403, 'Le tableau de bord n’est pas encore activé : il manque QUIZROOM_ADMINS dans Vercel.');
  }
  if (!admins().includes(compte.sujets?.email)) throw erreur(403, 'Ce compte n’a pas accès au tableau de bord.');
}

/* --- Ce que la base contient déjà -------------------------------------------- */

async function lesCles() {
  const comptes = [];
  const persos = [];
  let curseur = '0';
  do {
    const [[suivant, cles]] = await demander([['SCAN', curseur, 'MATCH', 'quizroom:*', 'COUNT', '1000']]);
    for (const cle of cles) {
      if (/^quizroom:compte:[^:]+$/.test(cle)) comptes.push(cle);
      if (/^quizroom:perso:[^:]+$/.test(cle)) persos.push(cle);
    }
    curseur = String(suivant);
  } while (curseur !== '0');
  // Une base en plein remaniement peut rendre deux fois la même clé.
  return { comptes: [...new Set(comptes)], persos: [...new Set(persos)] };
}

const parLots = (liste) => Array.from({ length: Math.ceil(liste.length / PAR_LOT) },
  (_, i) => liste.slice(i * PAR_LOT, (i + 1) * PAR_LOT));

async function inventaire() {
  if (!baseBranchee()) return null;
  const cles = await lesCles();
  const lire = async (liste) => (await demander(parLots(liste).map((lot) => ['MGET', ...lot]))).flat()
    .map((brut) => (brut ? JSON.parse(brut) : null)).filter(Boolean);
  const [comptes, stats, persos] = await Promise.all([
    lire(cles.comptes),
    lire(cles.comptes.map((cle) => `${cle}:stats`)),
    // La fiche et le paiement : les anecdotes restent dans la base.
    Promise.all(parLots(cles.persos).map((lot) => demander(lot.map((cle) => ['HMGET', cle, 'paiement']))))
      .then((lots) => lots.flat().map(([paiement]) => (paiement ? JSON.parse(paiement) : null))),
  ]);

  const parJour = {};
  for (const { creeLe } of comptes) {
    if (creeLe) parJour[jourDe(creeLe)] = (parJour[jourDe(creeLe)] ?? 0) + 1;
  }
  const themes = {};
  for (const s of stats) {
    for (const [id, t] of Object.entries(s.themes ?? {})) {
      // Le « thème » d'un quiz personnalisé est le sien propre : il ne sort pas.
      if (!/^[a-z0-9-]{1,30}$/.test(id) || id.startsWith('perso')) continue;
      themes[id] ??= { manches: 0, bonnes: 0 };
      themes[id].manches += t.manches ?? 0;
      themes[id].bonnes += t.bonnes ?? 0;
    }
  }
  return {
    comptes: { total: comptes.length, parJour, ontJoue: stats.filter((s) => s.parties > 0).length },
    themes,
    persos: { total: persos.length, payes: persos.filter((p) => p && !p.rembourse).length },
  };
}

/* --- Les ventes du site ------------------------------------------------------ */

async function ventes(maintenant) {
  const mode = modeDeVente();
  if (!mode) return { mode, liste: [] };
  const noms = Object.fromEntries((await lesArticles()).map((a) => [a.id, a.nom]));
  const { caisses, incomplet } = await lireLesCaisses(maintenant - 366 * JOUR_MS);
  return {
    mode,
    incomplet,
    liste: caisses
      .filter(({ marque }) => marque.produit === PRODUIT || marque.produit === PRODUIT_PACK)
      .map(({ marque, date, ...reste }) => ({
        ...reste,
        date,
        jour: jourDe(date),
        nom: marque.produit === PRODUIT ? 'Quiz personnalisé' : noms[marque.article] ?? 'Pack retiré',
      })),
  };
}

/* --- La route ---------------------------------------------------------------- */

/** Un pack se nomme par son identifiant, ou par celui de l'App Store et de Google Play. */
const lesNoms = async () => Object.fromEntries([...await catalogue(''), ...await offres('')]
  .flatMap(({ id, produitApple, nom }) => [[id, nom], [produitApple, nom]]));

const seul = (quoi, promesse) => promesse.catch((e) => {
  console.error('[admin]', quoi, e.message);
  return { erreur: e.status ? e.message : 'Ces chiffres ne répondent pas. Réessaie dans un instant.' };
});

/** POST /api/admin. Une seule lecture, qui rend tout ce que la page affiche. */
export async function handleAdminRequest({ method, headers }) {
  if (method !== 'POST') return { status: 405, body: { error: 'Méthode non permise.' } };
  try {
    await exigerUnAdmin(headers);
    const maintenant = Date.now();
    const [jours, base, boutique, noms] = await Promise.all([
      seul('compteurs', lireLesMesures(maintenant)),
      seul('base', inventaire()),
      seul('ventes', ventes(maintenant)),
      lesNoms(),
    ]);
    return { status: 200, body: { aujourdhui: jourDe(maintenant), jours, base, boutique, noms } };
  } catch (e) {
    const status = e?.status ?? 500;
    if (status >= 500) console.error('[admin]', e);
    return { status, body: { error: e?.status ? e.message : 'Le tableau de bord a rencontré un problème.' } };
  }
}
