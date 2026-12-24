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

/** « Quiz sur Léa », « Quiz sur Léa et Paul », et au-delà la bande entière. */
export const nomDuQuiz = (personnes) => (personnes.length > 2
  ? 'Quiz de la bande' : `Quiz sur ${personnes.map((p) => p.nom).join(' et ')}`);

/** Le quiz tel que le jeu le lit, depuis ce que rend l'API à l'organisateur. */
export function versLeJeu({ pack, personnes, expire, anecdotes }) {
  return {
    id: pack,
    nom: nomDuQuiz(personnes),
    emoji: '💌',
    expire,
    questions: anecdotes.filter((a) => a.question).map((a) => ({
      id: `${pack}-${a.id}`,
      theme: THEME_PERSO,
      pack,
      texte: a.question.texte,
      reponses: [a.question.bonne, ...a.question.fausses],
      bonne: 0,
      note: a.auteur ? `${a.texte} (raconté par ${a.auteur})` : a.texte,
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
