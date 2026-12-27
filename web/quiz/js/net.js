// Dialogue avec le relais de salons.
//
// Deux choses seulement se passent ici, mais la seconde est le cœur du jeu.
//
// 1. Des appels HTTP courts. Pas de WebSocket : les points dépendent de la
//    rapidité *mesurée sur le pupitre*, pas de l'instant où le relais reçoit la
//    réponse, donc la latence n'entre jamais dans le score et un simple sondage
//    suffit largement.
//
// 2. Le calage d'horloge. Tous les pupitres doivent découvrir la question au
//    même instant, sinon celui dont le téléphone sonde à contretemps part avec
//    une demi-seconde de retard — sur un barème dégressif, c'est la partie
//    faussée. Chaque réponse du relais porte son heure ; on en déduit l'écart
//    avec l'horloge locale, et tout le jeu se raisonne ensuite en heure relais.

const RELAY_KEY = 'quizroom.relay';

/**
 * Où joindre le relais.
 *
 * Servie sur le web, la PWA vient du même serveur que l'API : l'origine
 * courante suffit, et c'est ce que veut dire la chaîne vide.
 *
 * Dans l'application native, la page vit sur `capacitor://localhost`, où il n'y
 * a aucune API — le relais doit donc être nommé, sans quoi chaque appel part
 * dans le vide. C'est le build qui inscrit son adresse dans la page.
 */
export function relayBase() {
  try {
    const choisi = localStorage.getItem(RELAY_KEY);
    if (choisi) return choisi;
  } catch { /* stockage indisponible : on prendra la valeur du build */ }
  return globalThis.QUIZ_RELAIS ?? '';
}

/**
 * L'adresse publique du jeu, celle qu'on envoie à ses amis.
 *
 * Sur le web, c'est la page elle-même. Dans l'application, la page est à
 * `capacitor://localhost` : un lien construit dessus n'ouvre rien chez
 * personne, il faut donner celui du site.
 */
export function adresseDuJeu() {
  return globalThis.QUIZ_RELAIS
    ? `${globalThis.QUIZ_RELAIS}/jouer/`
    : `${location.origin}${location.pathname}`;
}

export function setRelayBase(url) {
  try {
    if (url) localStorage.setItem(RELAY_KEY, url.replace(/\/+$/, ''));
    else localStorage.removeItem(RELAY_KEY);
  } catch { /* navigation privée : on se contentera de l'origine courante */ }
}

/* --- Horloge ------------------------------------------------------------- */

// Estimation à la Cristian : on retient l'échantillon dont l'aller-retour a été
// le plus court, parce que c'est celui dont l'hypothèse « la moitié à l'aller,
// la moitié au retour » est la moins fausse.
let offset = 0;
let bestRtt = Infinity;

function noteClock(serverNow, sentAt, receivedAt) {
  if (!Number.isFinite(serverNow)) return;
  const rtt = receivedAt - sentAt;
  if (rtt > bestRtt * 2 && bestRtt !== Infinity) return;
  if (rtt <= bestRtt) {
    bestRtt = rtt;
    offset = serverNow + rtt / 2 - receivedAt;
  }
}

/** L'heure du relais, telle que ce pupitre la reconstitue. */
export function serverNow() {
  return Date.now() + offset;
}

export function clockQuality() {
  return bestRtt;
}

/* --- Appels -------------------------------------------------------------- */

async function call(method, params = {}, body, signal) {
  const url = new URL(`${relayBase()}/api/room`, location.href);
  for (const [key, value] of Object.entries(params)) {
    if (value != null) url.searchParams.set(key, String(value));
  }

  const sentAt = Date.now();
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal,
  });
  const receivedAt = Date.now();

  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    throw Object.assign(new Error(payload?.error ?? 'Le relais ne répond pas.'), {
      status: res.status,
    });
  }
  noteClock(payload?.now, sentAt, receivedAt);
  return payload;
}

export const createRoom = () => call('POST', {}, {});

/**
 * Entrer dans un salon. Le relais renvoie l'identifiant retenu : c'est lui qui
 * fait foi, et l'appelant doit l'adopter — sans quoi la régie ne reconnaîtrait
 * plus ce joueur dans sa propre table et ses réponses ne compteraient pas.
 */
export const joinRoom = (code, joueur) =>
  call('POST', { code, action: 'join' }, { playerId: joueur.id, name: joueur.name });

export const pollRoom = (code, since) => call('GET', { code, since });

// Au-delà, on tient l'envoi pour perdu : sur un réseau mobile, une requête peut
// rester suspendue bien plus longtemps qu'une manche.
const PATIENCE_ENVOI_MS = 2500;
const ENTRE_DEUX_ESSAIS_MS = 250;

/**
 * Déposer une réponse, en insistant jusqu'à `jusqua` (heure du relais) tant que
 * `utile()` le dit. Sans `jusqua`, un seul essai : une tentative sur le fil rouge
 * envoyée deux fois coûterait deux pénalités.
 */
export async function sendAnswer(code, answer, { jusqua = null, utile = () => true } = {}) {
  for (;;) {
    const coupe = new AbortController();
    const minuterie = jusqua === null ? null : setTimeout(() => coupe.abort(), PATIENCE_ENVOI_MS);
    try {
      return await call('POST', { code, action: 'answer' }, answer, coupe.signal);
    } catch (erreur) {
      const refus = erreur?.status >= 400 && erreur.status < 500;   // insister n'y changerait rien
      if (jusqua === null || refus || !utile() || serverNow() >= jusqua) throw erreur;
    } finally {
      clearTimeout(minuterie);
    }
    await new Promise((ok) => { setTimeout(ok, ENTRE_DEUX_ESSAIS_MS); });
    if (!utile()) return null;
  }
}

/** `recus` : les clés des réponses reçues au battement d'avant, que le relais peut oublier. */
export const publishState = (code, hostToken, state, recus) =>
  call('POST', { code }, { hostToken, state, recus });
