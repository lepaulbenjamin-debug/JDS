// Les notifications de Stripe. Elles seules ouvrent un quiz, ou le referment :
// la page de retour, elle, se fabrique dans une barre d'adresse.
//
// Stripe renvoie la même notification tant qu'on ne répond pas 200, et parfois
// deux fois sans raison. Chaque geste ici peut donc être refait sans dommage.

import { encaisser, confirmer, annuler, MOIS_PAYES } from './anecdotes.js';
import { lireLaNotification, modeDeVente, rendreLArgent, PRIX_CENTIMES, PRODUIT } from './stripe.js';
import { VENDEUR } from './vendeur.js';

const SITE = 'https://www.quizentreamis.fr';
const jour = (date) => new Date(date).toLocaleDateString('fr-FR', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris',
});
export const prixAffiche = `${(PRIX_CENTIMES / 100).toFixed(2).replace('.', ',')} €`;

/**
 * La confirmation d'achat. Pas une politesse : la loi veut que l'accord donné sur
 * le délai de rétractation soit confirmé par écrit. Rien sur le contenu du quiz.
 */
async function ecrireALAcheteur(email, { paiement, date, expire }) {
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
      subject: 'Votre quiz personnalisé est débloqué',
      text: [
        'Merci ! Votre quiz personnalisé est complet : toutes les anecdotes, la voix de Troy et ses piques.',
        '',
        `Commande du ${jour(date)} — quiz personnalisé complet, ${prixAffiche} TTC, paiement unique, sans abonnement.`,
        `Référence : ${paiement}`,
        `Le quiz et ses anecdotes sont gardés jusqu’au ${jour(expire)}, puis effacés.`,
        '',
        'Pour le retrouver : ouvrez votre lien privé, ou connectez-vous au compte où il est rangé. '
          + 'Nous ne pouvons pas vous renvoyer ce lien : nous n’en gardons pas de copie.',
        '',
        'Avant de payer, vous avez demandé que l’accès commence tout de suite et reconnu perdre votre droit '
          + 'de rétractation de 14 jours (article L221-28, 13° du code de la consommation). '
          + 'Ce message vous le confirme. Les garanties légales, elles, restent entières.',
        '',
        `Vendeur : ${VENDEUR.nom ?? 'Quiz entre amis'}`,
        `Conditions de vente : ${SITE}/conditions-de-vente`,
        `Un problème ? ${SITE}/contact`,
      ].join('\n'),
    }),
  });
  if (!res.ok) throw new Error(`confirmation d’achat refusée par Resend (${res.status})`);
}

async function unPaiement(caisse, date) {
  // Un virement ou un prélèvement se confirme plus tard, par un autre événement.
  if (caisse.payment_status !== 'paid') return;
  const paiement = caisse.payment_intent;
  const { issue, ...achat } = await encaisser({
    id: caisse.metadata.quiz, paiement, date, mode: caisse.livemode ? 'reel' : 'test',
  });
  // Quiz supprimé pendant le paiement, ou payé deux fois : l'argent n'a rien ouvert.
  if (issue === 'rien') { await rendreLArgent(paiement); return; }
  if (issue !== 'ouvert') return;
  try {
    await ecrireALAcheteur(caisse.customer_details?.email, { paiement, ...achat });
  } catch (e) {
    // En vrai, l'échec remonte : Stripe rappellera, et le message partira.
    if (caisse.livemode) throw e;
    console.warn('[paiement] essai :', e.message);
  }
  await confirmer(caisse.metadata.quiz, paiement);
}

async function traiter({ type, created, data }) {
  const objet = data?.object ?? {};
  if (objet.metadata?.produit !== PRODUIT) return;
  const date = created * 1000;
  if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') {
    await unPaiement(objet, date);
  }
  // `refunded` n'est vrai que si tout est rendu : un geste partiel ne referme rien.
  if (type === 'charge.refunded' && objet.refunded) {
    await annuler({ id: objet.metadata.quiz, paiement: objet.payment_intent, date });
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
