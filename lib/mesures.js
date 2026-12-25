// Les compteurs du tableau de bord : combien, jamais qui.
//
// Une table par mois, un champ par jour et par événement (`25:partie`), et rien
// d'autre : ni prénom, ni adresse, ni code de salon. La page de confidentialité
// promet qu'on ne piste personne, et un total ne piste personne.
//
// Un compteur ne vaut pas une partie. Celui qui échoue se tait, et le jeu continue.

import { createHash } from 'node:crypto';

const MOIS_GARDES = 13;
const cleMois = (mois) => `quizroom:mesures:${mois}`;
const CLE_ACHATS = 'quizroom:mesures:achats-appli';

/** « 2026-12-25 », à l'heure de Paris : une partie de 23 h 30 est de ce soir-là. */
export const jourDe = (date) => new Date(date).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });

const adresse = () => (process.env.UPSTASH_REDIS_REST_URL ?? '').replace(/\/+$/, '');
export const baseBranchee = () => Boolean(adresse() && process.env.UPSTASH_REDIS_REST_TOKEN);

/** Plusieurs commandes en un aller-retour, réponses dans le même ordre. */
export async function demander(commandes) {
  if (!commandes.length) return [];
  const res = await fetch(`${adresse()}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(commandes),
  });
  if (!res.ok) throw new Error(`Redis ${res.status}`);
  return (await res.json()).map(({ result, error }) => {
    if (error) throw new Error(`Redis : ${error}`);
    return result;
  });
}

// Sans base, `npm start` compte pour la durée du serveur.
const enMemoire = new Map();
const vusEnMemoire = new Set();

// La préversion partage la base du site : ses essais n'ont pas à gonfler les chiffres.
const horsCompte = () => process.env.VERCEL_ENV === 'preview';

/** Ajoute à des compteurs du jour : `{ partie: 1, joueurs: 6 }`. */
export async function noter(evenements) {
  if (horsCompte()) return;
  const jour = jourDe(Date.now());
  const cle = cleMois(jour.slice(0, 7));
  const pas = Object.entries(evenements).filter(([, n]) => n > 0)
    .map(([nom, n]) => [`${jour.slice(8)}:${nom}`, Math.round(n)]);
  try {
    if (baseBranchee()) {
      await demander(pas.map(([champ, n]) => ['HINCRBY', cle, champ, String(n)]));
      return;
    }
    const table = enMemoire.get(cle) ?? {};
    for (const [champ, n] of pas) table[champ] = (table[champ] ?? 0) + n;
    enMemoire.set(cle, table);
  } catch (e) {
    console.error('[mesures]', e.message);
  }
}

/**
 * Un achat fait dans l'application. Elle représente les mêmes à chaque
 * restauration : on garde une empreinte du reçu pour ne le compter qu'une fois.
 */
export async function noterUnAchat(recu, evenement) {
  if (horsCompte()) return;
  const empreinte = createHash('sha256').update(String(recu)).digest('hex').slice(0, 32);
  try {
    const neuf = baseBranchee()
      ? (await demander([['SADD', CLE_ACHATS, empreinte]]))[0] === 1
      : !vusEnMemoire.has(empreinte) && Boolean(vusEnMemoire.add(empreinte));
    if (neuf) await noter({ [evenement]: 1 });
  } catch (e) {
    console.error('[mesures]', e.message);
  }
}

/** Les treize derniers mois : `{ '2026-12-25': { partie: 3, joueurs: 14 } }`. */
export async function lireLesMesures(maintenant = Date.now()) {
  const [annee, mois] = jourDe(maintenant).split('-').map(Number);
  const liste = Array.from({ length: MOIS_GARDES }, (_, i) =>
    new Date(Date.UTC(annee, mois - 1 - i, 1)).toISOString().slice(0, 7));
  const tables = baseBranchee()
    ? await demander(liste.map((m) => ['HGETALL', cleMois(m)]))
    : liste.map((m) => enMemoire.get(cleMois(m)) ?? {});

  const jours = {};
  tables.forEach((table, i) => {
    // Upstash rend soit un objet, soit la liste plate de Redis.
    const champs = Array.isArray(table)
      ? table.flatMap((v, k) => (k % 2 ? [] : [[v, table[k + 1]]]))
      : Object.entries(table ?? {});
    for (const [champ, n] of champs) {
      const jour = `${liste[i]}-${champ.slice(0, 2)}`;
      (jours[jour] ??= {})[champ.slice(3)] = Number(n);
    }
  });
  return jours;
}
