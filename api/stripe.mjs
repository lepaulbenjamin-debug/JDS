// Fonction Vercel : POST /api/stripe, appelée par Stripe et personne d'autre.
//
// Pas la même forme que ses voisines, et c'est voulu : `request.text()` rend le
// corps exact, que Stripe a signé. Les autres routes reçoivent un JSON déjà relu.

import { handleStripeRequest } from '../lib/paiement.js';

export async function POST(request) {
  const { status, body } = await handleStripeRequest({
    method: 'POST',
    brut: await request.text(),
    signature: request.headers.get('stripe-signature'),
  });
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}
