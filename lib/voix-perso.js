// La voix des quiz personnalisés : Troy lit les anecdotes, et charrie autour.
//
// Les clips du jeu sont fabriqués d'avance et rangés dans le dépôt, qui est
// public. Pas ceux-ci : ils racontent la vie de vraies personnes. Ils se
// fabriquent donc à la demande de l'organisateur, partent droit sur son
// appareil, et ne sont gardés nulle part ici.
//
// Comme chaque clip est fait pour un quiz, il peut dire un prénom — ce que
// l'animateur ordinaire ne sait pas faire.

import { direLesNombres } from '../scripts/nombres.mjs';
import { dureeMp3 } from '../scripts/duree-mp3.mjs';

const erreur = (status, message) => Object.assign(new Error(message), { status });

// La voix et les réglages du « Clasheur » dans `scripts/generate-audio.mjs` : ces
// clips s'enchaînent avec les siens, l'oreille ne doit pas entendre la couture.
export const TROY = { voiceId: '4TfTGcPwoefWe878B0rm', modele: 'eleven_v4_turbo' };
export const REGLAGES = { stability: 0.3, similarity_boost: 0.75, style: 0.7, speed: 1.05 };

// Aucun accord sur la personne : on ne sait pas si c'est un homme ou une femme, et
// une faute de genre casserait la vanne. Rien non plus qui dise que l'histoire
// est drôle, belle ou honteuse : certaines sont plus lourdes que d'autres.
export const AVANT = [
  'Attention, dossier.',
  'Ah. Celle-là, quelqu’un va la sentir passer.',
  'Posez vos verres. Enfin non, gardez-les, vous allez en avoir besoin.',
  'Quelqu’un ici va regarder ses chaussures dans trois secondes.',
  'Merci à la balance qui m’a envoyé ça.',
  'Oh, bordel. Écoutez-moi ça.',
  'On a retrouvé une pièce à conviction.',
  'Que celui ou celle qui a fait ça ne dise rien. Ça va se voir quand même.',
  'Avec des amis pareils, pas besoin d’ennemis.',
  'J’ai relu deux fois. C’est bien ce qui est écrit.',
  'Ne niez pas, on a des témoins.',
  'Je lis, et je ne juge pas. Si, un peu.',
  'Celle-là, elle sort tout droit du placard.',
  'Regardez bien les têtes autour de vous, ça commence.',
  'On balance, on balance.',
  'Il y a prescription. Mais pas ici.',
  'Je préviens, ça ne sortira pas de cette pièce. Je mens.',
  'Allez, on lave le linge sale.',
  'Quelqu’un va appeler son avocat.',
  'Franchement, je ne suis pas assez payé pour lire ça.',
  'Il y a des jours où j’aime ce métier.',
  'Vous êtes prêts ? Parce que la personne concernée, non.',
  'Tiens, tiens, tiens.',
  'On m’avait dit : une bande normale. On m’a menti.',
  'Alors celle-là, je l’encadre.',
  'Personne ne bouge. Le coupable est dans la pièce.',
  'Je sens que quelqu’un va rougir.',
  'Bande de balances, va. Allez, je lis.',
  'Ça, c’est le genre de chose qu’on n’écrit pas sur un CV.',
  'Un peu de silence, la honte arrive.',
  'Vous l’avez cherché, je vous le lis.',
  'Et dire que vous vous reproduisez.',
];

export const APRES = [
  'C’était {nom}. Évidemment que c’était {nom}.',
  '{nom} ! Inutile de regarder le plafond.',
  'C’était {nom}. Et ça vient manger à votre table.',
  '{nom}. Voilà. Tout le monde le sait, maintenant.',
  'C’était {nom}. On ne choisit pas sa bande.',
  '{nom}, mesdames et messieurs. Ne félicitez surtout pas.',
  'C’était {nom}. Je n’ai pas d’autres questions, votre honneur.',
  '{nom} ! Tu peux partir, on ne dira rien. Si, on dira tout.',
  'C’était {nom}. Et vous faites encore semblant d’hésiter ?',
  '{nom}. Le dossier est épais, et on n’a pas fini.',
  'C’était {nom}. Gardez ça pour le discours de mariage.',
  '{nom} ! Ta tête t’avait déjà balancé.',
  'C’était {nom}. Bordel, {nom}.',
  '{nom}. Comme quoi, on croit connaître les gens.',
  'C’était {nom}. Applaudissez le courage, à défaut du reste.',
  '{nom} ! Respire. Dans dix ans, on en parlera encore.',
  'C’était {nom}. Je pose ça là, et je m’en vais.',
  '{nom}. Pas la peine de chercher qui a balancé.',
  'C’était {nom}. Ça explique beaucoup de choses.',
  '{nom} ! Tu veux ajouter quelque chose ? Non ? Tant mieux.',
  'C’était {nom}. Le reste de la table peut souffler. Pour l’instant.',
  '{nom}. J’aurais parié mon salaire. Il est petit, mais quand même.',
  'C’était {nom}. À ce niveau-là, c’est une vocation.',
  '{nom} ! Resservez un verre à cette personne.',
  'C’était {nom}. Et encore, on a gardé le pire pour plus tard.',
  '{nom}. Allez, on t’aime quand même. Enfin, on essaie.',
  'C’était {nom}. Si vous avez répondu autre chose, excusez-vous.',
  '{nom} ! Au moins, maintenant, c’est dit.',
  'C’était {nom}. Les vrais savaient.',
  '{nom}. Voilà pourquoi on ne raconte rien à cette bande.',
  'C’était {nom}. On se calme, on se calme.',
  '{nom}. Ne me remerciez pas, je fais juste mon sale boulot.',
];

/** Ce que Troy dira. Le rang de l'anecdote répartit les piques sans les répéter. */
export function texteDit(quoi, { recit, nom, rang }) {
  const tirer = (liste) => liste[rang % liste.length];
  const texte = quoi === 'question'
    ? `${tirer(AVANT)} ${recit}${/[.!?…»]\s*$/.test(recit) ? '' : '.'} Alors, c’est qui ?`
    : tirer(APRES).replaceAll('{nom}', nom);
  return direLesNombres(texte);
}

/**
 * Qui peut faire parler Troy : chaque clip se paie. La liste tient dans une
 * variable de l'hébergeur ; sans elle, ou sans clé, personne.
 */
export function aDroitALaVoix(compte) {
  const permis = String(process.env.QUIZROOM_VOIX_COMPTES ?? '')
    .split(',').map((a) => a.trim().toLowerCase()).filter(Boolean);
  return Boolean(process.env.ELEVENLABS_API_KEY && compte?.email && permis.includes(compte.email));
}

export async function faireParler(texte) {
  let res;
  for (let essai = 0; essai < 3; essai += 1) {
    if (essai) await new Promise((ok) => setTimeout(ok, 1200 * essai));
    res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${TROY.voiceId}?output_format=mp3_44100_64`, {
      method: 'POST',
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        text: texte, model_id: TROY.modele, language_code: 'fr', voice_settings: REGLAGES,
      }),
    });
    if (res.status !== 429 && res.status < 500) break;
  }
  if (!res.ok) {
    // Le statut seul : la réponse peut citer le texte, qui n'a rien à faire dans un journal.
    console.error('[voix-perso] ElevenLabs', res.status);
    const corps = await res.text().catch(() => '');
    if (res.status === 402 || /insufficient_credits|quota_exceeded/.test(corps)) {
      throw erreur(402, 'Il n’y a plus assez de crédits ElevenLabs ce mois-ci.');
    }
    if (res.status === 401 || res.status === 403) throw erreur(502, 'ElevenLabs refuse la clé du site.');
    throw erreur(502, 'La voix n’a pas pu être enregistrée. Réessaie.');
  }
  const octets = Buffer.from(await res.arrayBuffer());
  const secondes = Number(dureeMp3(octets).toFixed(2));
  if (!secondes) throw erreur(502, 'La voix reçue est illisible. Réessaie.');
  return { audio: octets.toString('base64'), secondes };
}
