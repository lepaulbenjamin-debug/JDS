// Fonction Vercel : /api/packs
//
// Tout le travail est dans `lib/packs.js`, partagé avec le serveur Node
// autonome. Attention au déploiement : les fichiers de `packs/` doivent être
// inclus dans le paquet de la fonction, et surtout **jamais** copiés sous
// `web/`, qui est servi en statique par le CDN.

import { once } from 'node:events';

import { handlePackRequest } from '../lib/packs.js';
import { enTetesCors, estPreflight } from '../lib/cors.js';

// Un pack avec ses clips pèse dix mégaoctets. Vercel refuse une réponse d'un seul
// bloc au-delà de 4,5 Mo, mais laisse passer celle qui part par morceaux : sans ce
// découpage, le pack arrivait sans la voix de l'animateur, ou pas du tout. Le
// JSON reçu est le même, donc les applis déjà installées en profitent aussi.
const MORCEAU = 256 * 1024;

async function envoyer(response, status, body) {
  const octets = Buffer.from(JSON.stringify(body));
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  for (let debut = 0; debut < octets.length; debut += MORCEAU) {
    if (response.destroyed) return;           // l'appareil est parti
    if (!response.write(octets.subarray(debut, debut + MORCEAU))) {
      await Promise.race([once(response, 'drain'), once(response, 'close')]);
    }
  }
  response.end();
}

export default async function handler(request, response) {
  const cors = enTetesCors(request.headers?.origin);
  if (cors) for (const [nom, valeur] of Object.entries(cors)) response.setHeader(nom, valeur);
  if (estPreflight(request.method)) return response.status(204).end();

  const url = new URL(request.url, 'http://localhost');
  const { status, body } = await handlePackRequest({
    method: request.method,
    query: Object.fromEntries(url.searchParams),
    body: request.body,
  });
  // Le catalogue dépend de la licence : jamais de cache partagé.
  response.setHeader('cache-control', 'private, no-store');
  return envoyer(response, status, body);
}
