// Ce qu'on demande à Stripe, et rien de plus : ouvrir une caisse, rendre l'argent,
// reconnaître une notification authentique, relire les ventes.
//
// Aucune dépendance : l'API est un POST de formulaire. Ce fichier ne sait rien
// de ce qu'on vend ; `lib/anecdotes.js` et `lib/vente-packs.js` décident de ce
// qu'un paiement ouvre, et `lib/paiement.js` reçoit les notifications.

import { createHmac, timingSafeEqual } from 'node:crypto';

import { vendeurComplet } from './vendeur.js';

// Le quiz personnalisé, TTC. Fixé ici, jamais reçu du navigateur. Les packs, eux,
// portent leur prix dans `packs/`.
export const PRIX_CENTIMES = 999;

// Le compte Stripe peut servir à d'autres sites du même propriétaire. Toutes ses
// ventes arrivent alors à notre adresse : sans cette marque, on n'y touche pas.
export const PRODUIT = 'quiz-entre-amis:perso';
export const PRODUIT_PACK = 'quiz-entre-amis:pack';

// Le secret d'une notification vaut cinq minutes : rejouée plus tard, elle est refusée.
const TOLERANCE_S = 300;

const PAGES_MAX = 20;                      // deux mille pages de paiement : au-delà, on le dit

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
 * Les pages de paiement ouvertes depuis cette date, et ce qu'elles sont devenues.
 * Ni nom ni courriel : le tableau de bord compte, Stripe garde les fiches.
 */
export async function lireLesCaisses(depuis) {
  const caisses = [];
  let apres = null;
  let encore = true;
  for (let page = 0; encore && page < PAGES_MAX; page += 1) {
    const demande = new URLSearchParams({
      limit: '100',
      'created[gte]': String(Math.floor(depuis / 1000)),
      // Les frais et les remboursements sont sur le débit, pas sur la page.
      'expand[]': 'data.payment_intent.latest_charge.balance_transaction',
      ...(apres ? { starting_after: apres } : {}),
    });
    let res;
    try {
      res = await fetch(`https://api.stripe.com/v1/checkout/sessions?${demande}`, {
        headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
      });
    } catch {
      throw erreur(502, 'Stripe est injoignable. Réessaie dans un instant.');
    }
    const recu = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error('[stripe] lecture', res.status, recu.error?.code ?? recu.error?.type ?? '');
      throw erreur(502, res.status === 403
        ? 'La clé Stripe n’a pas le droit de lire les ventes. Dans Stripe, donne-lui la lecture de Checkout Sessions, PaymentIntents, Charges et Balance.'
        : 'Stripe n’a pas voulu donner les ventes. Réessaie dans un instant.');
    }
    caisses.push(...recu.data.map(resumer));
    encore = Boolean(recu.has_more);
    apres = recu.data.at(-1)?.id;
  }
  return { caisses, incomplet: encore };
}

function resumer(caisse) {
  const debit = caisse.payment_intent?.latest_charge;
  const mouvement = debit?.balance_transaction;
  const base = { marque: caisse.metadata ?? {}, date: (debit?.created ?? caisse.created) * 1000 };
  // `no_payment_required` : un code à 100 %. Rien d'encaissé, mais bien une vente.
  if (!['paid', 'no_payment_required'].includes(caisse.payment_status)) {
    return { ...base, etat: caisse.status === 'open' ? 'ouverte' : 'abandonnee', centimes: 0, net: 0 };
  }
  // En euros sur le solde, même si le client a payé dans une autre monnaie.
  const centimes = mouvement?.amount ?? caisse.amount_total;
  const rendu = debit?.amount ? Math.round(centimes * (debit.amount_refunded ?? 0) / debit.amount) : 0;
  return {
    ...base,
    etat: debit?.refunded ? 'remboursee' : 'payee',
    centimes,
    // Stripe garde ses frais sur un remboursement : ce jour-là, le net est négatif.
    net: centimes - rendu - (mouvement?.fee ?? 0),
  };
}

/** D'où l'on nous parle, pour y ramener l'acheteur : le site, une préversion, ou ce poste. */
export function origineDe(headers) {
  const hote = String(headers?.['x-forwarded-host'] ?? headers?.host ?? '');
  if (!/^[\w.-]+(:\d+)?$/.test(hote)) return 'https://www.quizentreamis.fr';
  return `${/^(localhost|127\.|10\.|192\.168\.)/.test(hote) ? 'http' : 'https'}://${hote}`;
}

/**
 * Une page de paiement. `marque` est tout ce que Stripe apprend de l'achat, et
 * tout ce qui nous reviendra : des identifiants, jamais un prénom ni une anecdote.
 */
export async function ouvrirUneCaisse({ nom, description, centimes, marque, succes, abandon, reference, fin, codes = false }) {
  const champs = {
    mode: 'payment',
    locale: 'fr',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'eur',
    'line_items[0][price_data][unit_amount]': String(centimes),
    'line_items[0][price_data][product_data][name]': nom,
    'line_items[0][price_data][product_data][description]': description,
    'custom_text[submit][message]':
      'Accès immédiat. Vous avez demandé à commencer tout de suite et renoncé au délai de rétractation de 14 jours.',
    'payment_intent_data[description]': `Quiz entre amis : ${nom}`,
    success_url: succes,
    cancel_url: abandon,
    expires_at: String(Math.floor(fin / 1000)),
    client_reference_id: reference,
    // Le champ « code promotionnel ». Les codes se créent et se limitent chez Stripe.
    ...(codes ? { allow_promotion_codes: 'true' } : {}),
  };
  // L'accord est daté : c'est lui qui permet de fournir sans attendre.
  const complete = { ...marque, acces_immediat_accepte: new Date().toISOString() };
  // Sur le paiement aussi : c'est de là que part l'annonce d'un remboursement.
  for (const [cle, valeur] of Object.entries(complete)) {
    champs[`metadata[${cle}]`] = valeur;
    champs[`payment_intent_data[metadata][${cle}]`] = valeur;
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
