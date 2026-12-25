// Fonction Vercel : POST /api/boutique, la vente des packs sur le site.
//
// Aucun en-tête CORS, et c'est voulu : l'application, qui vit à une autre
// adresse, ne peut pas appeler cette caisse. Elle a celle de son magasin.

import { handleBoutiqueRequest } from '../lib/vente-packs.js';

export default async function handler(request, response) {
  const { status, body } = await handleBoutiqueRequest({
    method: request.method, body: request.body, headers: request.headers,
  });
  response.setHeader('cache-control', 'private, no-store');
  return response.status(status).json(body);
}
