// Ce qu'on demande à Stripe, et rien de plus : ouvrir une caisse, rendre
// l'argent, reconnaître une notification authentique.
//
// Aucune dépendance : l'API est un POST de formulaire. Ce fichier ne sait rien
// des quiz ; `lib/anecdotes.js` décide de ce qu'un paiement ouvre, et
// `lib/paiement.js` reçoit les notifications.

import { createHmac, timingSafeEqual } from 'node:crypto';

import { vendeurComplet } from './vendeur.js';

export const PRIX_CENTIMES = 999;            // TTC. Fixé ici, jamais reçu du navigateur.

// Le compte Stripe peut servir à d'autres sites du même propriétaire. Toutes ses
// ventes arrivent alors à notre adresse : sans cette marque, on n'y touche pas.
export const PRODUIT = 'quiz-entre-amis:perso';

// Le secret d'une notification vaut cinq minutes : rejouée plus tard, elle est refusée.
const TOLERANCE_S = 300;

const erreur = (status, message) => Object.assign(new Error(message), { status });

/**
 * `null` : on ne vend pas, et rien n'est verrouillé pour les nouveaux quiz.
 * `test` ou `reel` : selon la clé. Les deux secrets sont exigés, sinon on
 * encaisserait des paiements que personne ne viendrait nous annoncer.
 */
export function modeDeVente(vendeur) {
  const cle = process.env.STRIPE_SECRET_KEY ?? '';
  if (!cle || !process.env.STRIPE_WEBHOOK_SECRET) return null;
  if (/^[sr]k_test_/.test(cle)) return 'test';
  return /^[sr]k_live_/.test(cle) && vendeurComplet(vendeur) ? 'reel' : null;
}

async function appeler(chemin, champs, idempotence) {
  let res;
  try {
    res = await fetch(`https://api.stripe.com/v1/${chemin}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
        'content-type': 'application/x-www-form-urlencoded',
        ...(idempotence ? { 'idempotency-key': idempotence } : {}),
      },
      body: new URLSearchParams(champs).toString(),
    });
  } catch {
    throw erreur(502, 'Le paiement est injoignable. Réessaie dans un instant.');
  }
  const recu = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[stripe]', chemin, res.status, recu.error?.code ?? recu.error?.type ?? '');
    throw Object.assign(erreur(502, 'Le paiement n’a pas pu s’ouvrir. Réessaie dans un instant.'), {
      code: recu.error?.code,
    });
  }
  return recu;
}

/**
 * Une page de paiement pour un quiz. Stripe n'apprend que l'identifiant du quiz :
 * ni prénom, ni anecdote, ni la clé de l'organisateur.
 */
export async function ouvrirUneCaisse({ quiz, origine, fin }) {
  const retour = (issue) => `${origine}/quiz-perso/?retour=${issue}#${quiz}`;
  // L'accord est daté : c'est lui qui permet de fournir le quiz sans attendre.
  const marque = { produit: PRODUIT, quiz, acces_immediat_accepte: new Date().toISOString() };
  const champs = {
    mode: 'payment',
    locale: 'fr',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'eur',
    'line_items[0][price_data][unit_amount]': String(PRIX_CENTIMES),
    'line_items[0][price_data][product_data][name]': 'Quiz personnalisé complet',
    'line_items[0][price_data][product_data][description]':
      'Toutes les anecdotes, la voix de Troy et ses piques. Paiement unique, sans abonnement.',
    'custom_text[submit][message]':
      'Accès immédiat. Vous avez demandé à commencer tout de suite et renoncé au délai de rétractation de 14 jours.',
    'payment_intent_data[description]': 'Quiz entre amis : quiz personnalisé complet',
    success_url: retour('paye'),
    cancel_url: retour('annule'),
    expires_at: String(Math.floor(fin / 1000)),
    client_reference_id: quiz,
  };
  // Sur le paiement aussi : c'est de là que part l'annonce d'un remboursement.
  for (const [nom, valeur] of Object.entries(marque)) {
    champs[`metadata[${nom}]`] = valeur;
    champs[`payment_intent_data[metadata][${nom}]`] = valeur;
  }
  const { url } = await appeler('checkout/sessions', champs);
  if (!url) throw erreur(502, 'Le paiement n’a pas pu s’ouvrir. Réessaie dans un instant.');
  return url;
}

/** Tout rendre. Demandé deux fois, ou déjà fait : une seule fois quand même. */
export async function rendreLArgent(paiement) {
  try {
    await appeler('refunds', { payment_intent: paiement }, `rendre-${paiement}`);
  } catch (e) {
    if (e.code !== 'charge_already_refunded') throw e;
  }
}

/**
 * L'événement, si c'est bien Stripe qui l'envoie. `brut` est le corps tel que
 * reçu : relu puis réécrit en JSON, il n'aurait plus la même signature.
 */
export function lireLaNotification(brut, entete, maintenant = Date.now()) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const parties = String(entete ?? '').split(',').map((p) => p.trim().split('='));
  const quand = parties.find(([nom]) => nom === 't')?.[1];
  const signatures = parties.filter(([nom]) => nom === 'v1').map(([, valeur]) => valeur);
  if (!secret || !/^\d+$/.test(quand ?? '')) throw erreur(400, 'Signature absente.');

  const attendue = createHmac('sha256', secret).update(`${quand}.${brut}`).digest();
  const bonne = signatures.some((s) => {
    const recue = Buffer.from(s ?? '', 'hex');
    return recue.length === attendue.length && timingSafeEqual(recue, attendue);
  });
  if (!bonne) throw erreur(400, 'Signature refusée.');
  if (Math.abs(maintenant / 1000 - Number(quand)) > TOLERANCE_S) throw erreur(400, 'Notification trop ancienne.');
  try {
    return JSON.parse(brut);
  } catch {
    throw erreur(400, 'Notification illisible.');
  }
}
