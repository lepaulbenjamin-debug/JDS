// La vente des packs sur le site, par carte.
//
// L'achat va au COMPTE, jamais à l'appareil : c'est ce qui le fait retrouver sur
// un autre téléphone, et dans l'application, qui vend les mêmes packs.
//
// Il est rangé avec le numéro de son paiement (`carte:reel:pi_…:geek`) plutôt que
// comme un pack nu. Un remboursement retire alors ce paiement-là, et rien de ce
// que la même personne a pu acheter sur l'App Store.

import { coffre, compteDuJeton, compteExiste, lireLeJeton } from './comptes.js';
import { inscrireUnPaiement, lesArticles, packsDeLaLicence, retirerUnPaiement } from './packs.js';
import { modeDeVente, origineDe, ouvrirUneCaisse, PRODUIT_PACK } from './stripe.js';

const CAISSE_MS = 60 * 60 * 1000;          // Stripe veut entre 30 minutes et 24 heures
const MEMOIRE_S = 400 * 24 * 3600;         // de quoi reconnaître une notification répétée
const clePaiement = (paiement) => `quizroom:achat-pack:${paiement}`;

const erreur = (status, message) => Object.assign(new Error(message), { status });

const articleDe = async (id) => (await lesArticles()).find((a) => a.id === id) ?? null;

/* --- Les gestes de la page -------------------------------------------------- */

/** Ce qui se vend, et ce que ce compte a déjà. */
async function voir(_demande, { compte }) {
  const acquis = compte ? await packsDeLaLicence(compte.id) : [];
  return {
    mode: modeDeVente(),
    compte: compte ? { email: compte.email, licence: compte.id } : null,
    articles: (await lesArticles()).map(({ id, centimes, packs }) => {
      const deja = packs.filter((p) => acquis.includes(p)).length;
      return { id, centimes, nombre: packs.length, deja, possede: deja === packs.length };
    }),
  };
}

/** Ouvre la page de paiement. Rien n'est débloqué ici. */
async function acheter({ article: demande, accord }, { compte, origine }) {
  const mode = modeDeVente();
  if (!mode) throw erreur(409, 'La vente est fermée pour le moment.');
  if (!compte) throw erreur(401, 'Connecte-toi d’abord : c’est ton compte qui garde le pack.');
  const article = await articleDe(String(demande ?? ''));
  if (!article) throw erreur(404, 'Ce pack n’existe pas.');
  if (accord !== true) throw erreur(400, 'Coche d’abord la case au-dessus du bouton.');
  const acquis = await packsDeLaLicence(compte.id);
  if (article.packs.every((p) => acquis.includes(p))) throw erreur(409, 'Tu l’as déjà : il est dans ton compte.');

  const page = `${origine}/packs-de-questions/`;
  return {
    url: await ouvrirUneCaisse({
      nom: article.offre ? article.nom : `Pack de questions ${article.nom}`,
      description: `${article.nombre} questions à jouer entre amis. Paiement unique, sans abonnement.`,
      centimes: article.centimes,
      marque: { produit: PRODUIT_PACK, compte: compte.id, article: article.id },
      succes: `${page}?retour=paye&article=${article.id}`,
      abandon: `${page}?retour=annule`,
      reference: article.id,
      fin: Date.now() + CAISSE_MS,
    }),
  };
}

const GESTES = { voir, acheter };

/** POST /api/boutique, le geste dans `action`. */
export async function handleBoutiqueRequest({ method, body, headers }) {
  if (method !== 'POST') return { status: 405, body: { error: 'Méthode non permise.' } };
  const demande = body && typeof body === 'object' ? body : {};
  const geste = Object.hasOwn(GESTES, String(demande.action)) ? GESTES[demande.action] : null;
  if (!geste) return { status: 404, body: { error: 'Action inconnue.' } };
  try {
    const compte = await compteDuJeton(lireLeJeton(headers, null));
    return { status: 200, body: await geste(demande, { compte, origine: origineDe(headers) }) };
  } catch (e) {
    const status = e?.status ?? 500;
    if (status >= 500) console.error('[boutique]', e);
    return { status, body: { error: e?.status ? e.message : 'La boutique a rencontré un problème. Réessaie.' } };
  }
}

/* --- Ce que Stripe annonce -------------------------------------------------- */

/** Mêmes issues que pour un quiz : `ouvert`, `deja`, ou `rien` (à rembourser). */
export async function encaisserUnPack({ compte, article: id, paiement, date, mode }) {
  const note = await coffre().get(clePaiement(paiement));
  if (note?.rembourse || note?.confirme) return { issue: 'deja' };

  const article = await articleDe(id);
  if (!note) {
    if (!article || !await compteExiste(compte)) return { issue: 'rien' };
    // Payé dans deux onglets, ou entre-temps sur l'App Store. Ce paiement-ci est
    // mis à part : une notification répétée ne doit pas se prendre pour un double.
    const acquis = await packsDeLaLicence(compte, { sauf: paiement });
    if (article.packs.every((p) => acquis.includes(p))) return { issue: 'rien' };
  }
  await inscrireUnPaiement(compte, { mode, paiement, article: id });
  await coffre().set(clePaiement(paiement), { date }, MEMOIRE_S);
  return { issue: 'ouvert', date, article };
}

export const confirmerUnPack = (paiement) => coffre().set(clePaiement(paiement), { confirme: true }, MEMOIRE_S);

/** Noté même si le paiement n'est pas encore arrivé : dans l'autre ordre, il rouvrirait le pack. */
export async function annulerUnPack({ compte, article, paiement, mode }) {
  await coffre().set(clePaiement(paiement), { rembourse: true }, MEMOIRE_S);
  await retirerUnPaiement(compte, { mode, paiement, article });
}
