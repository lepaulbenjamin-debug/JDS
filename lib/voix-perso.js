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
  'Ah, ça y est, on arrive aux choses sérieuses.',
  'Je vous lis ça, et après, je change de pays.',
  'Rapprochez-vous. Non, pas toi.',
  'Celle-là, je l’ai lue trois fois pour être sûr.',
  'Il y a une balance à cette table, et je l’adore.',
  'On ouvre l’enveloppe.',
  'Quelqu’un va regretter d’avoir accepté l’invitation.',
  'Prenez une gorgée, ça aide à encaisser.',
  'Si ça parle de vous, ne souriez pas. Raté.',
  'Dossier suivant, et il est lourd.',
  'Je lis exactement ce qu’on m’a écrit. Je décline toute responsabilité.',
  'Tout le monde respire ? Plus pour longtemps.',
  'Mesdames et messieurs, une nouvelle preuve.',
  'Merci pour la confidence. Je vais donc la hurler.',
  'C’est écrit noir sur blanc, et je n’y peux rien.',
  'Quelqu’un pensait que c’était oublié. Quelle erreur.',
  'Vos amis ont de la mémoire. Quel dommage.',
  'Bon. Asseyez-vous.',
  'Ça, il fallait oser le faire. Et oser me l’envoyer.',
  'Alerte. Quelqu’un vient d’arrêter de rire.',
  'Je ne donne pas de nom. Vous allez vous en charger.',
  'Ne vous retournez pas tout de suite, mais ça parle de quelqu’un ici.',
  'Le tribunal est ouvert.',
  'Vous connaissez cette personne. Malheureusement.',
  'Prochain épisode de : mais pourquoi ?',
  'Celle-là, on me l’a donnée avec beaucoup trop de plaisir.',
  'Écoutez bien, il y aura des conséquences.',
  'Dans cette pièce, quelqu’un vient de compter les sorties.',
  'Voilà ce qui arrive quand on a des témoins.',
  'Je n’invente rien. J’aimerais bien.',
  'Affaire classée ? Non. Affaire rouverte.',
  'On va avoir besoin de pop-corn.',
  'Petit rappel : ces gens sont vos amis.',
  'Le secret a tenu longtemps. Jusqu’à ce soir.',
  'Regard fixe, bouche fermée. On ne se trahit pas.',
  'J’ai reçu ça de source sûre. Enfin, d’une langue bien pendue.',
  'Celle-là, elle va laisser une trace.',
  'Si quelqu’un tousse, on aura compris.',
  'Vous vouliez du lourd ? Servez-vous.',
  'C’est l’heure de la délation.',
  'Tenez-vous bien. À la table, au voisin, à ce que vous voulez.',
  'On déterre, on déterre.',
  'Attention, votre estime pour quelqu’un va baisser.',
  'Encore un témoignage accablant.',
  'J’ai demandé si c’était vrai. On m’a répondu : hélas.',
  'Pause. Je bois un coup, et je vous lis ça.',
  'Quelqu’un va dire que ce n’est pas ce qu’on croit. C’est ce qu’on croit.',
  'Pièce numéro je-ne-sais-plus-combien. Il y en a trop.',
  'Personne n’est à l’abri. Surtout pas maintenant.',
  'Moi, à votre place, je préparerais une défense.',
  'On passe à table, au sens policier du terme.',
  'Le genre d’amis qui balancent, vous en avez. La preuve.',
  'Souriez, vous êtes dénoncés.',
  'Bon appétit, voici le dossier du jour.',
  'Un indice : la personne ne me dit pas merci.',
  'Ça commence bien, ça finit mal. Comme vous.',
  'Je tourne la page, et là, le drame.',
  'Oubliez la discrétion, on est au-delà.',
  'Qui a une bonne tête d’innocent, là, tout de suite ?',
  'Allez, encore une amitié en danger.',
  'Cette table a un passé. Un passé chargé.',
  'Rien ne se perd, tout se raconte.',
  'Je sens une petite goutte de sueur, quelque part.',
  'Vous allez tous accuser la même personne. Peut-être à raison.',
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
  'C’était {nom}. L’enquête est terminée, la honte commence.',
  '{nom} ! Ça se voyait de loin, même les yeux fermés.',
  'C’était {nom}. Le tribunal vous remercie.',
  '{nom}. Je répète, pour les archives : {nom}.',
  'C’était {nom}. Et dire qu’on te confie des enfants, des clés, des choses.',
  '{nom} ! Aucun commentaire ? Sage décision.',
  'C’était {nom}. On rit, mais c’est un peu inquiétant.',
  '{nom}. Le mystère n’en était pas vraiment un.',
  'C’était {nom}. Quelle équipe, franchement.',
  '{nom} ! Tes amis t’adorent. Regarde comme ils balancent bien.',
  'C’était {nom}. Je n’ajoute rien, tout est dit.',
  '{nom}. Il fallait bien que ça tombe sur quelqu’un.',
  'C’était {nom}. Ceux qui ont trouvé ont trop de dossiers.',
  '{nom} ! C’est l’heure du droit de réponse. Trop tard, c’est passé.',
  'C’était {nom}. Notez-le, ça ressortira.',
  '{nom}. La table entière a une nouvelle arme.',
  'C’était {nom}. Bon courage pour la suite de la soirée.',
  '{nom} ! On t’accueille quand même au dessert.',
  'C’était {nom}. Je m’en doutais, et je ne vous connais même pas.',
  '{nom}. Un grand moment. Pas pour {nom}, mais un grand moment.',
  'C’était {nom}. Avec une histoire pareille, c’était signé.',
  '{nom} ! Ne cherche pas la porte, elle est fermée.',
  'C’était {nom}. Merci d’exister, ça me fait du travail.',
  '{nom}. Et tout ça sans aucune formation.',
  'C’était {nom}. La légende est vraie.',
  '{nom} ! Tu pensais t’en tirer comme ça ?',
  'C’était {nom}. Que quelqu’un lui tape dans le dos. Doucement.',
  '{nom}. Pour une surprise, ce n’est pas une surprise.',
  'C’était {nom}. J’aurais préféré ne pas savoir, mais bon.',
  '{nom} ! Une ovation, ou une couverture, au choix.',
  'C’était {nom}. À raconter aux petits-enfants. Ou pas.',
  '{nom}. Voilà ce qu’on gagne à avoir des amis.',
  'C’était {nom}. La réputation vient de prendre un coup de vieux.',
  '{nom} ! Je te mets ça dans le dossier, avec le reste.',
  'C’était {nom}. Et personne n’a l’air choqué. C’est ça, le pire.',
  '{nom}. Voilà, voilà, voilà.',
  'C’était {nom}. Pour ceux qui ont hésité : vraiment ?',
  '{nom} ! Tu veux un avocat, ou un verre ?',
  'C’était {nom}. Un nom, un style, un dossier.',
  '{nom}. J’ai connu des secrets mieux gardés.',
  'C’était {nom}. Embrassez-vous, et passons à la suite.',
  '{nom} ! On ne t’en veut pas. On s’en sert, c’est différent.',
  'C’était {nom}. Vous dormez sous le même toit que ça, certains.',
  '{nom}. Le jury a délibéré très vite.',
  'C’était {nom}. Et la tête que ça fait, là, je la garde.',
  '{nom} ! Il paraît que ces choses-là s’oublient. On y veillera.',
  'C’était {nom}. Il y a des témoins, des dates, tout ce qu’il faut.',
  '{nom}. On savait, tu savais, tout le monde savait.',
  'C’était {nom}. Affaire suivante, je vous prie.',
  '{nom} ! Quel talent. Je ne sais pas pour quoi, mais quel talent.',
  'C’était {nom}. Les innocents peuvent arrêter de transpirer.',
  '{nom}. C’est noté, daté, et bientôt encadré.',
  'C’était {nom}. On applaudit la balance aussi.',
  '{nom} ! Une dernière déclaration avant la suite ?',
  'C’était {nom}. Ce prénom revient souvent dans mes fiches.',
  '{nom}. À cette table, on ne pardonne rien, et c’est très bien.',
  'C’était {nom}. Je ne juge pas. Les autres s’en chargent.',
  '{nom} ! Relève la tête, le pire est passé. Je crois.',
  'C’était {nom}. Personne d’autre n’aurait osé.',
  '{nom}. Dire que la soirée avait bien commencé pour toi.',
  'C’était {nom}. Ça méritait d’être su.',
  '{nom} ! Si tu cherches qui a fait ça, prends un miroir.',
  'C’était {nom}. Je crois qu’on tient le titre du film.',
  '{nom}. Allez, on tourne la page. En la cornant, pour la retrouver.',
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
