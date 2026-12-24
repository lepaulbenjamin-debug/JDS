// Vérifier un achat Google Play, sans jamais croire le téléphone.
//
// Apple signe ses transactions, et tout se vérifie hors ligne (`apple.js`).
// Google fait autrement : le téléphone reçoit un jeton opaque, et la seule façon
// de savoir ce qu'il vaut est de le demander à Google. Ce module appelle donc
// l'API Google Play Developer, avec un compte de service.
//
// Trois différences avec Apple, qui changent le code :
//
//  1. Un achat « en attente » existe pour de bon (paiement en espèces, accord
//     d'un parent). Il a déjà un jeton : l'ouvrir serait donner le pack avant
//     d'être payé.
//  2. Un achat doit être ACCUSÉ RÉCEPTION sous trois jours. Sinon Google
//     rembourse l'acheteur de lui-même. On ne le fait qu'une fois le pack
//     inscrit, jamais avant.
//  3. La réponse dépend d'un appel réseau. Google injoignable n'est pas un achat
//     refusé : c'est une panne passagère, à dire comme telle.
//
// Faute de compte de service configuré, ce module REFUSE de valider.

import { createSign } from 'node:crypto';

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const PORTEE = 'https://www.googleapis.com/auth/androidpublisher';
const JETONS = 'https://oauth2.googleapis.com/token';
const DELAI = 8000;

const refus = (message, status = 400) => Object.assign(new Error(message), { status });

/**
 * Le compte de service : le fichier JSON de Google Cloud, encodé en base64 dans
 * `GOOGLE_PLAY_COMPTE_SERVICE`. En base64 parce que la clé privée contient des
 * retours à la ligne, que les formulaires d'hébergeur abîment volontiers.
 */
function compteDeService() {
  const brut = (process.env.GOOGLE_PLAY_COMPTE_SERVICE ?? '').trim();
  if (!brut) throw refus('Vérification des achats Google Play non configurée.', 503);
  try {
    const texte = brut.startsWith('{') ? brut : Buffer.from(brut, 'base64').toString('utf8');
    const { client_email: email, private_key: cle } = JSON.parse(texte);
    if (email && cle) return { email, cle };
  } catch { /* le message est le même : la variable est inutilisable */ }
  // Jamais le contenu dans le message : il finirait dans un journal.
  throw refus('Le compte de service Google Play est illisible.', 503);
}

const enBase64Url = (objet) => Buffer.from(JSON.stringify(objet)).toString('base64url');

let acces = null;                      // { jeton, expire, email }

/** Pour les tests : oublier le jeton d'accès retenu. */
export const oublierLAcces = () => { acces = null; };

async function joindre(url, options) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(DELAI) });
  } catch {
    throw refus('Google Play ne répond pas. Réessaie dans un instant.', 503);
  }
}

/** Un jeton d'accès OAuth, gardé jusqu'à une minute de son échéance. */
async function jetonDAcces() {
  const { email, cle } = compteDeService();
  if (acces?.email === email && acces.expire > Date.now()) return acces.jeton;

  const maintenant = Math.floor(Date.now() / 1000);
  const signe = `${enBase64Url({ alg: 'RS256', typ: 'JWT' })}.${enBase64Url({
    iss: email, scope: PORTEE, aud: JETONS, iat: maintenant, exp: maintenant + 3600,
  })}`;
  let signature;
  try {
    signature = createSign('RSA-SHA256').update(signe).sign(cle, 'base64url');
  } catch {
    throw refus('Le compte de service Google Play est illisible.', 503);
  }

  const reponse = await joindre(JETONS, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${signe}.${signature}`,
    }),
  });
  if (!reponse.ok) throw refus(`Google refuse le compte de service (${reponse.status}).`, 503);
  const { access_token: jeton, expires_in: duree } = await reponse.json();
  acces = { jeton, email, expire: Date.now() + (Number(duree ?? 3600) - 60) * 1000 };
  return jeton;
}

/**
 * Ce que le plugin Android rend pour un achat : « produit:jeton ».
 *
 * Une seule chaîne, comme le JWS d'Apple, pour que l'appli transmette les deux
 * sans les ouvrir. Un identifiant de produit ne contient jamais de deux-points.
 */
export function decouperAchat(achat) {
  const trouve = /^([a-z0-9][a-z0-9._]{0,146}):([\w.~-]{10,2000})$/i.exec(String(achat ?? ''));
  if (!trouve) throw refus('Achat illisible.');
  return { productId: trouve[1], jeton: trouve[2] };
}

const adresse = (paquet, { productId, jeton }) =>
  `${API}/${encodeURIComponent(paquet)}/purchases/products/${encodeURIComponent(productId)}`
  + `/tokens/${encodeURIComponent(jeton)}`;

/**
 * Demande à Google ce que vaut un achat, et rend son contenu s'il est payé.
 *
 * Le nom du paquet est dans l'adresse : un jeton émis pour une autre
 * application, ou pour un autre produit, n'y répond pas.
 */
export async function verifierAchat(achat, { paquet } = {}) {
  if (!paquet) throw refus('Identifiant d’application non configuré.', 500);
  const morceaux = decouperAchat(achat);
  const reponse = await joindre(adresse(paquet, morceaux), {
    headers: { authorization: `Bearer ${await jetonDAcces()}` },
  });

  // 400, 404, 410 : Google ne connaît pas ce jeton, ou plus. C'est un refus.
  if ([400, 404, 410].includes(reponse.status)) throw refus('Achat inconnu de Google Play.');
  // Tout le reste (droits du compte de service, quota, panne) est de notre côté.
  if (!reponse.ok) {
    throw refus(`Google Play n’a pas pu vérifier l’achat (${reponse.status}).`, 503);
  }

  const lu = await reponse.json();
  // 0 : payé, 1 : annulé ou remboursé, 2 : en attente. On n'ouvre que sur 0
  // écrit noir sur blanc : un champ absent ne vaut pas paiement.
  if (lu.purchaseState === 2) throw refus('Achat en attente de paiement.', 402);
  if (lu.purchaseState !== 0) throw refus('Achat annulé ou remboursé.', 403);

  return {
    ...morceaux,
    accuse: lu.acknowledgementState === 1,
    essai: lu.purchaseType === 0,
  };
}

/** Dit à Google que le pack est livré. Sans quoi il rembourse sous trois jours. */
export async function accuserReception(achat, { paquet }) {
  const reponse = await joindre(`${adresse(paquet, decouperAchat(achat))}:acknowledge`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await jetonDAcces()}`,
      'content-type': 'application/json',
    },
    body: '{}',
  });
  if (!reponse.ok) throw refus(`Accusé de réception refusé (${reponse.status}).`, 503);
}
