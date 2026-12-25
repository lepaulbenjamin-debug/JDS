// Fonction Vercel : POST /api/admin, le tableau de bord du propriétaire.
//
// Aucun en-tête CORS : seule la page /admin/ du site l'appelle.

import { handleAdminRequest } from '../lib/admin.js';

export default async function handler(request, response) {
  const { status, body } = await handleAdminRequest({ method: request.method, headers: request.headers });
  response.setHeader('cache-control', 'private, no-store');
  return response.status(status).json(body);
}
