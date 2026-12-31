// Les quiz personnalisés, côté jeu.
//
// La page « quiz perso » du site range ici les questions prêtes ; le jeu, servi
// par le même domaine, les retrouve au lancement. Un rangement à part de celui
// des packs : ces questions ne sont à aucun catalogue, et parlent de quelqu'un. Elles ont donc une date de fin.

const CLE = 'quizroom.perso';
const PREFIXE = 'perso-';

/** Le thème porté par ces questions : reconnu, mais jamais proposé. */
export const THEME_PERSO = 'perso';

// Le jeu compte vingt manches au plus.
export const MANCHES_MAX = 20;

/** Cet identifiant, de quiz ou de question, vient-il d'un quiz personnalisé ? */
export const estPerso = (id) => String(id ?? '').startsWith(PREFIXE);

/** Une anecdote entière, en lettres de titre, pousserait les réponses hors de l'écran. */
export const estLongue = (question) => estPerso(question?.id) && (question.texte ?? '').length > 110;

/** Le nom choisi. Sinon « Quiz sur Léa », « Quiz sur Léa et Paul », et au-delà la bande entière. */
export const nomDuQuiz = (personnes, nom = '') => nom || (personnes.length > 2
  ? 'Quiz de la bande' : `Quiz sur ${personnes.map((p) => p.nom).join(' et ')}`);

/** Sans accent ni majuscule, une unité par caractère, emojis compris : les positions restent bonnes. */
const nu = (texte) => [...texte].map((c) => c.normalize('NFD')[0].toLowerCase()).join('');
const LETTRE = '[\\p{L}\\p{N}]';

/** Le même prénom, à un accent, une majuscule ou un espace près. */
export const memePrenom = (a, b) => nu(String(a ?? '').trim()) === nu(String(b ?? '').trim());

/**
 * Cette histoire, la personne qui tient l'appareil la connaît-elle ? Elle l'a
 * envoyée d'ici, ou elle a relu tout le quiz. Plus sûr qu'un prénom, que l'auteur
 * peut ne pas avoir donné.
 */
export function dejaLue(id) {
  if (!estPerso(id)) return false;
  try {
    const envois = JSON.parse(localStorage.getItem('quizroom.anecdotes') ?? '[]');
    return envois.some((e) => String(id).endsWith(`-${e.numero}`)) || persoInstalles().some((q) => q.lu && String(id).startsWith(`${q.id}-`));
  } catch {
    return false;
  }
}

/**
 * L'anecdote racontée sans dire de qui : « cette personne » remplace le prénom.
 *
 * « lea » compte comme « Léa », « Léa M. » se cache aussi quand on n'a écrit que
 * « Léa », et « d'Ana » devient « de cette personne ». Un « il » ou « elle » qui
 * ouvre le récit y passe aussi. Les surnoms, eux, passent au travers.
 */
export function sansLePrenom(texte, nom) {
  let recit = texte.normalize('NFC').trim();
  const entier = nom.normalize('NFC').trim();
  for (const forme of [entier, entier.split(/\s+/)[0]]) {
    if ([...forme].length < 2) continue;
    const lettres = [...recit];
    const cherche = nu(forme).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const trouves = [...nu(recit).matchAll(new RegExp(`(?<!${LETTRE})${cherche}(?!${LETTRE})`, 'gu'))];
    for (const m of trouves.reverse()) {
      const avant = lettres.slice(0, m.index).join('');
      const apres = lettres.slice(m.index + m[0].length).join('');
      const elide = /(?<=[dD]|[qQ]u)['’]$/.test(avant);
      const ouvre = /(^|[.!?…]\s+)[«"“\s]*$/.test(avant);
      lettres.splice(0, lettres.length, ...[
        elide ? `${avant.slice(0, -1)}e ` : avant, ouvre ? 'Cette personne' : 'cette personne', apres,
      ].join(''));
    }
    recit = lettres.join('');
  }
  return recit.replace(/^(il|elle)(?=\s)/i, 'Cette personne');
}

/**
 * Deux façons de jouer, et le nombre de personnes décide. À plusieurs, on devine
 * de QUI parle l'anecdote : il n'y a rien à inventer. Sur une seule personne, la
 * réponse serait toujours la même ; il faut alors trois fausses histoires.
 */
export const onDevineQui = (personnes) => personnes.length > 1;

/**
 * Cette anecdote peut-elle se jouer ? À plusieurs, toujours : l'organisateur joue
 * aussi, et n'a donc rien à relire. Sinon, il lui faut ses fausses réponses. Mise
 * de côté après la relecture de l'IA, elle ne se joue pas.
 */
export const estPrete = (anecdote, personnes) => !anecdote.tri?.hors
  && (onDevineQui(personnes) || Boolean(anecdote.question?.fausses));

/** Ce que les joueurs liront : la version corrigée s'il y en a une, sinon l'automatique. */
export const recitDe = ({ question, texte }, nom) => (question && !question.fausses
  ? question.texte : sansLePrenom(texte, nom));

function melanger(liste) {
  const copie = [...liste];
  for (let i = copie.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copie[i], copie[j]] = [copie[j], copie[i]];
  }
  return copie;
}

function enQuestion(anecdote, personnes) {
  const { question, sur, texte, auteur } = anecdote;
  if (!onDevineQui(personnes)) {
    return {
      texte: question.texte,
      reponses: [question.bonne, ...question.fausses],
      note: auteur ? `${texte} (raconté par ${auteur})` : texte,
    };
  }
  const { nom } = personnes.find((p) => p.id === sur);
  const autres = melanger(personnes.filter((p) => p.id !== sur)).slice(0, 3).map((p) => p.nom);
  return {
    texte: `De qui parle cette anecdote ? « ${recitDe(anecdote, nom)} »`,
    reponses: [nom, ...autres],
    note: auteur ? `Raconté par ${auteur}.` : '',
  };
}

// Le serveur donne à chaque anecdote la phrase de Troy de son rang. Les premiers
// enregistrements tournaient sur trente-deux ; les listes en comptent depuis un
// multiple. Deux anecdotes de `phrase` différente n'ont donc jamais la même, et
// le tirage d'une partie s'en sert.
export const PHRASES = 32;

/** Le quiz tel que le jeu le lit, depuis ce que rend l'API à l'organisateur. */
export function versLeJeu({ pack, nom, personnes, organisateur, lu, expire, anecdotes, complet = true }) {
  // Les fausses réponses ne s'écrivent pas sans avoir tout lu.
  const aToutLu = Boolean(lu) || !onDevineQui(personnes);
  return {
    id: pack,
    nom: nomDuQuiz(personnes, nom),
    emoji: '💌',
    expire,
    lu: aToutLu,
    // Ceux qui jouent sont ceux dont on parle : chacun se choisira dans la liste.
    prenoms: onDevineQui(personnes) ? personnes.map((p) => p.nom) : [],
    // Sans eux, pas de piques aux retardataires : elles viennent avec le quiz complet.
    joueurs: complet && onDevineQui(personnes) ? personnes.map((p) => ({ id: p.id, nom: p.nom })) : [],
    questions: anecdotes.map((a, rang) => ({ ...a, phrase: rang % PHRASES })).filter((a) => estPrete(a, personnes)).map((a) => ({
      id: `${pack}-${a.id}`,
      theme: THEME_PERSO,
      pack,
      bonne: 0,
      phrase: a.phrase,
      // Ceux qui connaissent la réponse d'avance : de qui l'on parle, qui
      // raconte, et l'organisateur s'il a tout lu. Voir `resoudreManche`.
      inities: [personnes.find((p) => p.id === a.sur)?.nom, a.auteur, aToutLu && organisateur].filter(Boolean),
      ...enQuestion(a, personnes),
    })),
  };
}

function lire() {
  try {
    const tout = JSON.parse(localStorage.getItem(CLE) ?? '{}');
    const vivants = Object.fromEntries(Object.entries(tout).filter(([, q]) => q.expire > Date.now()));
    // Effacés pour de bon, pas seulement ignorés.
    if (Object.keys(vivants).length < Object.keys(tout).length) {
      ecrire(vivants);
      for (const id of Object.keys(tout)) if (!vivants[id]) oublierLaVoix(id).catch(() => { /* idem */ });
    }
    return vivants;
  } catch {
    return {};
  }
}

const ecrire = (quiz) => localStorage.setItem(CLE, JSON.stringify(quiz));

export const persoInstalles = () => Object.values(lire())
  .map(({ questions, ...fiche }) => ({ ...fiche, nombre: questions.length }));

/** Les prénoms parmi lesquels se choisir, pour une partie faite de ces questions. */
export const prenomsDe = (questions) => [...new Set(persoInstalles()
  .filter((quiz) => questions.some((q) => String(q.id).startsWith(`${quiz.id}-`)))
  .flatMap((quiz) => quiz.prenoms ?? []))];

/**
 * Ce que Troy balance à qui traîne en bas du classement, par son prénom : un quiz
 * perso est le seul où l'on sait d'avance qui jouera. Court, car la phrase doit
 * tenir avant la question, et sans accord : on ne sait pas si c'est un homme ou
 * une femme.
 */
export const RETARD = [
  '{nom}, on t’attend. Enfin, on t’attendait.',
  '{nom}, le bas du classement te va à ravir.',
  'Une pensée pour {nom}, qui touche le fond et qui creuse encore.',
  '{nom}, tu peux répondre au hasard. Ce sera mieux.',
  'Quelqu’un peut réveiller {nom} ? On est en train de jouer.',
  '{nom}, tu connais vraiment ces gens, ou tu es là pour l’apéro ?',
  '{nom}, la remontée, c’est pour ce soir ou pour l’an prochain ?',
  'On a retrouvé le score de {nom}. Il était sous la table.',
  '{nom}, ton téléphone est à l’endroit ? Je vérifie.',
  'Courage, {nom}. Il en faut bien un en bas.',
];

const piquesDe = ({ id, joueurs = [] }) => joueurs.map((p) => ({
  nom: p.nom,
  piques: RETARD.map((texte, n) => ({
    id: `retard/${id}-${p.id}-${n}`, quoi: 'retard', numero: p.id, rang: n, texte: texte.replaceAll('{nom}', p.nom),
  })),
}));

/** Les piques prêtes pour cette partie : `[{ nom, piques: [{ id, texte }] }]`. */
export const piquesDeRetard = (questions) => {
  const faits = lireLaVoix();
  return persoInstalles()
    .filter((quiz) => questions.some((q) => String(q.id).startsWith(`${quiz.id}-`)))
    .flatMap(piquesDe)
    .map(({ nom, piques }) => {
      // Celles que Troy sait déjà dire, s'il en sait : les autres resteraient muettes.
      const dites = piques.filter((p) => faits[p.id]?.dit === p.texte);
      return { nom, piques: dites.length ? dites : piques };
    });
};

export const questionsPerso = () => Object.values(lire()).flatMap((q) => q.questions);

/** Lève si le stockage est refusé : la page doit pouvoir le dire. */
export function installerLePerso(quiz) {
  ecrire({ ...lire(), [quiz.id]: quiz });
}

export function oublierLePerso(id) {
  const { [id]: retire, ...reste } = lire();
  if (retire) ecrire(reste);
  oublierLaVoix(id).catch(() => { /* le navigateur s'en chargera */ });
}

/* --- La voix ---------------------------------------------------------------- */

// Les clips d'un quiz perso ne vivent que sur l'appareil qui les a demandés :
// l'index ici, le son dans le cache du navigateur, comme pour les packs.
const CLE_VOIX = 'quizroom.perso.voix';
const CACHE_VOIX = 'quizroom.voix-perso';

function lireLaVoix() {
  try { return JSON.parse(localStorage.getItem(CLE_VOIX) ?? '{}'); } catch { return {}; }
}
const adresseDeLaVoix = (clip) => `${globalThis.location?.origin ?? ''}/_perso/${clip}.mp3`;

/** Ce que les quiz installés ajoutent à la banque de clips : `{ durees, adresses }`. */
export function clipsPerso() {
  const vivants = new Set([
    ...questionsPerso().map((q) => String(q.id)),
    ...persoInstalles().flatMap(piquesDe).flatMap((p) => p.piques).map((p) => p.id.split('/')[1]),
  ]);
  const clips = Object.entries(lireLaVoix()).filter(([clip]) => vivants.has(clip.split('/')[1]));
  return {
    durees: Object.fromEntries(clips.map(([clip, { secondes }]) => [clip, secondes])),
    adresses: Object.fromEntries(clips.map(([clip]) => [clip, adresseDeLaVoix(clip)])),
  };
}

/** Tout ce que Troy peut dire de ce quiz : les anecdotes d'abord, les piques ensuite. */
export const clipsDuQuiz = (jeu) => [
  ...jeu.questions.flatMap((q) => ['question', 'reponse'].map((quoi) => ({
    clip: `${quoi}/${q.id}`, quoi, numero: String(q.id).split('-').at(-1), dit: `${q.reponses[0]}|${q.texte}`,
  }))),
  ...piquesDe(jeu).flatMap((p) => p.piques)
    .map(({ id, quoi, numero, rang, texte }) => ({ clip: id, quoi, numero, rang, dit: texte })),
];

/** Les clips à enregistrer : ceux qui manquent, ou dont le texte a changé. */
export function clipsAFaire(jeu) {
  const faits = lireLaVoix();
  return clipsDuQuiz(jeu).filter(({ clip, dit }) => faits[clip]?.dit !== dit);
}

export async function rangerUnClip({ clip, dit }, { audio, secondes }) {
  const boite = await caches.open(CACHE_VOIX);
  const octets = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
  await boite.put(adresseDeLaVoix(clip), new Response(octets, { headers: { 'content-type': 'audio/mpeg' } }));
  localStorage.setItem(CLE_VOIX, JSON.stringify({ ...lireLaVoix(), [clip]: { secondes, dit } }));
}

async function oublierLaVoix(id) {
  const tout = Object.entries(lireLaVoix());
  const partis = tout.filter(([clip]) => clip.split('/')[1].startsWith(`${id}-`));
  if (!partis.length) return;
  localStorage.setItem(CLE_VOIX, JSON.stringify(Object.fromEntries(tout.filter((e) => !partis.includes(e)))));
  const boite = await caches.open(CACHE_VOIX);
  await Promise.all(partis.map(([clip]) => boite.delete(adresseDeLaVoix(clip))));
}
