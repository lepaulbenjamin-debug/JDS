// Le moteur de la partie — « la régie ».
//
// Il tourne sur l'appareil qui a créé le salon, et lui seul. Les autres
// pupitres n'ont aucune logique de jeu : ils affichent l'état publié et
// renvoient des réponses. C'est ce qui permet au relais de rester bête.
//
// Le moteur ne sait pas ce qu'est un QCM, une estimation ou une rafale : il
// orchestre le temps, les scores et les jokers, et délègue à `manches/` tout ce
// qui dépend de la forme d'une manche. Ajouter un type de jeu ne demande donc
// pas d'y toucher.
//
// Aucun accès au réseau ni au DOM ici : on entre du temps et des réponses, on
// sort un état. `app.js` s'occupe de faire tourner la boucle.

import {
  repliqueDe, tirerParmi, dureeDeLaReplique, annonceDeManche, paroleDe, cleDuType, cleDuTheme, SITUATIONS,
} from './emcee.js';
import { typeDeManche } from './manches/index.js';
import { filRougeTrouve } from './questions.js';
import { precocher } from './manches/dj.js';
import { JOKERS, jokersPossibles } from './jokers.js';
import { estPerso, memePrenom } from './perso.js';

// Les jokers vivent dans `jokers.js`, sans dépendances : l'écran commun a
// besoin de leurs emojis sans vouloir de l'animateur. On les réexporte ici,
// où tout le monde a l'habitude d'aller les chercher.
export { JOKERS, jokersPossibles } from './jokers.js';

// Le 50/50 se calcule sur le pupitre, pas ici : la banque de questions est
// embarquée dans la PWA, donc chaque appareil connaît déjà la bonne réponse et
// n'a besoin de rien demander à la régie. Retirer la solution de l'état publié
// reste utile — ça évite de l'avoir sous les yeux dans l'onglet réseau — mais
// ce n'est pas une protection : entre amis sur un canapé, la banque en local
// vaut mieux qu'un jeu qui s'arrête quand le Wi-Fi tombe.

// La fenêtre d'avant-question. C'est le temps de poser son verre, mais surtout
// le seul moment où l'on peut sortir un joker : on parie sans avoir vu
// l'énoncé. Un joker choisi la question sous les yeux n'est plus un pari, c'est
// une évidence — « je connais celle-là, je double ».
//
// Sept secondes : à dix, la table attendait entre deux questions. Six, essayées
// au début, laissaient à peine le temps de choisir son joker.
export const DUREE_JOKERS_MS = 7000;
// Une annonce qui a quelque chose à dire, une pique ou un thème, peut dépasser :
// la question attend alors que l'animateur ait fini, sans aller au-delà.
export const DUREE_JOKERS_MAX_MS = 10000;
// Le sursis avant de clore une manche où tout le monde a répondu. C'est le
// temps laissé au dernier pour se raviser — et à celui qui a répondu trop vite
// pour rattraper son tap. Court : passé quelques secondes, la table attend.
export const DUREE_SURSIS_MS = 4000;
// Le blanc gardé entre la fin de l'annonce et le début de l'énoncé. Court :
// les blancs entre les clips de l'annonce sont désormais comptés à leur vraie
// durée, il ne s'agit plus de rattraper une estimation optimiste.
export const MARGE_AVANT_ENONCE_MS = 500;
// L'attente du DJ : son top, puis son verdict. Pas de limite réelle — on ne
// coupe pas un DJ qui cherche son morceau — mais une date, pour que tout ce qui
// compare des heures continue de fonctionner.
const ATTENTE_DJ_MS = 6 * 60 * 60 * 1000;
// Le temps de lire l'énoncé à voix haute, entre le top et l'ouverture des
// réponses. Les réponses apparaissaient en même temps que la question : on
// lisait la première case avant d'avoir entendu la fin de la phrase, et la
// voix de l'animateur ne servait plus à rien. Elle sert maintenant à quelque
// chose — on écoute, puis on répond, et le chrono ne part qu'à ce moment.
const PLANCHER_LECTURE_MS = 1500;
const RESPIRATION_LECTURE_S = 0.7;
// Le débit de l'animateur, en caractères par seconde. Sert quand aucun clip
// n'est disponible : la synthèse du navigateur parle elle aussi, et sa durée
// n'est connue de personne à l'avance.
const CARACTERES_PAR_SECONDE = 14;
// Le plancher de l'ouverture, pas sa durée : c'est la longueur du clip qui
// commande, et 5,5 s coupaient les 5,36 s de l'animateur classique — la lecture
// ne démarre qu'au battement suivant, et il faut bien la laisser finir.
const DUREE_INTRO_MS = 5500;
// Ce qui reste après la dernière syllabe de l'ouverture : le temps de couvrir
// le délai d'amorçage et de ne pas enchaîner sur la manche 1 au mot près.
const RESPIRATION_INTRO_S = 2;

/**
 * Le budget de l'ouverture, pour un clip d'une durée donnée.
 *
 * Exporté pour être mesuré et non recopié : la fenêtre réelle dépend du
 * manifeste audio, que le moteur ne sait lire que dans un navigateur. Un test
 * qui redirait la formule de son côté resterait vert le jour où elle change
 * ici — c'est-à-dire précisément le jour où il devrait crier.
 */
export const budgetDIntro = (clipS = 0) => Math.max(
  DUREE_INTRO_MS,
  Math.round((clipS + RESPIRATION_INTRO_S) * 1000),
);
// La révélation dure le temps de lire l'explication à voix haute : c'est elle
// qui transforme « tu as faux » en « ah bon, tiens », et c'est ce qui fait
// qu'on enchaîne une deuxième partie.
const DUREE_REVELATION_MS = 9500;
const DUREE_REVELATION_FINALE_MS = 11000;
// Moins que ça derrière la tête, c'est un accident, pas un retard.
const RETARD_MIN = 600;
// Un garde-fou contre un pack tiers aux explications interminables, pas une
// coupure de confort : il doit rester au-dessus de la plus longue révélation de
// la banque (≈ 41 s : commentaire + joker + réponse + explication, depuis que
// les commentaires ont gagné des variantes plus longues). Le fixer en dessous,
// c'est couper l'animateur en pleine phrase — précisément ce qu'on cherche à
// éviter. Un test le vérifie sur les vraies durées des clips.
export const PLAFOND_REVELATION_MS = 45000;
/**
 * Le temps laissé, une fois le chrono à zéro, aux réponses déjà parties. Le tap de
 * la dernière seconde met jusque-là à traverser le relais : fermée à zéro pile, la
 * manche comptait absent quelqu'un dont l'écran montrait bien le choix. Personne
 * n'y gagne de temps, son téléphone ne prend plus rien après zéro.
 */
export const DUREE_GRACE_MS = 1500;
const ABSENCES_AVANT_SOMMEIL = 2;      // au-delà, on n'attend plus ce pupitre

// La prime du fil rouge fond au fil de la partie : trouver à la deuxième manche
// relève du flair, trouver à la dixième relève de la patience.
const PRIME_FIL_DEPART = 2000;
const PRIME_FIL_DECROISSANCE = 150;
const PRIME_FIL_PLANCHER = 500;
const MANCHES_BLOQUEES_APRES_ERREUR = 2;

/**
 * Le coefficient de rapidité : 1 à l'instant zéro, 0,2 à la dernière seconde.
 *
 * `poids` dit combien la vitesse compte pour ce type de manche. À 1 on retrouve
 * le barème du QCM ; à 0 la rapidité ne joue plus aucun rôle, ce qu'il faut
 * pour une estimation où l'on veut que les gens réfléchissent.
 */
export function facteurDeRapidite(elapsedMs, dureeMs, poids = 1) {
  const ratio = Math.min(1, Math.max(0, elapsedMs / dureeMs));
  return 1 - poids * 0.8 * ratio;
}

/** Le barème d'un QCM, conservé tel quel : 100 % au top, 20 % à la fin. */
export function pointsDeRapidite(elapsedMs, dureeMs, base) {
  return Math.round(base * facteurDeRapidite(elapsedMs, dureeMs, 1));
}

/**
 * Résout une manche : qui a bon, qui marque quoi, et ce que les jokers changent.
 *
 * Fonction pure, exportée à part parce que c'est la règle du jeu — l'endroit
 * qu'on relit quand quelqu'un conteste un score en fin de soirée.
 */
export function resoudreManche({ manche, reponses, scores, joueurs, dureeMs, finale, persona }) {
  const base = finale ? 2000 : 1000;
  const type = typeDeManche(manche.type);
  const nomDe = (id) => joueurs.find((j) => j.id === id)?.name ?? '—';

  // Le leader *avant* la manche : c'est la cible par défaut du vol et du
  // sabotage, celle qu'on vise sans rien désigner. Choisir quelqu'un d'autre
  // reste possible — mais personne ne doit y être obligé en dix secondes, et
  // viser le premier est ce que fait la moitié de la table.
  const classement = joueurs
    .map((j) => ({ id: j.id, score: scores[j.id] ?? 0 }))
    .sort((a, b) => b.score - a.score);
  const leader = classement[0]?.score > 0 ? classement[0].id : null;

  // Le type note tout le monde d'un coup : certaines manches se jugent les unes
  // par rapport aux autres — au plus proche, par exemple.
  const notes = type.noter(manche, reponses);

  const detail = {};
  const gains = {};
  const bruts = [];                          // ce qu'ont marqué ceux qui devinaient
  // Seul, il n'y a pas d'autres dont prendre la moyenne : on compte normalement.
  const saitDeja = (joueur) => joueurs.length > 1 && estPerso(manche.id) && (reponses[joueur.id].connue
    || (manche.inities ?? []).some((nom) => memePrenom(nom, joueur.name)));

  for (const joueur of joueurs) {
    const reponse = reponses[joueur.id];
    if (!reponse) {
      detail[joueur.id] = { absent: true, points: 0 };
      continue;
    }

    if (saitDeja(joueur)) {
      // Ni juste ni faux : il ne devinait pas. Son joker lui revient.
      detail[joueur.id] = {
        connue: true, valeur: reponse.valeur, correct: false, fraction: 0,
        elapsedMs: reponse.elapsedMs, joker: null, jokerRendu: Boolean(reponse.joker), points: 0,
      };
      continue;
    }

    const note = notes[joueur.id] ?? { correct: false, fraction: 0 };
    // Le sang-froid neutralise le barème dégressif : on marque comme si la
    // réponse était partie à l'instant zéro.
    const vitesse = reponse.joker === 'sangfroid'
      ? 1
      : facteurDeRapidite(reponse.elapsedMs, dureeMs, type.poidsVitesse);
    const brut = Math.round(base * note.fraction * vitesse);
    let points = brut;
    bruts.push(brut);

    if (reponse.joker === 'cinquante') points = Math.round(points / 2);
    if (reponse.joker === 'double') {
      // Quitte ou double : le double si l'on a tout bon, sinon la moitié de la
      // mise — mais seulement sur la part manquée.
      //
      // La pénalité était forfaitaire, et cela n'allait que sur les manches où
      // l'on a bon ou faux. Sur une rafale, une seule erreur sur cinq effaçait
      // les quatre bonnes réponses ET coûtait cinq cents points : le joker
      // devenait injouable là où il aurait dû être le plus tentant. Une
      // estimation ratée d'un cheveu se payait au même prix qu'un nombre pris
      // au hasard.
      //
      // Sur un QCM, un mix ou un TTMC, la fraction vaut zéro ou un : la règle
      // ne change rien — tout faux coûte toujours la moitié de la mise.
      const manque = 1 - (note.fraction ?? 0);
      points = note.correct
        ? brut * 2
        : brut - Math.round(base * vitesse * manque / 2);
    }

    gains[joueur.id] = points;
    detail[joueur.id] = {
      valeur: reponse.valeur,
      correct: note.correct,
      fraction: note.fraction,
      justes: note.justes,
      ecart: note.ecart,
      // Propres au mix : ce que la proposition a été reconnue être, et si
      // quelqu'un avait déjà pris ce titre — « juste mais trop tard » ne se
      // dit pas avec `correct: false` tout seul.
      titre: note.titre,
      dejaCite: note.dejaCite,
      // Propres au DJ : ce qu'il a validé, champ par champ.
      titreJuste: note.titreJuste,
      artisteJuste: note.artisteJuste,
      niveau: note.niveau,
      elapsedMs: reponse.elapsedMs,
      joker: reponse.joker ?? null,
      points,
    };
  }

  // Celui qui connaissait l'histoire touche la moyenne des autres. Zéro punirait
  // ceux qui en ont raconté beaucoup, le barème normal les ferait gagner : la
  // moyenne ne le rapproche ni ne l'éloigne de la table. Jokers des autres non
  // compris, ce sont leurs paris à eux.
  const moyenne = bruts.length ? Math.round(bruts.reduce((a, b) => a + b, 0) / bruts.length) : 0;
  for (const [id, r] of Object.entries(detail)) if (r.connue) gains[id] = moyenne;

  const evenements = [];

  /** La victime d'un joker : celle qu'on a désignée, ou le premier au classement. */
  const viseePar = (id) => {
    const voulue = reponses[id]?.cible;
    if (voulue && voulue !== id && joueurs.some((j) => j.id === voulue)) return voulue;
    return leader && leader !== id ? leader : null;
  };

  /**
   * Les jokers à cible qui aboutissent : le plus rapide par victime.
   *
   * Deux joueurs qui volent la MÊME personne ne se partagent pas le butin — le
   * second ne trouverait plus rien à prendre et aurait grillé son joker pour
   * rien ; celui-là le récupère. Mais deux joueurs qui visent deux victimes
   * différentes réussissent tous les deux : depuis qu'on choisit sa cible, les
   * en empêcher reviendrait à punir celui qui n'a pas visé le même que le
   * voisin.
   */
  const parVictime = (nom) => {
    const candidats = Object.entries(detail)
      .filter(([, r]) => r.joker === nom && r.correct)
      .sort((a, b) => a[1].elapsedMs - b[1].elapsedMs);

    const retenus = new Map();               // victime → [id, note] le plus rapide
    for (const [id, r] of candidats) {
      const victime = viseePar(id);
      if (!victime) { r.jokerRendu = true; continue; }
      if (retenus.has(victime)) { r.jokerRendu = true; continue; }
      retenus.set(victime, [id, r]);
    }
    return retenus;
  };

  // Le vol passe avant le sabotage : le voleur prend sa part de ce que le leader
  // a gagné, puis le saboteur efface ce qu'il en reste. Les deux jokers se
  // cumulent donc sur une même manche, et c'est voulu.
  for (const [victime, [id, r]] of parVictime('vol')) {
    const pris = Math.round(Math.max(0, gains[victime] ?? 0) / 2);
    gains[victime] = (gains[victime] ?? 0) - pris;
    gains[id] += pris;
    r.vol = pris;
    r.cible = victime;
    evenements.push({
      type: 'vol',
      cle: 'vol',
      // Les prénoms en clair, et pas seulement fondus dans la phrase : c'est ce
      // qui permet de les réafficher tels quels même quand la voix enregistrée,
      // elle, ne peut nommer personne.
      auteur: nomDe(id),
      victime: nomDe(victime),
      points: pris,
      texte: repliqueDe(persona, 'vol', { nom: nomDe(id), cible: nomDe(victime), points: pris }),
    });
  }

  for (const [victime, [id, r]] of parVictime('sabotage')) {
    gains[victime] = Math.min(0, gains[victime] ?? 0);
    r.sabotage = victime;
    r.cible = victime;
    evenements.push({
      type: 'sabotage',
      cle: 'sabotage',
      auteur: nomDe(id),
      victime: nomDe(victime),
      texte: repliqueDe(persona, 'sabotage', { nom: nomDe(id), cible: nomDe(victime) }),
    });
  }

  // Un vol ou un sabotage tenté sur une mauvaise réponse est bel et bien perdu :
  // c'est le risque du pari, pris avant même d'avoir vu la question.

  for (const [id, r] of Object.entries(detail)) {
    if (r.joker !== 'double') continue;
    // Le pari n'est « raté » que s'il a coûté quelque chose. Depuis que la
    // pénalité ne porte que sur la part manquée, une rafale à quatre sur cinq
    // rapporte encore sept cents points : annoncer un naufrage là-dessus ferait
    // mentir l'animateur. Entre les deux, il se tait.
    const cle = r.correct ? 'doubleReussi' : r.points < 0 ? 'doubleRate' : null;
    if (!cle) continue;
    evenements.push({ type: 'double', cle, texte: repliqueDe(persona, cle, { nom: nomDe(id) }) });
  }

  // Report des gains. Un total ne descend jamais sous zéro : un joueur enfoncé
  // à moins mille décroche, et un jeu de soirée doit garder tout le monde en vie
  // jusqu'à la dernière manche.
  const nouveauxScores = { ...scores };
  for (const joueur of joueurs) {
    const gain = gains[joueur.id] ?? 0;
    detail[joueur.id].points = gain;
    nouveauxScores[joueur.id] = Math.max(0, (scores[joueur.id] ?? 0) + gain);
  }

  // Les jokers à cible qui n'ont pas abouti gardent quand même leur victime
  // visée. Un joker dépensé pour rien — mauvaise réponse, ou quelqu'un de plus
  // rapide sur la même personne — disparaissait sans laisser de trace, alors
  // que « il me visait, moi » est exactement ce que la table veut savoir.
  for (const [id, r] of Object.entries(detail)) {
    if (!['vol', 'sabotage'].includes(r.joker) || r.cible) continue;
    const visee = viseePar(id);
    if (visee) r.cibleVisee = visee;
  }

  return { detail, scores: nouveauxScores, evenements, leaderAvant: leader };
}

/**
 * Le commentaire de la révélation.
 *
 * Rend aussi sa clé : c'est elle qui désigne le clip audio à jouer côté régie,
 * le texte affiché contenant des prénoms qu'aucun fichier pré-généré ne peut
 * prononcer. Le type de manche a son mot à dire — « personne n'a trouvé » ne
 * veut rien dire sur une estimation, où quelqu'un est forcément le plus proche.
 */
function commentaire({ detail, joueurs, manche, persona }) {
  const type = typeDeManche(manche.type);
  const nomDe = (id) => joueurs.find((j) => j.id === id)?.name ?? '—';
  const notes = Object.entries(detail).filter(([, r]) => !r.absent && !r.connue);
  const bonnes = notes.filter(([, r]) => r.correct);
  const reponse = type.solutionTexte(manche);

  const cle = type.cleCommentaire
    ? type.cleCommentaire(notes.map(([, r]) => r))
    : bonnes.length === 0 ? 'personne'
      : bonnes.length === 1 ? 'unSeul'
        : (bonnes.length === notes.length && notes.length > 1) ? 'tous'
          : 'plusieurs';

  // Qui la réplique doit nommer. Par défaut le premier de la liste, mais un
  // type peut avoir son propre héros : sur un « tu vises combien ? », la
  // phrase parle de celui qui a osé le plus haut, pas du premier venu.
  const heros = type.heros?.(Object.entries(detail)) ?? bonnes[0]?.[0] ?? null;

  return {
    cle,
    texte: repliqueDe(persona, cle, {
      reponse,
      nb: bonnes.length,
      nom: heros ? nomDe(heros) : '',
    }),
  };
}

/**
 * Crée une régie. `manches` est déjà tiré et préparé, `dureeMs` est le temps de
 * référence laissé pour répondre — chaque type l'ajuste à sa façon.
 */
export function creerRegie({
  questions, dureeMs = 15000, persona = 'classique', themes = [], dureeRevelation,
  dureeLecture, jokers = JOKERS.map((j) => j.id), fil = null, dj = null, prenoms = [],
  retardataires = [], graceMs = 0,
}) {
  const total = questions.length;

  // Le DJ, s'il y en a un : il passe la musique et rend le verdict, il ne joue
  // pas. Il est donc retiré de la table partout où le moteur la regarde — sinon
  // il figurerait au classement avec zéro point, et la manche l'attendrait
  // comme un joueur qui ne répond pas.
  const enJeu = (joueurs) => (dj ? (joueurs ?? []).filter((j) => j.id !== dj) : joueurs);

  // Les jokers retenus pour cette partie, dans l'ordre canonique. Une liste
  // vide est un mode à part entière — pas de filet, c'est le plus rapide qui
  // gagne — et non une erreur de réglage.
  const autorises = JOKERS.map((j) => j.id).filter((id) => jokers.includes(id));

  /** Le chrono d'une manche : un classement demande plus de temps qu'un tap. */
  const tempsDeReponse = (manche) => Math.round(dureeMs * typeDeManche(manche.type).facteurDuree);

  /**
   * Le temps de lire l'énoncé avant d'ouvrir les réponses.
   *
   * Deux sources, dans cet ordre : la durée du clip, que l'appli seule connaît
   * — les clips sont indexés sur des identifiants de banque, que le moteur
   * ignore — puis, à défaut, une estimation par la longueur du texte. Le repli
   * compte autant que le clip : sans banque, c'est la synthèse du navigateur qui
   * parle, et elle prend le même temps.
   *
   * Un TTMC fait exception, et c'est le seul : dix énoncés différents tournent
   * en même temps, l'animateur n'en lit aucun. Rien à attendre, donc.
   */
  const tempsDeLecture = (manche) => {
    if (manche.type === 'ttmc' || typeDeManche(manche.type).lu === false) return 0;
    const clip = dureeLecture?.(manche) ?? 0;
    const secondes = clip || (manche.texte ?? '').length / CARACTERES_PAR_SECONDE;
    return Math.max(PLANCHER_LECTURE_MS, Math.round((secondes + RESPIRATION_LECTURE_S) * 1000));
  };

  /**
   * Combien de temps laisser à l'ouverture.
   *
   * La longueur se lit dans emcee et non par un rappel de l'appli, contrairement
   * à la révélation : c'est une réplique de l'animateur, dont le moteur connaît
   * déjà la clé. Ce sont les clips de QUESTION qui lui échappent, parce qu'ils
   * sont indexés sur des identifiants de banque.
   */
  const tempsDIntro = () => budgetDIntro(dureeDeLaReplique(persona, 'ouverture'));

  // Les thèmes déjà annoncés ce soir. Une seule fois chacun : « une question
  // de sport » dite à la troisième manche informe, redite à la neuvième elle
  // radote.
  const themesAnnonces = new Set();
  // Et les situations, avec la manche où elles ont été dites : « la tête du
  // classement a pris le large » répété trois manches de suite ne raconte plus
  // rien, ça constate.
  const situationsDites = new Map();
  const situationPossible = (cle, numero) => {
    const dite = situationsDites.get(cle);
    if (dite == null) return true;
    // Le haut du classement bouge, on peut y revenir — mais pas tout de suite.
    return (cle === 'coudeACoude' || cle === 'echappee') && numero - dite >= 4;
  };

  /**
   * L'annonce, tirée une fois pour toute la table.
   *
   * Trois choses en sortent, et elles vont ensemble :
   *
   *   annonceClips  les clips à jouer, dans l'ordre
   *   annonceDite   ce que ces clips disent, mot pour mot
   *   annonce       la version écrite, qui peut nommer des joueurs et compter
   *                 des points — ce qu'aucun enregistrement ne saura faire
   *
   * Le tirage est ici, et pas sur chaque appareil, pour la même raison que le
   * reste du moteur : la régie décide, les pupitres appliquent. Tiré en local,
   * il donnait une phrase différente par téléphone, et une autre encore à
   * l'écran.
   *
   * `cleTexte` existe pour l'ouverture : il n'y a qu'un enregistrement, mais
   * deux versions écrites selon qu'on joue seul ou à plusieurs.
   */
  function poserLAnnonce(cle, {
    numero = 0, variables = {}, cleTexte = cle, complementaire = false, contextes = [],
    budgetMs = Infinity, budgetFormuleMs = budgetMs,
  } = {}) {
    const dite = annonceDeManche(persona, cle, numero, contextes, budgetMs, budgetFormuleMs);
    if (dite.contexte?.startsWith('theme')) themesAnnonces.add(dite.contexte);
    if (dite.contexte?.startsWith('retard/')) piquesDites.push({ id: dite.contexte, numero });
    if (SITUATIONS.includes(dite.contexte)) situationsDites.set(dite.contexte, numero);
    etat.annonceCle = cle;
    etat.annonceClips = dite.clips;
    // Laissé vide quand l'écrit COMPLÈTE l'enregistrement au lieu de le
    // répéter : au podium, le clip renvoie explicitement à l'écran — « le
    // classement final est à l'écran » — et c'est l'écran qui nomme le gagnant
    // et son score. Là, deux textes différents ne se contredisent pas, ils se
    // répondent. Partout ailleurs, l'écrit doit être le mot pour mot de ce
    // qu'on entend.
    etat.annonceDite = complementaire ? '' : dite.texte;
    // L'écrit reprend le contexte retenu : c'est lui que la synthèse lit
    // quand il n'y a pas d'enregistrements, et sans lui elle redirait une
    // annonce sans relief à chaque manche.
    etat.annonce = [repliqueDe(persona, cleTexte, variables), dite.texteDuContexte]
      .filter(Boolean).join(' ');
    return dite.dureeMs;
  }

  /**
   * Une pique pour qui traîne en bas du classement, ou `null`.
   *
   * Une manche sur trois au plus, à qui a vraiment du retard, et jamais deux fois
   * la même personne d'affilée quand une autre traîne aussi : on charrie la table,
   * on n'en écrase pas un seul toute la soirée.
   */
  const piquesDites = [];
  function piqueDeRetard(numero, joueurs) {
    if (!retardataires.length || !['clasheur', 'chambreur'].includes(persona)) return null;
    if (numero < 3 || numero - (piquesDites.at(-1)?.numero ?? -9) < 3) return null;
    const rangs = classement(joueurs ?? []);
    const derniers = rangs.slice(rangs.length >= 5 ? -2 : -1).reverse()
      .filter((j) => rangs[0].score - j.score >= RETARD_MIN);
    const choix = derniers
      .map((j) => (retardataires.find((r) => memePrenom(r.nom, j.name))?.piques ?? []))
      .map((piques) => ({
        piques,
        reste: piques.filter((p) => !piquesDites.some((d) => d.id === p.id)),
        visee: piques.some((p) => p.id === piquesDites.at(-1)?.id),
      }))
      .filter((c) => c.reste.length);
    const choisi = choix.find((c) => !c.visee) ?? choix[0];
    // Sans redite d'une partie à l'autre non plus : la mémoire est celle de la personne.
    return choisi
      ? tirerParmi(choisi.piques[0].id.replace(/-\d+$/, ''), choisi.piques, (p) => choisi.reste.includes(p)) : null;
  }

  /**
   * Ce qui distingue cette manche-ci, par ordre de priorité. L'animateur
   * gardera le premier qu'il sait dire, et rien s'il n'en sait dire aucun.
   *
   * Le changement de type d'abord : passer d'un QCM à une estimation change la
   * façon de jouer, et c'est le seul de ces contextes qui soit une consigne.
   * Puis la situation de la partie, qui ne se présente qu'une ou deux fois par
   * soirée. Le thème enfin — sauf au TTMC, où il passe devant : c'est sur lui
   * qu'on parie, avant même d'avoir vu une question.
   */
  function contextesDeLaManche(numero, joueurs) {
    const question = questions[numero - 1];
    const type = question.type ?? 'qcm';
    const precedent = numero > 1 ? (questions[numero - 2].type ?? 'qcm') : 'qcm';
    const contextes = [];

    const changeDeType = type !== precedent ? cleDuType(type) : null;
    const theme = question.theme && !(themes.length === 1 && themes[0] === question.theme)
      ? cleDuTheme(question.theme) : null;
    const themeNeuf = theme && !themesAnnonces.has(theme) ? theme : null;

    if (type === 'ttmc' && themeNeuf) contextes.push(themeNeuf);
    if (changeDeType) contextes.push(changeDeType);

    // Jamais de situation à la dernière manche : elle a déjà sa phrase, et
    // c'est la plus dramatique de la soirée.
    if (numero < total) {
      // Le déroulé, pour une partie d'une certaine longueur.
      if (total >= 8 && numero === Math.floor(total / 2) + 1) contextes.push('miParcours');
      if (total >= 8 && numero === total - 2) contextes.push('ligneDroite');
      const pique = piqueDeRetard(numero, joueurs);
      if (pique) contextes.push(pique);
      // Le haut du classement, seulement à plusieurs et une fois la partie lancée.
      const scores = (joueurs ?? []).map((j) => etat.scores[j.id] ?? 0).sort((x, y) => y - x);
      if (scores.length >= 2 && numero >= 3) {
        const [premier, second] = scores;
        if (premier >= 1000 && premier - second <= 150) contextes.push('coudeACoude');
        else if (premier - second >= 1500) contextes.push('echappee');
      }
    }
    for (let i = contextes.length - 1; i >= 0; i -= 1) {
      if (SITUATIONS.includes(contextes[i]) && !situationPossible(contextes[i], numero)) contextes.splice(i, 1);
    }

    if (themeNeuf && type !== 'ttmc') contextes.push(themeNeuf);
    return contextes;
  }

  /**
   * Combien de temps laisser sur la révélation.
   *
   * Le plancher suffit quand l'animateur ne fait que commenter, mais dès qu'il
   * lit la bonne réponse et son explication, une durée fixe couperait la fin de
   * la phrase — et la fin de la phrase, c'est justement le « ah bon, tiens » qui
   * fait la valeur de la manche. `dureeRevelation` est fourni par l'appli, qui
   * seule connaît la longueur des clips.
   *
   * On lui passe le résultat, et pas seulement la question : l'animateur dit
   * aussi son commentaire et, s'il s'en est passé une, la réplique de l'action
   * marquante. Ne budgéter que la réponse et l'explication coupait la phrase
   * dès qu'un joker sortait — c'est-à-dire à toutes les manches où il se passe
   * justement quelque chose.
   */
  const tempsDeRevelation = (manche, finale, resultat) => {
    const plancher = finale ? DUREE_REVELATION_FINALE_MS : DUREE_REVELATION_MS;
    const audio = Math.min(dureeRevelation?.(manche, resultat) ?? 0, PLAFOND_REVELATION_MS);
    return Math.max(plancher, audio);
  };

  const etat = {
    phase: 'lobby',
    pause: false,        // demandée ou en cours : voir `pause`
    manche: 0,
    total,
    themes,
    persona,
    dureeMs,
    startAt: 0,
    reponsesAt: 0,
    niveaux: {},
    candidats: null,
    votes: {},
    valides: null,
    deadline: 0,
    finPhase: 0,
    introAt: 0,
    question: null,
    annonce: '',
    annonceCle: '',
    resultat: null,
    podium: null,
    scores: {},
    jokers: {},          // id → jokers déjà consommés
    absences: {},        // id → manches consécutives sans réponse
    reponses: {},        // manche en cours seulement
    // Le fil rouge est le seul état qui traverse les manches.
    // Plusieurs personnes peuvent démasquer le fil : `trouves` les garde dans
    // l'ordre où elles ont trouvé, `annonces` retient combien ont déjà été dites
    // à voix haute.
    fil: fil ? { id: fil.id, trouves: [], bloques: {}, annonces: 0 } : null,
  };

  const jokersRestants = (id) => autorises
    .filter((j) => !(etat.jokers[id] ?? []).includes(j));

  const classement = (joueurs) => joueurs
    .map((j) => ({ id: j.id, name: j.name, score: etat.scores[j.id] ?? 0 }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'fr'));

  /**
   * Une tentative sur le fil rouge. Elle peut tomber à n'importe quel moment de
   * la partie, y compris pendant une révélation : c'est une course parallèle,
   * pas une réponse de manche.
   */
  function tenterLeFil(playerId, propose) {
    if (!etat.fil) return false;
    // On ne touche la prime qu'une fois — mais le fil reste ouvert aux autres :
    // la course ne s'arrête pas au premier, sinon toute la table cherche pour
    // rien dès qu'un joueur rapide a trouvé.
    if (etat.fil.trouves.some((t) => t.playerId === playerId)) return false;
    if ((etat.fil.bloques[playerId] ?? 0) > etat.manche) return false;

    if (!filRougeTrouve(fil, propose)) {
      // Se tromper coûte deux manches de silence : sans ça, on tape tous les
      // mots du dictionnaire jusqu'à tomber juste.
      etat.fil.bloques[playerId] = etat.manche + MANCHES_BLOQUEES_APRES_ERREUR;
      return true;
    }

    const prime = Math.max(
      PRIME_FIL_PLANCHER,
      PRIME_FIL_DEPART - PRIME_FIL_DECROISSANCE * Math.max(0, etat.manche - 1),
    );
    etat.scores[playerId] = (etat.scores[playerId] ?? 0) + prime;
    etat.fil.trouves.push({ playerId, manche: etat.manche, prime });
    return true;
  }

  /** Les règles d'annonce du type en cours, s'il en a. */
  function pariDeLaManche() {
    return etat.question ? typeDeManche(etat.question.type).paris ?? null : null;
  }

  /**
   * L'annonce de niveau, avant de voir sa question.
   *
   * Le verrou réel est côté pupitre : c'est lui qui n'affiche l'énoncé qu'une
   * fois la fenêtre passée. Ici on vérifie seulement qu'on ne change pas son
   * pari APRÈS avoir répondu — le reste relève de la même limite que le 50/50,
   * à savoir qu'un appareil de la table a de toute façon la banque en local.
   */
  function poserLePari(playerId, round, niveau) {
    const regles = pariDeLaManche();
    if (!regles) return false;
    if (etat.phase !== 'manche' || round !== etat.manche) return false;
    if (etat.reponses[playerId]) return false;

    const propre = Math.min(regles.max, Math.max(regles.min, Math.round(Number(niveau))));
    if (!Number.isFinite(propre)) return false;
    if (etat.niveaux[playerId] === propre) return false;

    etat.niveaux[playerId] = propre;
    return true;
  }

  const fenetreAvantQuestion = () => typeDeManche(etat.question.type).avantQuestionMs ?? DUREE_JOKERS_MS;

  /** Le top de la question, et les heures qui en découlent. */
  function partirA(top) {
    etat.startAt = top;
    etat.reponsesAt = top + tempsDeLecture(etat.question);
    etat.deadline = etat.reponsesAt + tempsDeReponse(etat.question);
    etat.finPhase = etat.deadline;
  }

  function prepareManche(numero, now, joueurs) {
    etat.manche = numero;
    etat.question = questions[numero - 1];
    etat.reponses = {};
    etat.niveaux = {};
    etat.resultat = null;
    etat.phase = 'manche';
    // La fenêtre d'avant-question appartient au type : le TTMC y fait annoncer
    // un niveau, ce qui demande plus que le temps de sortir un joker.
    const fenetre = fenetreAvantQuestion();
    const dureeAnnonce = poserLAnnonce(numero === total ? 'derniereManche' : 'avantManche', {
      numero,
      variables: { manche: numero, total },
      contextes: contextesDeLaManche(numero, joueurs),
      // La fenêtre d'avant-question, moins une marge : l'annonce doit être
      // finie quand l'énoncé démarre, pas en même temps.
      budgetMs: Math.max(fenetre, DUREE_JOKERS_MAX_MS) - MARGE_AVANT_ENONCE_MS,
      budgetFormuleMs: fenetre - MARGE_AVANT_ENONCE_MS,
    });
    // Au top manuel, l'heure de départ n'est pas connue : on la pose très loin,
    // et c'est `topDepart` qui la ramènera à l'instant où le DJ appuie. Une
    // date lointaine plutôt que rien : tout le reste du jeu — jokers ouverts,
    // réponses fermées — se déduit déjà de « on est avant le départ ».
    etat.attenteDJ = Boolean(typeDeManche(etat.question.type).departManuel);
    partirA(now + (etat.attenteDJ ? ATTENTE_DJ_MS
      : Math.max(fenetre, Math.min(DUREE_JOKERS_MAX_MS, Math.ceil((dureeAnnonce + MARGE_AVANT_ENONCE_MS) / 100) * 100))));
  }

  /**
   * Le passage de la révélation : les clips dans l'ordre, et leur mot pour mot.
   *
   * Quatre choses s'enchaînent — le commentaire, l'action marquante s'il y en a
   * eu une, la bonne réponse, son explication. Les deux premières sont des
   * répliques de l'animateur, les deux dernières appartiennent à la question.
   *
   * Tout est décidé ici pour la même raison qu'ailleurs : tiré sur chaque
   * appareil, le sort donnait une phrase par téléphone, et une autre encore à
   * l'écran.
   *
   * Le TTMC n'a ni réponse ni explication enregistrées, et c'est normal : dix
   * corrections tournent en même temps, chacune sur son écran. Les réclamer
   * quand même rendait la révélation entièrement MUETTE — un clip manquant fait
   * abandonner tout le passage, plutôt que de mélanger deux timbres dans une
   * même phrase. D'où le test sur la solution, et non sur l'identifiant. Un quiz
   * personnalisé n'a pas d'explication lue, et sa réponse ne l'est que si
   * l'organisateur l'a fait enregistrer : `enoncer` l'écarte sinon.
   */
  function paroleDeLaTable(commentaireCle, evenements) {
    const clips = [];
    const dit = paroleDe(persona, commentaireCle);
    if (dit) clips.push(dit.id);

    const marquant = evenements?.[0];
    const ditMarquant = marquant?.cle ? paroleDe(persona, marquant.cle) : null;
    if (ditMarquant) clips.push(ditMarquant.id);

    const type = typeDeManche(etat.question.type);
    if (etat.question.id && type.lu !== false && type.solutionTexte(etat.question)) {
      clips.push(`reponse/${etat.question.id}`);
      if (!estPerso(etat.question.id)) clips.push(`note/${etat.question.id}`);
    }

    return {
      clips,
      commentaireDit: dit?.texte ?? '',
      evenementDit: ditMarquant?.texte ?? '',
    };
  }

  // Le temps laissé à la table pour trancher. Court : c'est un réflexe, pas une
  // délibération, et l'écran de révélation attend derrière.
  const DUREE_VOTE_MS = 12000;

  /**
   * Les propositions que l'appli n'a pas reconnues, et qu'elle soumet à la table.
   *
   * La limite du mix était assumée depuis le début : le jeu juge sur une liste,
   * il ne connaît pas toute la musique du monde. Quelqu'un qui répond « Karma
   * Police » sur « une chanson avec un métier dans le titre » a raison, et se
   * faisait refuser. Personne autour de la table n'a ce problème — d'où ce
   * passage de relais : ce que la machine ne sait pas, la salle le sait.
   *
   * Seules les manches de mix en ouvrent une, et seulement s'il y a quelque
   * chose à juger. Ajouter un écran de vote pour rien serait le meilleur moyen
   * de casser le rythme de la soirée.
   */
  function aSoumettreAuVote(joueurs) {
    if (etat.question?.type !== 'mix') return [];
    const type = typeDeManche('mix');
    const notes = type.noter(etat.question, etat.reponses);
    return Object.entries(etat.reponses)
      .filter(([id, r]) => r.valeur && !notes[id]?.correct && !notes[id]?.dejaCite)
      .map(([id, r]) => ({
        playerId: id,
        nom: joueurs.find((j) => j.id === id)?.name ?? '—',
        titre: String(r.valeur).slice(0, 80),
      }));
  }

  /**
   * Le verdict de la table, appliqué avant de compter les points.
   *
   * Un titre validé rejoint la liste des réponses acceptées DE CETTE MANCHE, et
   * rien d'autre ne bouge : le barème, l'ordre d'arrivée, la règle du titre déjà
   * pris continuent de s'appliquer tels quels. C'est ce qui garde le vote
   * inoffensif — il élargit ce que le jeu reconnaît, il ne change pas comment il
   * compte.
   *
   * Majorité des votants, l'auteur exclu : on ne vote pas pour soi-même.
   * Personne n'a voté sur une proposition ? Elle est refusée — le silence n'est
   * pas une approbation, sinon une table distraite validerait tout.
   */
  function appliquerLeVote() {
    const acceptes = [];
    for (const candidat of etat.candidats ?? []) {
      const bulletins = Object.values(etat.votes?.[candidat.playerId] ?? {});
      const oui = bulletins.filter(Boolean).length;
      if (bulletins.length && oui * 2 > bulletins.length) {
        acceptes.push(candidat.titre);
        etat.question.acceptees = [...etat.question.acceptees, { titre: candidat.titre, parLaTable: true }];
      }
    }
    return acceptes;
  }

  /**
   * Un bulletin. Rend `true` si l'état a bougé — la régie ne republie que dans
   * ce cas, et un vote qui n'apparaît pas tout de suite se retape.
   *
   * On refuse celui de l'auteur : voter pour sa propre proposition n'est pas un
   * jugement. Et on n'accepte un bulletin que pendant la phase de vote, sinon un
   * pupitre en retard corrigerait un résultat déjà annoncé.
   */
  function enregistrerLeVote(playerId, vote) {
    if (etat.phase !== 'vote' || !playerId) return false;
    const cible = String(vote.candidat ?? '');
    if (cible === playerId) return false;
    if (!etat.candidats?.some((c) => c.playerId === cible)) return false;

    const bulletins = etat.votes[cible] ?? (etat.votes[cible] = {});
    const oui = Boolean(vote.oui);
    if (bulletins[playerId] === oui) return false;
    bulletins[playerId] = oui;
    return true;
  }

  function cloreManche(joueurs, now) {
    // Le DJ tranche, la table attend. S'il n'y a rien à juger, on passe
    // directement : un écran de verdict vide ne ferait que ralentir la soirée.
    if (typeDeManche(etat.question.type).departManuel) {
      const repondus = Object.entries(etat.reponses);
      if (repondus.length) {
        etat.phase = 'verdict';
        etat.question.verdicts = Object.fromEntries(repondus.map(([id, r]) => [
          id, { ...precocher(etat.question.solution, r.valeur), manuel: false },
        ]));
        etat.finPhase = now + ATTENTE_DJ_MS;
        return;
      }
      resoudreLaManche(joueurs, now);
      return;
    }

    const candidats = aSoumettreAuVote(joueurs);
    // Personne d'autre que les auteurs autour de la table : il n'y a personne
    // pour juger, et se voter soi-même n'aurait aucun sens. On tranche comme
    // avant, sur la liste.
    const votants = joueurs.filter((j) => !candidats.some((c) => c.playerId === j.id));
    if (candidats.length && votants.length) {
      etat.phase = 'vote';
      etat.candidats = candidats;
      etat.votes = {};
      etat.valides = null;
      etat.finPhase = now + DUREE_VOTE_MS;
      return;
    }
    resoudreLaManche(joueurs, now);
  }

  function resoudreLaManche(joueurs, now) {
    const finale = etat.manche === total;
    const { detail, scores, evenements } = resoudreManche({
      manche: etat.question,
      reponses: etat.reponses,
      scores: etat.scores,
      joueurs,
      dureeMs: tempsDeReponse(etat.question),
      finale,
      persona,
    });

    for (const joueur of joueurs) {
      const r = detail[joueur.id];
      etat.absences[joueur.id] = r?.absent ? (etat.absences[joueur.id] ?? 0) + 1 : 0;
      // Un joker rendu n'est pas consommé : il n'a rien pu faire, faute de
      // cible ou parce que quelqu'un a été plus rapide sur le même coup.
      const joker = r?.jokerRendu ? null : r?.joker;
      if (joker) etat.jokers[joueur.id] = [...(etat.jokers[joueur.id] ?? []), joker];
    }

    etat.scores = scores;

    // Les fils démasqués depuis la dernière révélation s'annoncent ici, chacun
    // une seule fois. Le mot, lui, n'est jamais dit : les autres cherchent
    // encore, et l'annoncer mettrait fin à la course pour toute la table.
    const nouveauxFils = (etat.fil?.trouves ?? []).slice(etat.fil?.annonces ?? 0);
    if (nouveauxFils.length) {
      etat.fil.annonces = etat.fil.trouves.length;
      evenements.unshift(...nouveauxFils.map((trouve) => ({
        type: 'fil',
        cle: 'filTrouve',
        texte: `${joueurs.find((j) => j.id === trouve.playerId)?.name ?? '—'}`
          + ` a trouvé le fil rouge. ${trouve.prime} points.`,
      })));
    }

    // Le plus rapide parmi ceux qui ont trouvé : c'est la ligne qui donne envie
    // de répondre vite plutôt que de répondre sûr.
    const bonnes = Object.entries(detail)
      .filter(([, r]) => r.correct)
      .sort((a, b) => a[1].elapsedMs - b[1].elapsedMs);
    const rapide = bonnes[0];
    const tete = classement(joueurs)[0];

    const mot = commentaire({ detail, joueurs, manche: etat.question, persona });

    etat.phase = 'revelation';
    etat.resultat = {
      detail,
      evenements,
      commentaire: mot.texte,
      commentaireCle: mot.cle,
      // Ce que l'animateur va dire, tiré ici et publié : voir `paroleDeLaTable`.
      ...paroleDeLaTable(mot.cle, evenements),
      rapide: rapide
        ? {
            nom: joueurs.find((j) => j.id === rapide[0])?.name ?? '—',
            secondes: (rapide[1].elapsedMs / 1000).toFixed(1).replace('.', ','),
          }
        : null,
      leader: tete && tete.score > 0 ? { nom: tete.name, points: tete.score } : null,
    };
    etat.finPhase = now + tempsDeRevelation(etat.question, finale, etat.resultat);
  }

  return {
    get phase() {
      return etat.phase;
    },

    /** Le lobby se ferme, l'animateur ouvre la soirée. */
    lancer(now, tous) {
      if (etat.phase !== 'lobby') return false;
      const joueurs = enJeu(tous);
      etat.phase = 'intro';
      // Retenu pour pouvoir recalculer la fin : voir `avancer`.
      etat.introAt = now;
      etat.finPhase = now + tempsDIntro();
      // Un seul enregistrement d'ouverture, quel que soit le nombre de joueurs :
      // il ne compte personne, faute de savoir combien vous serez. La version
      // écrite, elle, se décline — elle compte les candidats, et à un seul elle
      // ne veut plus rien dire.
      poserLAnnonce('ouverture', {
        variables: { nb: joueurs.length },
        cleTexte: joueurs.length === 1 ? 'ouvertureSolo' : 'ouverture',
      });
      return true;
    },

    /**
     * Couper court à la révélation.
     *
     * La durée est calculée pour laisser l'explication se dire en entier, plus
     * une respiration : c'est le bon défaut, et c'est parfois trop. Une question
     * que tout le monde connaissait, une table qui a fini de lire, et l'écran
     * reste là pendant quinze secondes.
     *
     * Avancer la fin de phase suffit — le battement suivant enchaîne, en
     * passant par le chemin ordinaire. On ne la recule jamais : rallonger une
     * phase ramènerait un écran que la table a déjà quitté des yeux.
     */
    passer(now) {
      if (etat.phase !== 'revelation' || etat.pause || etat.finPhase <= now) return false;
      etat.finPhase = now;
      return true;
    },

    /**
     * Suspendre la partie, jusqu'à `reprendre`.
     *
     * Avant la question, tout s'arrête et elle reste cachée. Une fois la
     * question lancée, on la finit : la geler à l'écran donnerait tout le temps
     * d'y réfléchir. La pause tombe alors sur la réponse.
     */
    pause(now) {
      if (etat.pause || !['manche', 'vote', 'verdict', 'revelation'].includes(etat.phase)) return false;
      etat.pause = true;
      if (etat.phase === 'manche' && !etat.attenteDJ && now < etat.startAt) etat.phase = 'pause';
      return true;
    },

    /** Reprendre, ou renoncer à une pause qui n'a pas encore commencé. */
    reprendre(now) {
      if (!etat.pause) return false;
      etat.pause = false;
      // La fenêtre repart entière : le temps de se remettre dans le jeu.
      if (etat.phase === 'pause') {
        etat.phase = 'manche';
        partirA(now + fenetreAvantQuestion());
      }
      return true;
    },

    /* --- Le DJ ------------------------------------------------------------ */

    /**
     * Le top : la musique vient de partir. Les réponses s'ouvrent à l'instant,
     * et les jokers se ferment — on ne mise plus une fois qu'on a entendu.
     */
    topDepart(now) {
      if (etat.phase !== 'manche' || !etat.attenteDJ) return false;
      etat.attenteDJ = false;
      partirA(now);
      return true;
    },

    /**
     * Couper avant la fin : tout le monde a trouvé, ou l'extrait est fini. Le
     * battement suivant clôt la manche par le chemin ordinaire.
     */
    arreterLeMorceau(now) {
      if (etat.phase !== 'manche' || etat.attenteDJ || etat.deadline <= now) return false;
      etat.deadline = now;
      etat.finPhase = now;
      return true;
    },

    /**
     * Ce que le DJ passe. Facultatif, mais c'est ce qui permet au jeu de
     * pré-cocher les bonnes réponses, et à la table de lire le titre à la
     * révélation. Se corrige jusqu'au verdict : on tape parfois le titre de
     * mémoire, et on le vérifie pendant que le morceau tourne.
     */
    poserLeMorceau({ titre = '', artiste = '' } = {}) {
      if (!['manche', 'verdict'].includes(etat.phase) || !etat.question) return false;
      if (!typeDeManche(etat.question.type).departManuel) return false;
      const solution = { titre: String(titre).trim().slice(0, 80), artiste: String(artiste).trim().slice(0, 80) };
      etat.question.solution = solution.titre || solution.artiste ? solution : null;
      // Pendant le verdict, ce que le DJ n'a pas encore touché suit la nouvelle
      // solution ; ce qu'il a tranché à la main, non.
      if (etat.phase === 'verdict') {
        for (const [id, verdict] of Object.entries(etat.question.verdicts)) {
          if (!verdict.manuel) {
            Object.assign(verdict, precocher(etat.question.solution, etat.reponses[id]?.valeur));
          }
        }
      }
      return true;
    },

    /** Le DJ coche ou décoche le titre, ou l'artiste, d'un joueur. */
    juger(playerId, champ, juste) {
      if (etat.phase !== 'verdict' || !['titre', 'artiste'].includes(champ)) return false;
      const verdict = etat.question.verdicts?.[playerId];
      if (!verdict) return false;
      verdict[champ] = Boolean(juste);
      verdict.manuel = true;
      return true;
    },

    /** Le verdict est rendu : on compte les points. */
    validerLeVerdict(now, tous) {
      if (etat.phase !== 'verdict') return false;
      resoudreLaManche(enJeu(tous), now);
      return true;
    },

    /**
     * Ce que seul le DJ doit voir : les réponses en clair avant la révélation,
     * et sa propre solution. Jamais publié — c'est l'écran de la régie qui le lit
     * directement ici.
     */
    coulisses() {
      if (!etat.question || !typeDeManche(etat.question.type).departManuel) return null;
      return {
        solution: etat.question.solution,
        verdicts: etat.question.verdicts ?? {},
        reponses: Object.entries(etat.reponses).map(([playerId, r]) => ({
          playerId, ...r.valeur, elapsedMs: r.elapsedMs,
        })),
      };
    },

    /**
     * Range ce qui arrive du relais : les réponses de la manche en cours, et les
     * tentatives sur le fil rouge, qui elles ne dépendent d'aucune manche.
     *
     * Une réponse hors manche est jetée sans bruit — c'est le cas normal d'un
     * pupitre qui a tapé juste après la fin du chrono.
     */
    encaisser(entrees) {
      let nouvelle = false;

      for (const entree of entrees ?? []) {
        if (typeof entree.fil === 'string') {
          if (tenterLeFil(entree.playerId, entree.fil)) nouvelle = true;
          continue;
        }

        // Un bulletin sur une proposition soumise à la table.
        if (entree.vote) {
          if (enregistrerLeVote(entree.playerId, entree.vote)) nouvelle = true;
          continue;
        }

        if (entree.niveau != null) {
          if (poserLePari(entree.playerId, entree.round, entree.niveau)) nouvelle = true;
          continue;
        }

        if (etat.phase !== 'manche' || entree.round !== etat.manche) continue;
        // Le DJ ne répond pas à sa propre question — et avant le top, personne.
        if (dj && entree.playerId === dj) continue;
        if (etat.attenteDJ) continue;

        const valeur = typeDeManche(etat.question.type).lire(entree.reponse);
        if (valeur == null) continue;

        // Un premier envoi resté bloqué peut arriver après le suivant : c'est le
        // geste le plus récent qui compte, pas le dernier arrivé.
        if (entree.elapsedMs < etat.reponses[entree.playerId]?.elapsedMs) continue;

        // On garde la DERNIÈRE réponse reçue, pas la première : tant que le
        // chrono tourne, on a le droit de changer d'avis. Le temps retenu est
        // celui du dernier geste — sinon il suffirait de taper au hasard à la
        // première seconde pour s'acheter la prime de rapidité, puis de
        // corriger tranquillement.
        etat.reponses[entree.playerId] = {
          valeur,
          elapsedMs: entree.elapsedMs,
          // Le niveau annoncé pendant la fenêtre, ou le plancher pour qui n'a
          // rien dit. C'est lui qui décide de ce que vaut la manche.
          ...(pariDeLaManche() ? { niveau: etat.niveaux[entree.playerId] ?? pariDeLaManche().defaut } : {}),
          // Un joker écarté des réglages est ignoré, même si un pupitre bricolé
          // en renvoie un : le réglage de la partie fait loi ici, pas là-bas.
          joker: autorises.includes(entree.joker) ? entree.joker : null,
          // Qui l'on vise, quand le joker vise quelqu'un. Vide : le premier au
          // classement, comme avant — c'est ce que fait la moitié de la table,
          // et personne ne doit être forcé de choisir en dix secondes.
          cible: typeof entree.cible === 'string' ? entree.cible : null,
          ...(entree.connue === true ? { connue: true } : {}),
        };
        nouvelle = true;
      }
      return nouvelle;
    },

    /** Fait avancer l'horloge. Renvoie `true` si l'état publié doit changer. */
    avancer(now, tous) {
      if (['lobby', 'podium', 'pause'].includes(etat.phase)) return false;
      const joueurs = enJeu(tous);

      if (etat.phase === 'intro') {
        // Recalculée à chaque battement, et pas seulement au lancement : en
        // solo la partie démarre au premier tap, avant que le manifeste audio
        // ne soit lu. La longueur du clip vaut alors zéro, et l'ouverture se
        // faisait couper par la manche 1. La durée ne peut que s'allonger —
        // une fois la banque connue, elle ne change plus.
        etat.finPhase = etat.introAt + tempsDIntro();
        if (now >= etat.finPhase) {
          prepareManche(1, now, joueurs);
          return true;
        }
        return false;
      }

      // Le vote se ferme au chrono, ou dès que tout le monde s'est prononcé
      // sur tout : rien à attendre quand la table a fini de trancher.
      if (etat.phase === 'vote') {
        const votants = joueurs.filter((j) => !etat.candidats.some((c) => c.playerId === j.id));
        const complet = etat.candidats.every((c) =>
          votants.every((j) => etat.votes?.[c.playerId]?.[j.id] !== undefined));
        if (now >= etat.finPhase || (votants.length && complet)) {
          etat.valides = appliquerLeVote();
          resoudreLaManche(joueurs, now);
          return true;
        }
        return false;
      }

      if (etat.phase === 'manche') {
        // On n'attend pas la fin du chrono si tout le monde a déjà répondu — et
        // on n'attend pas non plus un pupitre parti se chercher à boire depuis
        // deux manches.
        //
        // Mais on ne clôt pas dans la seconde du dernier tap : puisqu'une
        // réponse se change tant que le chrono tourne, fermer aussitôt
        // reviendrait à ne jamais laisser personne se raviser — le plus lent de
        // la table déciderait pour tous, sans le savoir. D'où le sursis :
        // quelques secondes sans que personne ne touche à rien.
        const attendus = joueurs.filter((j) => (etat.absences[j.id] ?? 0) < ABSENCES_AVANT_SOMMEIL);
        const dernierGeste = attendus.reduce((tard, j) => {
          const reponse = etat.reponses[j.id];
          return reponse ? Math.max(tard, etat.reponsesAt + (reponse.elapsedMs ?? 0)) : tard;
        }, etat.reponsesAt);
        const tousRepondu = attendus.length > 0
          && attendus.every((j) => etat.reponses[j.id])
          && now >= etat.reponsesAt
          && now >= dernierGeste + DUREE_SURSIS_MS;
        if (now >= etat.deadline + graceMs || tousRepondu) {
          cloreManche(joueurs, now);
          return true;
        }
        return false;
      }

      if (etat.phase === 'revelation' && !etat.pause && now >= etat.finPhase) {
        if (etat.manche < total) {
          prepareManche(etat.manche + 1, now, joueurs);
        } else {
          const podium = classement(joueurs);
          etat.phase = 'podium';
          etat.question = null;
          etat.resultat = null;
          poserLAnnonce('podium', {
            complementaire: true,
            variables: { nom: podium[0]?.name ?? '', points: podium[0]?.score ?? 0 },
          });
          if (!podium[0]) etat.annonce = '';
          etat.podium = podium;
        }
        return true;
      }

      return false;
    },

    /**
     * L'état tel qu'il part sur le relais. La solution et l'explication n'y
     * figurent qu'à partir de la révélation : tant que le chrono tourne, elles
     * ne sont sur aucun autre appareil que celui-ci.
     */
    etatPublic(tous) {
      const joueurs = enJeu(tous);
      const revele = etat.phase === 'revelation';
      const type = etat.question && typeDeManche(etat.question.type);
      // En pause, l'énoncé ne part pas : personne ne doit pouvoir y réfléchir.
      const question = etat.phase !== 'pause' && etat.question && {
        id: etat.question.id,
        type: type.id,
        theme: etat.question.theme,
        texte: etat.question.texte,
        consigne: type.consigne,
        ...type.publier(etat.question, revele),
        // `solutionTexte` et non `solution` : la seconde appartient à la manche
        // et porte sa forme à elle — un tableau de booléens pour une rafale, un
        // ordre d'éléments pour un classement. Écrire la phrase lisible sous le
        // même nom l'écrasait, et le pupitre se retrouvait à lire une chaîne
        // caractère par caractère : toutes les cases « Vrai » passaient au vert,
        // et aucun rang n'était jamais juste.
        ...(revele ? { note: etat.question.note, solutionTexte: type.solutionTexte(etat.question) } : {}),
      };

      return {
        phase: etat.phase,
        pause: etat.pause,
        manche: etat.manche,
        total,
        // Quiz perso : la liste où l'arrivant se choisit, au lieu de taper son prénom.
        ...(prenoms.length ? { prenoms } : {}),
        themes: etat.themes,
        persona,
        dureeMs: etat.question ? tempsDeReponse(etat.question) : dureeMs,
        startAt: etat.startAt,
        // Le moment où les réponses s'ouvrent : après l'énoncé, pas avant.
        reponsesAt: etat.reponsesAt,
        deadline: etat.deadline,
        finPhase: etat.finPhase,
        // La clé dit de quelle annonce il s'agit ; les clips sont tirés une
        // seule fois, ici, pour que toute la table entende la même chose.
        annonceCle: etat.annonceCle,
        annonceClips: etat.annonceClips ?? [],
        // Le DJ, s'il y en a un, et si l'on attend son top : les pupitres
        // affichent alors « le DJ choisit le morceau » plutôt qu'un compte à
        // rebours qui ne finirait jamais.
        dj: dj ? { id: dj, name: (tous ?? []).find((j) => j.id === dj)?.name ?? 'DJ' } : null,
        attenteDJ: etat.phase === 'manche' && Boolean(etat.attenteDJ),
        finale: etat.manche === total,
        question: question || null,
        // `annonceDite` est le mot pour mot des clips — c'est lui qui s'affiche
        // quand ils sont là. `annonce` est la version écrite, qui porte les
        // prénoms et les points : le repli de la synthèse, et le texte du
        // podium.
        // Les propositions soumises à la table, et les bulletins déjà tombés.
        // Le détail des votants est public : autour d'une table, on voit très
        // bien qui lève la main.
        candidats: etat.phase === 'vote' ? etat.candidats : null,
        votes: etat.phase === 'vote' ? etat.votes : null,
        // Ce que la table a validé, dit à la révélation.
        valides: etat.valides ?? null,
        annonceDite: etat.annonceDite ?? '',
        annonce: etat.annonce,
        resultat: etat.resultat,
        podium: etat.podium ?? null,
        classement: classement(joueurs),
        jokersActifs: autorises.filter((j) => !etat.question || jokersPossibles(type.id).includes(j)),
        jokers: Object.fromEntries(joueurs.map((j) => [j.id, jokersRestants(j.id)])),
        // Sert au pupitre à afficher « 3 sur 5 ont répondu » sans révéler quoi.
        ontRepondu: Object.keys(etat.reponses),
        // Les niveaux annoncés sont publics, et c'est voulu : au TTMC de
        // plateau on annonce à voix haute, et « Ana s'est mise à 9 » est la
        // moitié du plaisir de la manche.
        niveaux: etat.niveaux ?? {},
        fil: etat.fil && {
          indice: fil.indice,
          // Le mot ne part qu'à la toute fin. Il partait jusqu'ici dès qu'une
          // personne avait trouvé — et comme l'état est le même pour tous, cela
          // le servait à la table entière : la course s'arrêtait au premier, et
          // les autres n'avaient plus qu'à recopier.
          solution: etat.phase === 'podium' ? fil.solution : undefined,
          revelation: etat.phase === 'podium' ? fil.revelation : undefined,
          trouves: etat.fil.trouves.map((trouve) => ({
            id: trouve.playerId,
            nom: joueurs.find((j) => j.id === trouve.playerId)?.name ?? '—',
            manche: trouve.manche,
            prime: trouve.prime,
          })),
          bloques: etat.fil.bloques,
        },
      };
    },
  };
}
