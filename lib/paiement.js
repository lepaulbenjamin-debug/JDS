// Les notifications de Stripe. Elles seules ouvrent un quiz ou un pack, ou le
// referment : la page de retour, elle, se fabrique dans une barre d'adresse.
//
// Stripe renvoie la même notification tant qu'on ne répond pas 200, et parfois
// deux fois sans raison. Chaque geste ici peut donc être refait sans dommage.

import { encaisser, confirmer, annuler } from './anecdotes.js';
import { lireLaNotification, modeDeVente, rendreLArgent, PRIX_CENTIMES, PRODUIT, PRODUIT_PACK } from './stripe.js';
import { annulerUnPack, confirmerUnPack, encaisserUnPack } from './vente-packs.js';
import { VENDEUR } from './vendeur.js';

const SITE = 'https://www.quizentreamis.fr';
const jour = (date) => new Date(date).toLocaleDateString('fr-FR', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris',
});
const enEuros = (centimes) => `${(centimes / 100).toFixed(2).replace('.', ',')} €`;
export const prixAffiche = enEuros(PRIX_CENTIMES);

/**
 * Ce qui se vend, et ce que chaque annonce y change. `encaisser` rend `issue` :
 * `ouvert`, `deja`, ou `rien` quand l'argent n'a rien ouvert et doit repartir.
 */
const RAYONS = {
  [PRODUIT]: {
    encaisser: ({ quiz }, paiement) => encaisser({ id: quiz, ...paiement }),
    confirmer: ({ quiz }, paiement) => confirmer(quiz, paiement),
    annuler: ({ quiz }, paiement) => annuler({ id: quiz, ...paiement }),
    lettre: ({ expire, verse }) => ({
      sujet: 'Votre quiz personnalisé est débloqué',
      merci: 'Merci ! Votre quiz personnalisé est complet : toutes les anecdotes, la voix de Troy et ses piques.',
      article: `quiz personnalisé complet, ${verse ?? prixAffiche}`,
      duree: `Le quiz et ses anecdotes sont gardés jusqu’au ${jour(expire)}, puis effacés.`,
      retrouver: 'Pour le retrouver : ouvrez votre lien privé, ou connectez-vous au compte où il est rangé. '
        + 'Nous ne pouvons pas vous renvoyer ce lien : nous n’en gardons pas de copie.',
    }),
  },
  [PRODUIT_PACK]: {
    encaisser: ({ compte, article }, paiement) => encaisserUnPack({ compte, article, ...paiement }),
    confirmer: (_, paiement) => confirmerUnPack(paiement),
    annuler: ({ compte, article }, paiement) => annulerUnPack({ compte, article, ...paiement }),
    lettre: ({ article: { nom, prix, offre } }) => ({
      sujet: offre ? 'Vos packs de questions sont débloqués' : `Votre pack ${nom} est débloqué`,
      merci: offre ? 'Merci ! Tous les packs de questions sont à vous, y compris ceux qui sortiront plus tard.'
        : `Merci ! Le pack ${nom} est à vous.`,
      article: `${offre ? `offre « ${nom} »` : `pack de questions ${nom}`}, ${prix}`,
      duree: 'Acquis sans limite de date, tant que votre compte Quiz entre amis existe.',
      retrouver: `Pour jouer : ouvrez ${SITE}/jouer/ et connectez-vous avec le même compte. `
        + 'Les questions se téléchargent toutes seules, et se jouent ensuite même sans réseau.',
    }),
  },
};

/** La marque vient de l'extérieur : seuls nos propres rayons répondent. */
const rayonDe = (objet) => {
  const produit = String(objet.metadata?.produit ?? '');
  return Object.hasOwn(RAYONS, produit) ? RAYONS[produit] : null;
};

/**
 * La confirmation d'achat. Pas une politesse : la loi veut que l'accord donné sur
 * le délai de rétractation soit confirmé par écrit. Rien sur le contenu d'un quiz.
 */
async function ecrireALAcheteur(email, { paiement, date }, lettre) {
  const cle = process.env.QUIZROOM_MAIL_CLE;
  const expediteur = process.env.QUIZROOM_MAIL_DE;
  if (!cle || !expediteur || !email) throw new Error('confirmation d’achat impossible : courriel non configuré');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${cle}`,
      'content-type': 'application/json',
      'idempotency-key': `achat-${paiement}`,
    },
    body: JSON.stringify({
      from: expediteur,
      to: [email],
      subject: lettre.sujet,
      text: [
        lettre.merci,
        '',
        `Commande du ${jour(date)} — ${lettre.article}, paiement unique, sans abonnement.`,
        `Référence : ${paiement}`,
        lettre.duree,
        '',
        lettre.retrouver,
        '',
        'Avant de payer, vous avez demandé que l’accès commence tout de suite et reconnu perdre votre droit '
          + 'de rétractation de 14 jours (article L221-28, 13° du code de la consommation). '
          + 'Ce message vous le confirme. Les garanties légales, elles, restent entières.',
        '',
        `Vendeur : ${[VENDEUR.nom ?? 'Quiz entre amis', VENDEUR.statut, VENDEUR.siret && `SIRET ${VENDEUR.siret}`, VENDEUR.tva].filter(Boolean).join(', ')}`,
        `Conditions de vente : ${SITE}/conditions-de-vente`,
        `Un problème ? ${SITE}/contact`,
      ].join('\n'),
    }),
  });
  if (!res.ok) throw new Error(`confirmation d’achat refusée par Resend (${res.status})`);
}

const modeDe = (objet) => (objet.livemode ? 'reel' : 'test');

async function unPaiement(rayon, caisse, date) {
  // Un virement ou un prélèvement se confirme plus tard, par un autre événement.
  // Avec un code à 100 %, rien n'est à payer : la page elle-même sert de référence.
  const offert = caisse.payment_status === 'no_payment_required';
  if (!offert && caisse.payment_status !== 'paid') return;
  const paiement = offert ? caisse.id : caisse.payment_intent;
  // Ce qui a été versé, code déduit : la confirmation ne doit pas annoncer le plein tarif.
  const verse = Number.isInteger(caisse.amount_total) && caisse.currency === 'eur' ? enEuros(caisse.amount_total) : undefined;
  const { issue, ...achat } = await rayon.encaisser(caisse.metadata, { paiement, date, mode: modeDe(caisse) });
  // Quiz ou compte supprimé pendant le paiement, ou payé deux fois : l'argent n'a rien ouvert.
  if (issue === 'rien') {
    if (!offert) await rendreLArgent(paiement);
    return;
  }
  if (issue !== 'ouvert') return;
  try {
    await ecrireALAcheteur(caisse.customer_details?.email, { paiement, date: achat.date }, rayon.lettre({ ...achat, verse }));
  } catch (e) {
    // En vrai, l'échec remonte : Stripe rappellera, et le message partira.
    if (caisse.livemode) throw e;
    console.warn('[paiement] essai :', e.message);
  }
  await rayon.confirmer(caisse.metadata, paiement);
}

async function traiter({ type, created, data }) {
  const objet = data?.object ?? {};
  const rayon = rayonDe(objet);
  if (!rayon) return;
  const date = created * 1000;
  if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') {
    await unPaiement(rayon, objet, date);
  }
  // `refunded` n'est vrai que si tout est rendu : un geste partiel ne referme rien.
  if (type === 'charge.refunded' && objet.refunded) {
    await rayon.annuler(objet.metadata, { paiement: objet.payment_intent, date, mode: modeDe(objet) });
  }
}

/** POST /api/stripe. `brut` est le corps exact, en texte. */
export async function handleStripeRequest({ method, brut, signature }) {
  if (method !== 'POST') return { status: 405, body: { error: 'Méthode non permise.' } };
  if (!modeDeVente()) return { status: 503, body: { error: 'La vente n’est pas ouverte.' } };
  try {
    await traiter(lireLaNotification(brut, signature));
    return { status: 200, body: { recu: true } };
  } catch (e) {
    const status = e?.status === 400 ? 400 : 500;
    if (status === 500) console.error('[paiement]', e);
    return { status, body: { error: status === 400 ? e.message : 'À renvoyer plus tard.' } };
  }
}
