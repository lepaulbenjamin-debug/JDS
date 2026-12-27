// De quoi réveiller un souvenir, quand la page blanche gagne.
//
// Une piste, et une question qui va chercher le détail : c'est lui qui fait une
// bonne anecdote. Ni « il » ni « elle » : on ne sait pas de qui l'on parle. Et
// rien qui pousse vers l'intime, que la page demande justement d'éviter.
//
// Le quatrième champ dit sous quelle forme l'idée se raconte. Voir `FORMES`.

export const IDEES = [
  ['😂', 'Un fou rire', 'Qu’est-ce qui l’a déclenché, et où étiez-vous ?'],
  ['🧳', 'Un voyage', 'Une valise perdue, un mauvais train, une rencontre ?'],
  ['🍳', 'En cuisine', 'Un plat raté, une recette fétiche, un mélange étrange ?'],
  ['🙈', 'Un moment gênant', 'Celui dont tout le monde rit encore, y compris la personne concernée.'],
  ['🤝', 'Votre rencontre', 'Quelle a été ta première impression ? Était-elle juste ?'],
  ['🎤', 'Sur scène ou au karaoké', 'Quelle chanson, et devant qui ?'],
  ['💃', 'Une fête', 'Une danse, un déguisement, une fin de soirée ?'],
  ['🎒', 'L’enfance ou l’école', 'Une bêtise, une punition, une passion oubliée ?'],
  ['💬', 'Une phrase culte', 'Celle que tout le monde imite. Par exemple : « Qui a encore touché au chauffage ? »', 'dit'],
  ['🦜', 'Un tic de langage', 'Un seul mot suffit. Par exemple : « Du coup », ou « En vrai ».', 'dit'],
  ['🎺', 'Une expression bien à soi', 'Un mot inventé, un dicton déformé ? Par exemple : « Ça va barder des nouilles ! »', 'dit'],
  ['🏷️', 'Un surnom oublié', 'Celui de l’enfance ou du collège, que peu de joueurs connaissent. Par exemple : « Crevette ».', 'surnom'],
  ['🔁', 'Une manie', 'Même minuscule. Par exemple : « Cette personne vérifie trois fois que la porte est fermée. »'],
  ['🎁', 'Un cadeau', 'Le plus drôle, le plus raté, le plus touchant ?'],
  ['🚗', 'En voiture', 'Un détour, une panne, un créneau mémorable ?'],
  ['🐶', 'Avec un animal', 'Une rencontre, une frayeur, une adoption ?'],
  ['🏆', 'Un exploit', 'Même minuscule : qu’est-ce qui a surpris tout le monde ?'],
  ['🎲', 'Un jeu ou un sport', 'Une triche, une défaite, une victoire un peu trop fêtée ?'],
  ['📱', 'Un message au mauvais destinataire', 'Qui l’a reçu, et qu’y avait-il dedans ?'],
  ['🔨', 'Un bricolage', 'Quel était le plan, et quel a été le résultat ?'],
  ['👗', 'Un look', 'Une coupe, une tenue ou une mode à revoir en photo ?'],
  ['😱', 'Une grosse frayeur', 'Pour rien, bien sûr. Qu’est-ce que c’était en fait ?'],
  ['🛒', 'Un achat inutile', 'Où est-il aujourd’hui ?'],
  ['🎬', 'Un film ou une série', 'Une obsession, une larme inattendue, un endormissement ?'],
  ['💼', 'Un premier boulot', 'Le plus étonnant, ou la première gaffe ?'],
  ['🗣️', 'Un mot de travers', 'Un prénom confondu, un mot inventé, une langue mal parlée ?'],
  ['✨', 'Un talent caché', 'Quand l’as-tu découvert ?'],
  ['❤️', 'Un coup de main', 'Quel jour a-t-on pu compter sur cette personne ?'],
].map(([emoji, titre, aide, forme = 'histoire']) => ({ emoji, titre, aide, forme }));

/**
 * Un mot tout seul ne fait pas une question : « De qui parle cette anecdote ?
 * Du coup ». La page l'entoure donc d'une phrase, sans accord ni prénom, et le
 * reste du site n'y voit qu'une anecdote comme une autre.
 */
export const FORMES = {
  histoire: null,
  dit: (qui, mots) => `${qui} dit tout le temps : “${mots}”`,
  surnom: (qui, mots) => `${qui} s’est longtemps fait appeler “${mots}”`,
};

/** Ce qui partira. `qui` : le prénom s'il est seul en jeu, sinon « Cette personne ». Vide s'il n'y a rien à dire. */
export function mettreEnForme(forme, texte, qui = 'Cette personne') {
  const propre = texte.trim();
  if (!FORMES[forme]) return propre;
  // Souvent, on a déjà mis les guillemets.
  const mots = propre.replace(/^[«»“”"\s]+|[«»“”"\s]+$/g, '').replace(/\s+/g, ' ');
  return /[\p{L}\p{N}]/u.test(mots) ? FORMES[forme](qui, mots) : '';
}

/**
 * La question à proposer quand le quiz ne porte que sur une personne : le mot ou
 * le surnom fait la bonne réponse. Rien pour une histoire, à résumer à la main.
 */
export function questionToutePrete(recit, nom) {
  const [, mots] = recit.match(/ dit tout le temps : “(.+)”$/u) ?? [];
  if (mots) return { texte: `Que dit ${nom} tout le temps ?`, bonne: mots };
  const [, surnom] = recit.match(/ s’est longtemps fait appeler “(.+)”$/u) ?? [];
  return surnom ? { texte: `Quel surnom ${nom} a longtemps porté ?`, bonne: surnom } : null;
}

/** Des poignées d'idées au hasard, toutes vues une fois avant qu'une seule ne revienne. */
export function pioche(parPoignee, hasard = Math.random) {
  let reste = [];
  return () => {
    if (reste.length < parPoignee) {
      reste = [...IDEES];
      for (let i = reste.length - 1; i > 0; i -= 1) {
        const j = Math.floor(hasard() * (i + 1));
        [reste[i], reste[j]] = [reste[j], reste[i]];
      }
    }
    return reste.splice(0, parPoignee);
  };
}
