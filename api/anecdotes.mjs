// Fonction Vercel : /api/anecdotes
//
// Tout le travail est dans `lib/anecdotes.js`, partagé avec le serveur Node
// autonome. Pas d'en-têtes CORS, contrairement aux salons et aux packs : ces
// pages ne vivent que sur le site, l'application n'appelle pas cette route.

import { handleAnecdotesRequest } from '../lib/anecdotes.js';

export default async function handler(request, response) {
  const { status, body } = await handleAnecdotesRequest({
    method: request.method,
    body: request.body,
    headers: request.headers,
  });
  response.setHeader('cache-control', 'private, no-store');
  return response.status(status).json(body);
}
