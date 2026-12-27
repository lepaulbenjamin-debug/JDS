// Les packs de questions, côté pupitre.
//
// Le jeu de base est embarqué dans l'appli et le restera : c'est ce qui permet
// de jouer quand le Wi-Fi tombe. Les packs, eux, ne peuvent pas être livrés
// avec — un fichier posé sous `web/` est servi à qui le demande, et un pack que
// tout le monde télécharge n'est pas un pack payant. Ils arrivent donc par
// l'API, après vérification de la licence.
//
// Une fois arrivés, ils sont rangés en local. La promesse hors-ligne vaut aussi
// pour ce qu'on a acheté : un pack payé une fois doit se jouer même sans
// réseau, et surtout ne pas disparaître au milieu d'une soirée dans un endroit
// mal couvert.

import { relayBase } from './net.js';

const LICENCE_KEY = 'quizroom.licence';
const LICENCE_COMPTE_KEY = 'quizroom.licence.compte';
const CACHE_KEY = 'quizroom.packs';

/* --- La licence ----------------------------------------------------------- */

/**
 * L'identifiant d'achat de cet appareil. Il est créé à la première visite et ne
 * change plus : c'est lui qui relie un paiement aux packs débloqués.
 *
 * Il vit dans le navigateur, donc il se perd si l'on efface les données du
 * site. Une vraie boutique doit permettre de le retrouver — par courriel, par
 * exemple — mais c'est le travail du prestataire de paiement, pas d'ici.
 */
/**
 * La licence d'un compte connecté, si l'on en a ouvert un.
 *
 * Elle prend le pas sur celle de l'appareil : un achat suit alors la personne
 * et non le navigateur — c'est la meilleure raison de créer un compte, et ça
 * règle le défaut décrit juste au-dessus. Se déconnecter ramène simplement la
 * licence de l'appareil, qui n'a rien perdu.
 */
export function adopterLaLicence(id) {
  try {
    if (id) localStorage.setItem(LICENCE_COMPTE_KEY, id);
    else localStorage.removeItem(LICENCE_COMPTE_KEY);
  } catch { /* stockage indisponible */ }
}

export function licence() {
  try {
    const duCompte = localStorage.getItem(LICENCE_COMPTE_KEY);
    if (duCompte) return duCompte;
    const existante = localStorage.getItem(LICENCE_KEY);
    if (existante) return existante;
    const octets = new Uint8Array(16);
    crypto.getRandomValues(octets);
    const neuve = Array.from(octets, (o) => o.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(LICENCE_KEY, neuve);
    return neuve;
  } catch {
    return '';                 // navigation privée : pas d'achat possible
  }
}

/* --- Le cache local ------------------------------------------------------- */

function lireCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function ecrireCache(packs) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(packs));
  } catch {
    // Quota dépassé : on jouera avec ce qu'on a. Perdre un pack en cache est
    // désagréable, planter en pleine partie le serait bien davantage.
  }
}

/** Les questions de tous les packs déjà téléchargés sur cet appareil. */
export function questionsInstallees() {
  // Chaque question emporte l'identifiant de son pack. C'est ce qui permet de
  // jouer « une soirée manga » : sans cette étiquette, les questions du pack se
  // fondent dans les thèmes existants et ressortent diluées — vingt questions
  // de manga noyées dans les vingt-trois de « Cinéma & séries ».
  //
  // Posé à la lecture et non au rangement : les caches déjà écrits n'ont rien à
  // migrer, et un pack ne peut pas perdre son étiquette en cours de route.
  return Object.values(lireCache()).flatMap(
    (pack) => (pack.questions ?? []).map((question) => ({ ...question, pack: pack.id })),
  );
}

export function packsInstalles() {
  return Object.values(lireCache()).map(({ id, nom, emoji, resume, questions }) => ({
    id,
    nom,
    emoji,
    resume,
    nombre: questions?.length ?? 0,
  }));
}

/* --- L'API ---------------------------------------------------------------- */

// Chez le relais, et non à l'adresse de la page : dans l'application, la page
// vit sur `capacitor://localhost`, où la vitrine restait vide sans rien dire.
const adresseDeLAPI = () => new URL(`${relayBase()}/api/packs`, location.href);

async function appel(params) {
  const url = adresseDeLAPI();
  for (const [cle, valeur] of Object.entries(params)) {
    if (valeur != null) url.searchParams.set(cle, String(valeur));
  }
  const res = await fetch(url, { cache: 'no-store' });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    throw Object.assign(new Error(payload?.error ?? 'La boutique ne répond pas.'), {
      status: res.status,
    });
  }
  return payload;
}

/**
 * Le catalogue, complété par ce qui est déjà installé. Hors-ligne, on n'a pas
 * la vitrine mais on a nos packs : la partie doit rester jouable.
 */
export async function catalogue() {
  const installes = new Set(packsInstalles().map((p) => p.id));
  try {
    const { packs } = await appel({ licence: licence() });
    return packs.map((pack) => ({ ...pack, installe: installes.has(pack.id) }));
  } catch {
    return packsInstalles().map((pack) => ({
      ...pack,
      possede: true,
      installe: true,
      horsLigne: true,
    }));
  }
}

/**
 * Les offres groupées, s'il y en a.
 *
 * Séparé du catalogue plutôt que mêlé aux packs : une offre n'a ni questions ni
 * clips, ne se télécharge pas, et ne doit jamais se retrouver dans une liste
 * qu'on parcourt pour installer quelque chose. Hors-ligne, elle ne rend rien —
 * on ne propose pas un achat qu'on ne saurait pas encaisser.
 */
export async function offresGroupees() {
  try {
    return (await appel({ licence: licence() })).offres ?? [];
  } catch {
    return [];
  }
}

/**
 * Télécharge un pack débloqué et le range en local. Renvoie ce qui a été
 * installé, ou lève avec un statut 402 si la licence ne l'ouvre pas.
 *
 * Les clips arrivent dans la même réponse, et repartent aussitôt vers le cache
 * du navigateur : deux mégaoctets et demi de base64 n'ont rien à faire dans
 * `localStorage`, dont le quota se compte en unités de mégaoctets et qui ferait
 * perdre le pack entier en dépassant. Seules les durées restent ici — quelques
 * centaines d'octets, et c'est ce dont le minutage a besoin.
 */
export async function installer(id, voix) {
  const pack = await appel({ id, licence: licence(), voix });
  const { audio, ...contenu } = pack;

  const ranges = audio?.donnees ? await rangerLesClips(id, voix, audio) : null;

  const cache = lireCache();
  cache[pack.id] = {
    ...contenu,
    // La voix des clips installés : sans elle, changer de voix laisserait les
    // packs dans l'ancienne sans que rien ne le signale.
    // Rien si un clip n'a pas pu être rangé : la voix sera redemandée au prochain
    // lancement, au lieu d'être crue présente et de laisser l'animateur muet.
    audio: ranges ? { voix, format: audio.format, clips: audio.clips } : null,
  };
  ecrireCache(cache);
  return contenu;
}

/**
 * Un code cadeau : ouvre les packs à cette licence, sans passer par la caisse.
 *
 * C'est un POST et non un GET, contrairement au reste de ce module : un code
 * dans une adresse finirait dans l'historique du navigateur et dans les
 * journaux du serveur, ce qui en ferait un secret partagé avec tout le monde.
 */
export async function utiliserUnCode(code) {
  const res = await fetch(adresseDeLAPI(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ licence: licence(), code }),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    throw Object.assign(new Error(payload?.error ?? 'La boutique ne répond pas.'), {
      status: res.status,
    });
  }
  return payload;
}

/** Retire un pack de cet appareil. L'achat, lui, reste acquis à la licence. */
export function desinstaller(id) {
  const cache = lireCache();
  const range = cache[id];
  delete cache[id];
  ecrireCache(cache);
  if (range?.audio) oublierLesClips(id, range.audio).catch(() => {});
}

/* --- Les clips des packs -------------------------------------------------- */

// Le cache du navigateur, et non `localStorage` : il est prévu pour des corps
// de réponse, son quota se compte en centaines de mégaoctets, et il survit
// hors-ligne. C'est la seule façon de tenir la promesse « un pack payé se joue
// sans réseau » sans faire exploser le stockage de clés-valeurs.
const CACHE_CLIPS = 'quizroom.clips-packs';

/**
 * L'adresse sous laquelle un clip de pack est rangé. Interne, jamais servie.
 *
 * Sur celle du relais quand il est nommé : le cache du navigateur refuse toute
 * adresse qui n'est pas en http(s), donc `capacitor://`.
 */
export const adresseDuClip = (packId, voix, clipId, format) => new URL(
  `/clips-packs/${voix}/${packId}/${clipId}.${format}`,
  relayBase() || location.href,
).href;

async function rangerLesClips(packId, voix, audio) {
  if (!globalThis.caches) return false;       // contexte non sécurisé : tant pis
  try {
    const boite = await caches.open(CACHE_CLIPS);
    for (const [clipId, base64] of Object.entries(audio.donnees)) {
      const octets = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      await boite.put(
        adresseDuClip(packId, voix, clipId, audio.format),
        new Response(octets, { headers: { 'content-type': 'audio/mpeg' } }),
      );
    }
    return true;
  } catch {
    // Quota, mode privé, stockage refusé : le pack reste jouable, l'animateur
    // lira simplement ces questions-là avec la voix de synthèse.
    return false;
  }
}

async function oublierLesClips(packId, audio) {
  if (!globalThis.caches) return;
  const boite = await caches.open(CACHE_CLIPS);
  for (const clipId of Object.keys(audio.clips ?? {})) {
    await boite.delete(adresseDuClip(packId, audio.voix, clipId, audio.format));
  }
}

/**
 * Ce que les packs installés ajoutent à la banque de clips, pour la voix
 * donnée. Rend `{ durees, adresses }` : le premier sert au minutage, le second
 * à la lecture.
 *
 * Un pack téléchargé dans une autre voix est ignoré plutôt que joué : mélanger
 * deux voix dans une soirée est précisément ce que tout ce travail évite.
 */
export function clipsInstalles(voix) {
  const durees = {};
  const adresses = {};
  for (const pack of Object.values(lireCache())) {
    if (!pack.audio || pack.audio.voix !== voix) continue;
    for (const [clipId, secondes] of Object.entries(pack.audio.clips ?? {})) {
      durees[clipId] = secondes;
      adresses[clipId] = adresseDuClip(pack.id, voix, clipId, pack.audio.format);
    }
  }
  return { durees, adresses };
}

/**
 * Récupère tout ce qui est débloqué mais pas encore présent. Appelé au
 * démarrage : un pack acheté sur cet appareil doit être là avant la soirée, pas
 * au moment où le Wi-Fi du salon décide de faiblir.
 */
export async function synchroniser(voix) {
  let installes = 0;
  try {
    const packs = await catalogue();
    const enCache = lireCache();
    for (const pack of packs) {
      if (!pack.possede) continue;
      // Déjà installé, mais dans une autre voix que celle du jour : on le
      // reprend. Sans ça, changer de voix laisserait les questions achetées
      // dans l'ancienne — la couture au milieu de la soirée, exactement.
      const bonneVoix = !voix || enCache[pack.id]?.audio?.voix === voix;
      // Une question corrigée depuis l'achat : sans quoi l'erreur resterait pour
      // toujours chez ceux qui ont payé.
      const aJour = !pack.version || enCache[pack.id]?.version === pack.version;
      if (pack.installe && bonneVoix && aJour) continue;
      // Chaque pack pour lui-même : l'échec de l'un ne prive pas des suivants. Et
      // si ce sont les clips qui ne passent pas, on prend au moins les questions.
      try {
        await installer(pack.id, voix);
        installes += 1;
      } catch {
        if (pack.installe || !voix) continue;
        await installer(pack.id).then(() => { installes += 1; }, () => {});
      }
    }
  } catch {
    // Hors-ligne au lancement : on garde ce qu'on a.
  }
  return installes;
}
