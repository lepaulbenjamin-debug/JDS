// Les quiz personnalisés, côté jeu.
//
// La page « quiz perso » du site range ici les questions prêtes ; le jeu, servi
// par le même domaine, les retrouve au lancement. Un rangement à part de celui
// des packs : ces questions ne s'achètent pas, ne sont à aucun catalogue, et
// parlent de quelqu'un. Elles ont donc une date de fin.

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

/** « Quiz sur Léa », « Quiz sur Léa et Paul », et au-delà la bande entière. */
export const nomDuQuiz = (personnes) => (personnes.length > 2
  ? 'Quiz de la bande' : `Quiz sur ${personnes.map((p) => p.nom).join(' et ')}`);

/** Sans accent ni majuscule, une unité par caractère, emojis compris : les positions restent bonnes. */
const nu = (texte) => [...texte].map((c) => c.normalize('NFD')[0].toLowerCase()).join('');
const LETTRE = '[\\p{L}\\p{N}]';

/**
 * L'anecdote sans le prénom à deviner. « lea » compte comme « Léa », et « Léa M. »
 * se cache aussi quand on n'a écrit que « Léa ». Les surnoms et les « il » ou
 * « elle » passent au travers : l'organisateur relit.
 */
export function sansLePrenom(texte, nom) {
  const lettres = [...texte.normalize('NFC')];
  const entier = nom.normalize('NFC').trim();
  for (const forme of [entier, entier.split(/\s+/)[0]]) {
    if ([...forme].length < 2) continue;
    const cherche = nu(forme).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const trouves = [...nu(lettres.join('')).matchAll(new RegExp(`(?<!${LETTRE})${cherche}(?!${LETTRE})`, 'gu'))];
    for (const m of trouves.reverse()) lettres.splice(m.index, m[0].length, ...'•••');
  }
  return lettres.join('');
}

/**
 * Deux façons de jouer, et le nombre de personnes décide. À plusieurs, on devine
 * de QUI parle l'anecdote : il n'y a rien à inventer. Sur une seule personne, la
 * réponse serait toujours la même ; il faut alors trois fausses histoires.
 */
export const onDevineQui = (personnes) => personnes.length > 1;

/** La question enregistrée vaut-elle pour la façon de jouer de ce quiz ? */
export const estPrete = (question, personnes) => Boolean(question)
  && Boolean(question.fausses) !== onDevineQui(personnes);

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
  // On vient de lire l'histoire : elle ne revient que si l'organisateur l'a réécrite.
  const recit = question.texte === sansLePrenom(texte, nom) ? '' : texte;
  const signature = auteur ? `Raconté par ${auteur}.` : '';
  return {
    texte: `De qui parle cette anecdote ? « ${question.texte} »`,
    reponses: [nom, ...autres],
    note: [recit, signature].filter(Boolean).join(' '),
  };
}

/** Le quiz tel que le jeu le lit, depuis ce que rend l'API à l'organisateur. */
export function versLeJeu({ pack, personnes, expire, anecdotes }) {
  return {
    id: pack,
    nom: nomDuQuiz(personnes),
    emoji: '💌',
    expire,
    questions: anecdotes.filter((a) => estPrete(a.question, personnes)).map((a) => ({
      id: `${pack}-${a.id}`,
      theme: THEME_PERSO,
      pack,
      bonne: 0,
      ...enQuestion(a, personnes),
    })),
  };
}

function lire() {
  try {
    const tout = JSON.parse(localStorage.getItem(CLE) ?? '{}');
    const vivants = Object.fromEntries(Object.entries(tout).filter(([, q]) => q.expire > Date.now()));
    // Effacés pour de bon, pas seulement ignorés.
    if (Object.keys(vivants).length < Object.keys(tout).length) ecrire(vivants);
    return vivants;
  } catch {
    return {};
  }
}

const ecrire = (quiz) => localStorage.setItem(CLE, JSON.stringify(quiz));

export const persoInstalles = () => Object.values(lire())
  .map(({ questions, ...fiche }) => ({ ...fiche, nombre: questions.length }));

export const questionsPerso = () => Object.values(lire()).flatMap((q) => q.questions);

/** Lève si le stockage est refusé : la page doit pouvoir le dire. */
export function installerLePerso(quiz) {
  ecrire({ ...lire(), [quiz.id]: quiz });
}

export function oublierLePerso(id) {
  const { [id]: retire, ...reste } = lire();
  if (retire) ecrire(reste);
}
