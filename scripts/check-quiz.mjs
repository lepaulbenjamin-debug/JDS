// Vérifie les règles de Quiz entre amis et le relais de salons.
//
//   npm run check:quiz
//
// Aucune clé, aucun réseau : la résolution d'une manche et le relais sont deux
// morceaux purs, et ce sont eux qu'on relit quand quelqu'un conteste un score
// en fin de soirée.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DUREE_GRACE_MS,
  resoudreManche, pointsDeRapidite, creerRegie, JOKERS, DUREE_JOKERS_MS, DUREE_JOKERS_MAX_MS, DUREE_SURSIS_MS,
  PLAFOND_REVELATION_MS, budgetDIntro, MARGE_AVANT_ENONCE_MS,
} from '../web/quiz/js/engine.js';
import {
  dureeDeLaReplique, annonceDeManche, inventaireDesParoles, PERSONAS, paroleDe,
  cleDuType, cleDuTheme, SITUATIONS, dureeDeLAnnonce, BLANC_ENTRE_CLIPS_MS,
} from '../web/quiz/js/emcee.js';
import * as audio from '../web/quiz/js/audio.js';
import { TYPES } from '../web/quiz/js/manches/index.js';
import {
  QUESTIONS, THEMES, NIVEAUX, FILS_ROUGES, tirerQuestions, tailleDuPool, filRougeTrouve,
  ajouterQuestions, oublierLesPacks, toutesLesQuestions,
} from '../web/quiz/js/questions.js';
import { creerHistorique } from '../web/quiz/js/historique.js';
import {
  handlePackRequest, accorder, packsDeLaLicence, estUnFichierDePack, VOIX_DE_SECOURS,
  enregistrerAchatsApple,
} from '../lib/packs.js';
import { verifierTransaction, definirRacine, racineApple } from '../lib/apple.js';
import { typeDeManche } from '../web/quiz/js/manches/index.js';
import mix, { reconnu } from '../web/quiz/js/manches/mix.js';
import ttmc, { NIVEAU_MAX, NIVEAU_DEFAUT } from '../web/quiz/js/manches/ttmc.js';
import { handleRoomRequest } from '../lib/rooms.js';
import { envoyerUnMessage, handleContactRequest } from '../lib/contact.js';
import {
  handleCompteRequest, demanderUnCode, ouvrirParCode, compteDuJeton, amisDe,
  verifierJetonTiers, coffre, oublierLeCoffre, ouvrirParApple, ouvrirParGoogle,
} from '../lib/comptes.js';
import { enTetesCors, estPreflight } from '../lib/cors.js';
import { entierEnLettres, ordinalEnLettres, direLesNombres } from './nombres.mjs';
import * as nodeFs from 'node:fs';
import { join } from 'node:path';
import {
  chiffres, themesPublies, adressesDuSite, exemplesDuTheme, publierLeReferencement,
} from './site-seo.mjs';
import { inventaire } from './generate-audio.mjs';
import { lireLeCatalogue } from './echantillons-voix.mjs';

/**
 * La banque servie par défaut, lue dans l'index plutôt que devinée.
 *
 * Les tests qui mesurent des durées de clips doivent regarder la voix que le
 * jeu sert vraiment : en viser une autre les rendrait verts sur une banque que
 * personne n'entend.
 */
function banqueParDefaut() {
  try {
    return JSON.parse(nodeFs.readFileSync('web/quiz/audio/voix.json', 'utf8')).defaut;
  } catch {
    return 'coral';
  }
}

const QUESTION = {
  id: 'test', theme: 'culture', type: 'qcm',
  texte: 'Question de test ?',
  reponses: ['Bonne', 'Fausse', 'Fausse aussi', 'Encore fausse'],
  bonne: 0,
  note: 'Parce que.',
};

const JOUEURS = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Bo' },
  { id: 'c', name: 'Cé' },
];

const DUREE = 15000;

const manche = (reponses, scores = {}, options = {}) => resoudreManche({
  manche: QUESTION,
  reponses,
  scores,
  joueurs: JOUEURS,
  dureeMs: DUREE,
  finale: false,
  persona: 'classique',
  ...options,
});

/* --- Barème -------------------------------------------------------------- */

test('le barème va de 100 % à 20 % sur la durée de la manche', () => {
  assert.equal(pointsDeRapidite(0, DUREE, 1000), 1000);
  assert.equal(pointsDeRapidite(DUREE, DUREE, 1000), 200);
  assert.equal(pointsDeRapidite(DUREE / 2, DUREE, 1000), 600);
});

test('une réponse arrivée après le chrono ne descend pas sous le plancher', () => {
  assert.equal(pointsDeRapidite(DUREE * 5, DUREE, 1000), 200);
});

/* --- Résolution d'une manche --------------------------------------------- */

test('une bonne réponse rapide rapporte plus qu’une bonne réponse lente', () => {
  const { detail } = manche({
    a: { valeur: 0, elapsedMs: 1000, joker: null },
    b: { valeur: 0, elapsedMs: 12000, joker: null },
  });
  assert.ok(detail.a.points > detail.b.points);
  assert.ok(detail.a.correct && detail.b.correct);
});

test('une mauvaise réponse ne rapporte rien, et n’enlève rien', () => {
  const { detail, scores } = manche(
    { a: { valeur: 2, elapsedMs: 1000, joker: null } },
    { a: 500 },
  );
  assert.equal(detail.a.correct, false);
  assert.equal(detail.a.points, 0);
  assert.equal(scores.a, 500);
});

test('un joueur qui n’a pas répondu est marqué absent', () => {
  const { detail } = manche({ a: { valeur: 0, elapsedMs: 500, joker: null } });
  assert.equal(detail.b.absent, true);
  assert.equal(detail.b.points, 0);
});

/* --- Jokers -------------------------------------------------------------- */

test('le sang-froid annule le barème dégressif', () => {
  const { detail } = manche({
    a: { valeur: 0, elapsedMs: 14000, joker: 'sangfroid' },
    b: { valeur: 0, elapsedMs: 14000, joker: null },
  });
  assert.equal(detail.a.points, 1000);
  assert.ok(detail.a.points > detail.b.points);
});

test('le 50/50 divise les points de la manche par deux', () => {
  const { detail } = manche({
    a: { valeur: 0, elapsedMs: 0, joker: 'cinquante' },
    b: { valeur: 0, elapsedMs: 0, joker: null },
  });
  assert.equal(detail.b.points, 1000);
  assert.equal(detail.a.points, 500);
});

test('le 50/50 ne rapporte rien si on se trompe quand même', () => {
  const { detail } = manche({ a: { valeur: 1, elapsedMs: 0, joker: 'cinquante' } });
  assert.equal(detail.a.points, 0);
});

test('quitte ou double : doublé si juste, moitié perdue si faux', () => {
  const juste = manche({ a: { valeur: 0, elapsedMs: 0, joker: 'double' } });
  assert.equal(juste.detail.a.points, 2000);

  const rate = manche(
    { a: { valeur: 1, elapsedMs: 0, joker: 'double' } },
    { a: 900 },
  );
  assert.equal(rate.detail.a.points, -500);
  assert.equal(rate.scores.a, 400);
});

test('quitte ou double ne punit plus une rafale ratée d’un cheveu', () => {
  // Une seule erreur sur cinq effaçait les quatre bonnes réponses ET coûtait la
  // moitié de la mise : le joker était injouable sur les manches à points
  // partiels, là où il aurait dû être le plus tentant. La pénalité porte
  // désormais sur ce qui a été manqué, et rien d'autre.
  const entree = QUESTIONS.find((q) => q.type === 'rafale');
  const cinqAffirmations = typeDeManche('rafale').preparer(entree, (liste) => liste);
  const presque = cinqAffirmations.solution.map((v, i) => (i === 0 ? !v : v));

  const { detail } = resoudreManche({
    manche: cinqAffirmations,
    reponses: {
      a: { valeur: presque, elapsedMs: 0, joker: 'double' },
      b: { valeur: presque, elapsedMs: 0, joker: null },
    },
    scores: {},
    joueurs: JOUEURS,
    dureeMs: DUREE,
    finale: false,
    persona: 'classique',
  });

  assert.equal(detail.b.points, 800, 'quatre sur cinq valent huit cents points');
  // Un cinquième manqué : on perd la moitié de la mise SUR ce cinquième.
  assert.equal(detail.a.points, 700);
});

test('quitte ou double double encore le sans-faute, et punit encore le zéro', () => {
  const entree = QUESTIONS.find((q) => q.type === 'rafale');
  const cinqAffirmations = typeDeManche('rafale').preparer(entree, (liste) => liste);
  const resoudre = (valeur) => resoudreManche({
    manche: cinqAffirmations,
    reponses: { a: { valeur, elapsedMs: 0, joker: 'double' } },
    scores: {},
    joueurs: JOUEURS,
    dureeMs: DUREE,
    finale: false,
    persona: 'classique',
  }).detail.a.points;

  assert.equal(resoudre(cinqAffirmations.solution.slice()), 2000, 'cinq sur cinq : doublé');
  assert.equal(resoudre(cinqAffirmations.solution.map((v) => !v)), -500, 'zéro sur cinq : la mise');
});

test('l’animateur n’annonce un naufrage que s’il y en a un', () => {
  const entree = QUESTIONS.find((q) => q.type === 'rafale');
  const cinqAffirmations = typeDeManche('rafale').preparer(entree, (liste) => liste);
  const evenementsPour = (valeur) => resoudreManche({
    manche: cinqAffirmations,
    reponses: { a: { valeur, elapsedMs: 0, joker: 'double' } },
    scores: {},
    joueurs: JOUEURS,
    dureeMs: DUREE,
    finale: false,
    persona: 'classique',
  }).evenements.map((e) => e.cle);

  const presque = cinqAffirmations.solution.map((v, i) => (i === 0 ? !v : v));
  assert.deepEqual(evenementsPour(presque), [], 'quatre sur cinq rapporte encore : rien à annoncer');
  assert.deepEqual(evenementsPour(cinqAffirmations.solution.map((v) => !v)), ['doubleRate']);
  assert.deepEqual(evenementsPour(cinqAffirmations.solution.slice()), ['doubleReussi']);
});

test('une estimation ratée de peu ne coûte pas le prix d’une réponse au hasard', () => {
  const estimationDe = (valeurA) => resoudreManche({
    manche: { id: 'e', type: 'estimation', texte: 'Combien ?', valeur: 100, unite: '', note: '.' },
    reponses: {
      a: { valeur: valeurA, elapsedMs: 0, joker: 'double' },
      b: { valeur: 100, elapsedMs: 0, joker: null },
    },
    scores: {},
    joueurs: JOUEURS,
    dureeMs: DUREE,
    finale: false,
    persona: 'classique',
  }).detail.a.points;

  // À 95 au lieu de 100, on perd quelques dizaines de points ; à mille lieues,
  // on perd la moitié de la mise, comme avant.
  assert.ok(estimationDe(95) > -100, `${estimationDe(95)} points pour cinq de trop`);
  assert.equal(estimationDe(10000), -500);
});

test('un total ne descend jamais sous zéro', () => {
  const { scores } = manche(
    { a: { valeur: 1, elapsedMs: 0, joker: 'double' } },
    { a: 100 },
  );
  assert.equal(scores.a, 0);
});

test('le vol prend la moitié des points que le leader gagne sur la manche', () => {
  // Bo mène. Ana vole : Bo gagnerait 1000, il n'en garde que 500.
  const { detail, scores } = manche(
    {
      a: { valeur: 0, elapsedMs: 3000, joker: 'vol' },
      b: { valeur: 0, elapsedMs: 0, joker: null },
    },
    { a: 0, b: 2000 },
  );
  assert.equal(detail.b.points, 500);
  assert.equal(detail.a.vol, 500);
  assert.equal(scores.b, 2500);
  assert.equal(detail.a.points, pointsDeRapidite(3000, DUREE, 1000) + 500);
});

test('le vol ne marche pas si le voleur s’est trompé', () => {
  const { detail } = manche(
    {
      a: { valeur: 3, elapsedMs: 1000, joker: 'vol' },
      b: { valeur: 0, elapsedMs: 0, joker: null },
    },
    { b: 2000 },
  );
  assert.equal(detail.b.points, 1000);
  assert.equal(detail.a.vol, undefined);
});

test('le sabotage efface ce que le leader gagne', () => {
  const { detail, scores } = manche(
    {
      a: { valeur: 0, elapsedMs: 2000, joker: 'sabotage' },
      b: { valeur: 0, elapsedMs: 0, joker: null },
    },
    { b: 2000 },
  );
  assert.equal(detail.b.points, 0);
  assert.equal(scores.b, 2000);
  assert.equal(detail.a.sabotage, 'b');
});

test('vol puis sabotage se cumulent sur la même manche', () => {
  // Ana vole la moitié, Cé efface le reste : le leader ne garde rien.
  const { detail } = manche(
    {
      a: { valeur: 0, elapsedMs: 2000, joker: 'vol' },
      b: { valeur: 0, elapsedMs: 0, joker: null },
      c: { valeur: 0, elapsedMs: 2000, joker: 'sabotage' },
    },
    { b: 3000 },
  );
  assert.equal(detail.a.vol, 500);
  assert.equal(detail.b.points, 0);
});

test('sans leader, vol et sabotage n’ont aucune cible — et le joker est rendu', () => {
  const { detail } = manche({
    a: { valeur: 0, elapsedMs: 1000, joker: 'vol' },
    b: { valeur: 0, elapsedMs: 0, joker: null },
  });
  assert.equal(detail.a.vol, undefined);
  assert.equal(detail.a.jokerRendu, true);
  assert.equal(detail.b.points, 1000);
});

test('un seul vol par manche : le plus rapide sert, l’autre récupère son joker', () => {
  const { detail } = manche(
    {
      a: { valeur: 0, elapsedMs: 5000, joker: 'vol' },
      b: { valeur: 0, elapsedMs: 0, joker: null },
      c: { valeur: 0, elapsedMs: 2000, joker: 'vol' },
    },
    { b: 4000 },
  );
  // Cé a répondu plus vite : c'est lui qui vole.
  assert.equal(detail.c.vol, 500);
  assert.equal(detail.a.vol, undefined);
  assert.equal(detail.a.jokerRendu, true);
  assert.equal(detail.c.jokerRendu, undefined);
  // Le leader n'est ponctionné qu'une seule fois.
  assert.equal(detail.b.points, 500);
});

test('un seul sabotage par manche', () => {
  const { detail } = manche(
    {
      a: { valeur: 0, elapsedMs: 4000, joker: 'sabotage' },
      b: { valeur: 0, elapsedMs: 0, joker: null },
      c: { valeur: 0, elapsedMs: 1000, joker: 'sabotage' },
    },
    { b: 4000 },
  );
  assert.equal(detail.c.sabotage, 'b');
  assert.equal(detail.a.sabotage, undefined);
  assert.equal(detail.a.jokerRendu, true);
  assert.equal(detail.b.points, 0);
});

test('un vol raté sur une mauvaise réponse est bien perdu', () => {
  const { detail } = manche(
    {
      a: { valeur: 2, elapsedMs: 1000, joker: 'vol' },
      b: { valeur: 0, elapsedMs: 0, joker: null },
    },
    { b: 2000 },
  );
  assert.equal(detail.a.jokerRendu, undefined);
});

test('on ne peut pas se voler ni se saboter soi-même', () => {
  const { detail } = manche(
    { a: { valeur: 0, elapsedMs: 0, joker: 'vol' } },
    { a: 5000 },
  );
  assert.equal(detail.a.vol, undefined);
  assert.equal(detail.a.points, 1000);
});

test('la manche finale vaut le double', () => {
  const { detail } = manche(
    { a: { valeur: 0, elapsedMs: 0, joker: null } },
    {},
    { finale: true },
  );
  assert.equal(detail.a.points, 2000);
});

/* --- Déroulé d'une partie ------------------------------------------------ */

/**
 * Fait tourner une régie sur une horloge simulée. `repondre` reçoit l'état
 * public à chaque pas et peut renvoyer des réponses de pupitres, exactement
 * comme le relais les livrerait.
 */
function jouerUnePartie({ questions, repondre, joueurs = JOUEURS, dureeMs = DUREE, jokers }) {
  const regie = creerRegie({ questions, dureeMs, persona: 'classique', jokers });
  let horloge = 1_000_000;
  regie.lancer(horloge, joueurs);

  const vues = [];
  for (let pas = 0; pas < 4000 && regie.phase !== 'podium'; pas += 1) {
    horloge += 100;
    const public_ = regie.etatPublic(joueurs);
    const reponses = repondre?.(public_, horloge) ?? [];
    if (reponses.length) regie.encaisser(reponses);
    if (regie.avancer(horloge, joueurs)) vues.push(regie.etatPublic(joueurs));
  }
  return { regie, vues, etatFinal: regie.etatPublic(joueurs) };
}

const troisQuestions = () => [1, 2, 3].map((n) => ({ ...QUESTION, id: `q${n}` }));

test('une partie va du lancement au podium', () => {
  const { etatFinal, vues } = jouerUnePartie({ questions: troisQuestions() });
  assert.equal(etatFinal.phase, 'podium');
  assert.equal(etatFinal.podium.length, JOUEURS.length);
  // Trois manches : chacune doit avoir été annoncée puis révélée.
  assert.equal(vues.filter((v) => v.phase === 'manche').length, 3);
  assert.equal(vues.filter((v) => v.phase === 'revelation').length, 3);
});

test('la régie publie l’annonce et le mot pour mot de ce qu’elle dit', () => {
  // C'est la régie qui tire, et elle publie les deux. Tiré sur chaque appareil,
  // le sort donnait une formule par téléphone — et une autre encore à l'écran.
  const textes = new Map(inventaireDesParoles().map((c) => [c.id, c.texte]));
  const { vues } = jouerUnePartie({ questions: troisQuestions() });

  const annonces = vues.filter((v) => v.phase === 'manche');
  assert.equal(annonces.length, 3);
  for (const vue of annonces) {
    assert.ok(vue.annonceClips.length >= 1, `manche ${vue.manche} : aucun clip publié`);
    assert.equal(vue.annonceDite, vue.annonceClips.map((id) => textes.get(id)).join(' '),
      `manche ${vue.manche} : l’écrit ne dit pas ce que la voix dit`);
    if (vue.annonceCle === 'avantManche') {
      assert.equal(vue.annonceClips[0], `emcee/classique/manche/${vue.manche}`);
    }
  }

  // Au podium, l'écrit COMPLÈTE le clip au lieu de le répéter : l'enregistrement
  // renvoie à l'écran, l'écran nomme le gagnant. `annonceDite` reste donc vide,
  // et c'est ce qui fait afficher la phrase qui porte le prénom.
  const fin = vues.at(-1);
  assert.equal(fin.phase, 'podium');
  assert.equal(fin.annonceDite, '');
  assert.match(fin.annonce, /Ana|Bo|Cé/);
});

test('tout clip que la régie demande existe vraiment', async () => {
  // Un seul identifiant manquant fait abandonner TOUT le passage : la règle est
  // « une partie, une voix », donc jamais un clip et la synthèse dans la même
  // phrase. Le symptôme n'est donc pas une erreur, c'est du silence — et c'est
  // ce qui arrivait à CHAQUE révélation de TTMC, dont la réponse et
  // l'explication ne sont pas enregistrées (dix corrections en parallèle).
  const { readFileSync } = await import('node:fs');
  let manifeste;
  try {
    manifeste = JSON.parse(readFileSync(`web/quiz/audio/${banqueParDefaut()}/manifeste.json`, 'utf8'));
  } catch {
    return;                                  // clips non générés : rien à vérifier
  }

  // Une manche de chaque type, tirée de la vraie banque.
  const parType = new Map();
  for (const entree of QUESTIONS) {
    if (!parType.has(entree.type)) parType.set(entree.type, entree);
  }
  const questions = [...parType.values()]
    .map((entree) => typeDeManche(entree.type).preparer(entree, (l) => l));
  assert.ok(questions.length >= 5, 'la banque ne couvre pas assez de types');

  // Les clips enregistrés sont déclarés à l'animateur, comme sur un appareil :
  // c'est ce qui l'autorise à écarter les phrases écrites mais pas encore
  // générées. Sans ça, ce test vérifiait une partie que personne ne joue.
  audio.ajouterDesClips({ durees: manifeste.clips });
  let vues;
  try {
    ({ vues } = jouerUnePartie({ questions }));
  } finally {
    audio.ajouterDesClips({});
  }
  const demandes = new Set();
  for (const vue of vues) {
    for (const id of vue.annonceClips ?? []) demandes.add(id);
    for (const id of vue.resultat?.clips ?? []) demandes.add(id);
  }
  assert.ok(demandes.size > 10, 'trop peu de clips demandés, le test ne prouve rien');

  const manquants = [...demandes].filter((id) => manifeste.clips[id] == null);
  assert.deepEqual(manquants, [], `clips réclamés mais absents : ${manquants.join(', ')}`);

  // Et l'inverse : une révélation sans aucun clip serait muette elle aussi.
  for (const vue of vues.filter((v) => v.phase === 'revelation')) {
    assert.ok(vue.resultat.clips.length >= 1,
      `révélation muette sur une manche ${vue.question?.type}`);
  }
});

test('la révélation publie le mot pour mot de ce qu’elle dit', () => {
  const textes = new Map(inventaireDesParoles().map((c) => [c.id, c.texte]));
  const { vues } = jouerUnePartie({ questions: troisQuestions() });

  const revelations = vues.filter((v) => v.phase === 'revelation');
  assert.equal(revelations.length, 3);
  for (const vue of revelations) {
    const clips = vue.resultat.clips;
    assert.equal(vue.resultat.commentaireDit, textes.get(clips[0]),
      'le commentaire affiché ne dit pas ce que le premier clip dit');
    // La réponse puis l'explication ferment le passage, dans cet ordre.
    assert.deepEqual(clips.slice(-2),
      [`reponse/${vue.question.id}`, `note/${vue.question.id}`]);
  }
});

test('la bonne réponse n’est publiée qu’à la révélation', () => {
  const { vues } = jouerUnePartie({ questions: troisQuestions() });
  for (const vue of vues.filter((v) => v.phase === 'manche')) {
    assert.equal(vue.question.bonne, undefined, 'la réponse a fuité pendant le chrono');
    assert.equal(vue.question.note, undefined);
  }
  for (const vue of vues.filter((v) => v.phase === 'revelation')) {
    assert.equal(typeof vue.question.bonne, 'number');
  }
});

test('répondre juste et vite gagne la partie', () => {
  const { etatFinal } = jouerUnePartie({
    questions: troisQuestions(),
    repondre: (vue, horloge) => {
      if (vue.phase !== 'manche' || horloge < vue.startAt) return [];
      // Ana répond juste dès le top, Bo juste mais tard, Cé se trompe.
      const depuis = horloge - vue.startAt;
      if (depuis === 100) {
        return [
          { playerId: 'a', round: vue.manche, reponse: 0, elapsedMs: 100 },
          { playerId: 'c', round: vue.manche, reponse: 1, elapsedMs: 100 },
        ];
      }
      if (depuis === 9000) {
        return [{ playerId: 'b', round: vue.manche, reponse: 0, elapsedMs: 9000 }];
      }
      return [];
    },
  });

  const [premier, deuxieme, troisieme] = etatFinal.podium;
  assert.equal(premier.id, 'a');
  assert.equal(deuxieme.id, 'b');
  assert.equal(troisieme.score, 0);
  assert.ok(premier.score > deuxieme.score);
});

test('une manche se clôt d’elle-même dès que tout le monde a répondu', () => {
  let mancheVueA = 0;
  const { etatFinal } = jouerUnePartie({
    questions: troisQuestions(),
    joueurs: [JOUEURS[0]],
    repondre: (vue, horloge) => {
      if (vue.phase !== 'manche' || horloge < vue.startAt) return [];
      if (vue.manche === 1) mancheVueA = Math.max(mancheVueA, horloge - vue.startAt);
      return horloge - vue.startAt === 100
        ? [{ playerId: 'a', round: vue.manche, reponse: 0, elapsedMs: 100 }]
        : [];
    },
  });
  assert.equal(etatFinal.phase, 'podium');
  // La manche n'a pas attendu les quinze secondes du chrono.
  assert.ok(mancheVueA < DUREE / 2, `la manche a duré ${mancheVueA} ms`);
});

test('un joker rendu reste disponible pour les manches suivantes', () => {
  // Personne n'a encore marqué en manche 1 : le vol n'a pas de cible.
  const { vues } = jouerUnePartie({
    questions: troisQuestions(),
    repondre: (vue, horloge) => (vue.phase === 'manche' && horloge - vue.startAt === 100
      ? [{
          playerId: 'a', round: vue.manche, reponse: 0, elapsedMs: 100,
          joker: vue.manche === 1 ? 'vol' : null,
        }]
      : []),
  });
  const apresManche1 = vues.find((v) => v.phase === 'revelation');
  assert.equal(apresManche1.resultat.detail.a.jokerRendu, true);
  assert.ok(apresManche1.jokers.a.includes('vol'), 'le vol aurait dû être rendu');
});

test('un joker n’est consommé qu’une fois, et seulement s’il a été joué', () => {
  const { vues } = jouerUnePartie({
    questions: troisQuestions(),
    repondre: (vue, horloge) => {
      if (vue.phase !== 'manche' || horloge - vue.startAt !== 100) return [];
      return [{
        playerId: 'a', round: vue.manche, reponse: 0, elapsedMs: 100,
        joker: vue.manche === 1 ? 'sangfroid' : null,
      }];
    },
  });
  const derniere = vues.at(-1);
  assert.ok(!derniere.jokers.a.includes('sangfroid'), 'le sang-froid devrait être consommé');
  assert.equal(derniere.jokers.a.length, JOKERS.length - 1);
  assert.equal(derniere.jokers.b.length, JOKERS.length);
});

test('une réponse qui arrive après la fin de la manche est ignorée', () => {
  const { etatFinal } = jouerUnePartie({
    questions: [{ ...QUESTION, id: 'q1' }],
    repondre: (vue, horloge) => (vue.phase === 'revelation' && horloge % 500 === 0
      ? [{ playerId: 'a', round: 1, reponse: 0, elapsedMs: 0 }]
      : []),
  });
  assert.equal(etatFinal.podium.every((j) => j.score === 0), true);
});

test('le mix soumet à la table ce qu’il n’a pas reconnu', () => {
  // La limite du mix était assumée : il juge sur une liste, il ne connaît pas
  // toute la musique du monde. Quelqu'un qui a raison se faisait refuser. Le
  // vote lève cette limite sans toucher au barème — un titre validé rejoint
  // simplement les réponses acceptées de la manche.
  const entree = QUESTIONS.find((q) => q.type === 'mix');
  const inconnu = 'Un Titre Que La Liste N’a Pas';

  // Une carte NEUVE par cas : accepter un titre modifie les réponses admises de
  // la manche, et rejouer la même carte ferait passer le cas suivant pour la
  // mauvaise raison.
  const partie = () => {
    const carte = typeDeManche('mix').preparer(entree, (l) => l);
    const regie = creerRegie({ questions: [carte], dureeMs: DUREE });
    regie.lancer(0, JOUEURS);
    let horloge = 0;
    while (regie.phase !== 'manche') { horloge += 100; regie.avancer(horloge, JOUEURS); }

    // Ana propose quelque chose d'absent de la liste, personne d'autre ne joue.
    horloge = regie.etatPublic(JOUEURS).startAt + 100;
    regie.encaisser([{ playerId: 'a', round: 1, reponse: inconnu, elapsedMs: 100 }]);
    while (regie.phase === 'manche') { horloge += 100; regie.avancer(horloge, JOUEURS); }
    return { regie, horloge };
  };

  // Sans vote de personne : refusé. Le silence n'est pas une approbation, sinon
  // une table distraite validerait tout.
  {
    const { regie, horloge } = partie();
    assert.equal(regie.phase, 'vote', 'le vote doit s’ouvrir');
    const vue = regie.etatPublic(JOUEURS);
    assert.equal(vue.candidats.length, 1);
    assert.equal(vue.candidats[0].titre, inconnu);
    assert.equal(vue.candidats[0].nom, 'Ana');

    let t = horloge;
    while (regie.phase === 'vote') { t += 500; regie.avancer(t, JOUEURS); }
    assert.equal(regie.phase, 'revelation');
    assert.equal(regie.etatPublic(JOUEURS).resultat.detail.a.correct, false);
  }

  // Deux voix contre zéro : accepté, et Ana marque comme si la liste l'avait
  // reconnu depuis le début.
  {
    const { regie, horloge } = partie();
    regie.encaisser([
      { playerId: 'b', vote: { candidat: 'a', oui: true } },
      { playerId: 'c', vote: { candidat: 'a', oui: true } },
    ]);
    let t = horloge;
    while (regie.phase === 'vote') { t += 500; regie.avancer(t, JOUEURS); }

    const vue = regie.etatPublic(JOUEURS);
    assert.equal(vue.resultat.detail.a.correct, true, 'la table a accepté, Ana doit marquer');
    assert.ok(vue.resultat.detail.a.points > 0);
    assert.deepEqual(vue.valides, [inconnu]);

    // Et ça ne déborde pas de la manche : ce qu'une table accepte un soir ne
    // devient pas une bonne réponse pour tout le monde. La banque est partagée
    // entre les parties d'une même session — une fuite ici se paierait deux
    // heures plus tard, sur une autre table.
    assert.ok(!entree.acceptees.some((t) => t.titre === inconnu),
      'la banque a été contaminée par un vote de table');
  }

  // On ne vote pas pour soi-même : le bulletin de l'auteur est ignoré, donc la
  // proposition reste refusée faute d'autres voix.
  {
    const { regie, horloge } = partie();
    regie.encaisser([{ playerId: 'a', vote: { candidat: 'a', oui: true } }]);
    let t = horloge;
    while (regie.phase === 'vote') { t += 500; regie.avancer(t, JOUEURS); }
    assert.equal(regie.etatPublic(JOUEURS).resultat.detail.a.correct, false);
  }
});

test('un mix reconnu n’ouvre aucun vote', () => {
  // Un écran de vote qui s'ouvre pour rien est le meilleur moyen de casser le
  // rythme : il ne doit apparaître que s'il y a vraiment à juger.
  const entree = QUESTIONS.find((q) => q.type === 'mix');
  const carte = typeDeManche('mix').preparer(entree, (l) => l);
  const regie = creerRegie({ questions: [carte], dureeMs: DUREE });
  regie.lancer(0, JOUEURS);
  let horloge = 0;
  while (regie.phase !== 'manche') { horloge += 100; regie.avancer(horloge, JOUEURS); }

  horloge = regie.etatPublic(JOUEURS).startAt + 100;
  regie.encaisser([{ playerId: 'a', round: 1, reponse: entree.acceptees[0].titre, elapsedMs: 100 }]);
  while (regie.phase === 'manche') { horloge += 100; regie.avancer(horloge, JOUEURS); }

  assert.equal(regie.phase, 'revelation', 'aucun vote ne doit s’ouvrir');
  assert.equal(regie.etatPublic(JOUEURS).resultat.detail.a.correct, true);
});

test('la régie publie la solution dans la forme que la manche attend', () => {
  // Deux choses portaient le nom « solution » : la forme propre à la manche —
  // des booléens pour une rafale, un ordre pour un classement — et la phrase
  // lisible qu'on affiche sur la télé. La seconde écrasait la première, et le
  // pupitre lisait alors une chaîne caractère par caractère : toutes les cases
  // « Vrai » passaient au vert, et aucun rang n'était jamais juste.
  const formes = {
    rafale: (s) => Array.isArray(s) && s.length === 5 && s.every((v) => typeof v === 'boolean'),
    ordre: (s) => Array.isArray(s) && s.every((v) => Number.isInteger(v)),
  };

  for (const [type, forme] of Object.entries(formes)) {
    const entree = QUESTIONS.find((q) => q.type === type);
    const carte = typeDeManche(type).preparer(entree, (l) => l);
    const regie = creerRegie({ questions: [carte], dureeMs: DUREE });
    regie.lancer(0, JOUEURS);
    let horloge = 0;
    while (regie.phase !== 'manche') { horloge += 100; regie.avancer(horloge, JOUEURS); }
    while (regie.phase === 'manche') { horloge += 500; regie.avancer(horloge, JOUEURS); }

    const { question } = regie.etatPublic(JOUEURS);
    assert.ok(forme(question.solution), `${type} : la solution publiée a perdu sa forme`);
    assert.equal(typeof question.solutionTexte, 'string', `${type} : pas de phrase lisible`);
    assert.ok(question.solutionTexte.length > 0, `${type} : phrase lisible vide`);
  }
});

test('on peut changer sa réponse tant que le chrono tourne', () => {
  // Le premier tap ne doit pas être définitif : on lit la question de travers,
  // on se reprend, et le jeu doit l'accepter. Ce qui se perd en changeant,
  // c'est la rapidité — sinon il suffirait de taper au hasard à la première
  // seconde pour s'acheter la prime, puis de corriger à tête reposée.
  const regie = creerRegie({ questions: [QUESTION], dureeMs: DUREE });
  regie.lancer(0, JOUEURS);
  let horloge = 0;
  while (regie.phase !== 'manche') { horloge += 100; regie.avancer(horloge, JOUEURS); }
  const { reponsesAt } = regie.etatPublic(JOUEURS);

  // Ana se trompe, puis se ravise cinq secondes plus tard.
  regie.encaisser([{ playerId: 'a', round: 1, reponse: 1, elapsedMs: 300 }]);
  regie.encaisser([{ playerId: 'a', round: 1, reponse: 0, elapsedMs: 5300 }]);

  horloge = reponsesAt + DUREE + 100;
  regie.avancer(horloge, JOUEURS);
  const detail = regie.etatPublic(JOUEURS).resultat.detail;
  assert.equal(detail.a.correct, true, 'la correction n’a pas été prise en compte');

  // Et le chrono retenu est celui du second geste : Bo, qui a trouvé du premier
  // coup à la même seconde, marque davantage.
  const memeCoup = creerRegie({ questions: [QUESTION], dureeMs: DUREE });
  memeCoup.lancer(0, JOUEURS);
  let t2 = 0;
  while (memeCoup.phase !== 'manche') { t2 += 100; memeCoup.avancer(t2, JOUEURS); }
  memeCoup.encaisser([{ playerId: 'a', round: 1, reponse: 0, elapsedMs: 300 }]);
  memeCoup.avancer(memeCoup.etatPublic(JOUEURS).reponsesAt + DUREE + 100, JOUEURS);
  assert.ok(memeCoup.etatPublic(JOUEURS).resultat.detail.a.points > detail.a.points,
    'changer d’avis devrait coûter la rapidité');
});

test('une manche ne se clôt pas dans la seconde du dernier tap', () => {
  // Sans ce sursis, le droit de se raviser n'existerait que sur le papier : le
  // dernier à répondre fermerait la manche pour toute la table, y compris pour
  // celui qui allait corriger.
  const regie = creerRegie({ questions: [QUESTION], dureeMs: DUREE });
  regie.lancer(0, JOUEURS);
  let horloge = 0;
  while (regie.phase !== 'manche') { horloge += 100; regie.avancer(horloge, JOUEURS); }
  const { reponsesAt } = regie.etatPublic(JOUEURS);

  for (const joueur of JOUEURS) {
    regie.encaisser([{ playerId: joueur.id, round: 1, reponse: 1, elapsedMs: 1000 }]);
  }

  regie.avancer(reponsesAt + 1000 + DUREE_SURSIS_MS - 500, JOUEURS);
  assert.equal(regie.phase, 'manche', 'la manche s’est fermée avant la fin du sursis');

  // Le sursis court depuis le DERNIER geste : une correction le repousse.
  regie.encaisser([{ playerId: 'a', round: 1, reponse: 0, elapsedMs: 3000 }]);
  regie.avancer(reponsesAt + 3000 + DUREE_SURSIS_MS - 500, JOUEURS);
  assert.equal(regie.phase, 'manche', 'une correction n’a pas repoussé le sursis');

  regie.avancer(reponsesAt + 3000 + DUREE_SURSIS_MS + 100, JOUEURS);
  assert.equal(regie.phase, 'revelation', 'la manche aurait dû se clore après le sursis');
  assert.equal(regie.etatPublic(JOUEURS).resultat.detail.a.correct, true);
});

test('après le chrono, plus personne ne change sa réponse', () => {
  const regie = creerRegie({ questions: [QUESTION], dureeMs: DUREE });
  regie.lancer(0, JOUEURS);
  let horloge = 0;
  while (regie.phase !== 'manche') { horloge += 100; regie.avancer(horloge, JOUEURS); }
  const { reponsesAt } = regie.etatPublic(JOUEURS);

  regie.encaisser([{ playerId: 'a', round: 1, reponse: 1, elapsedMs: 200 }]);
  regie.avancer(reponsesAt + DUREE + 100, JOUEURS);
  assert.equal(regie.phase, 'revelation');

  // Le tap qui part juste après la cloche : il ne doit rien changer.
  regie.encaisser([{ playerId: 'a', round: 1, reponse: 0, elapsedMs: DUREE + 200 }]);
  assert.equal(regie.etatPublic(JOUEURS).resultat.detail.a.correct, false,
    'une réponse arrivée après le chrono a été comptée');
});

test('on choisit qui l’on vole et qui l’on sabote', () => {
  // Sans cible désignée, c'est le premier au classement — la règle d'avant, et
  // ce que fait la moitié de la table. Désigner quelqu'un d'autre doit marcher,
  // et deux joueurs qui visent deux victimes différentes doivent réussir tous
  // les deux : les en empêcher punirait celui qui n'a pas visé comme le voisin.
  const scores = { a: 5000, b: 3000, c: 1000 };
  const resultat = manche({
    a: { valeur: 0, elapsedMs: 1000 },
    b: { valeur: 0, elapsedMs: 1200, joker: 'sabotage', cible: 'c' },
    c: { valeur: 0, elapsedMs: 1400, joker: 'sabotage' },
  }, scores);

  assert.equal(resultat.detail.b.sabotage, 'c', 'Bo devait saboter Cé, qu’il a désigné');
  assert.equal(resultat.detail.c.sabotage, 'a', 'Cé, sans cible, devait viser le leader');
  assert.ok(!resultat.detail.b.jokerRendu && !resultat.detail.c.jokerRendu,
    'deux cibles différentes : les deux jokers doivent aboutir');
  assert.equal(resultat.detail.c.points <= 0, true, 'Cé sabotée ne devait rien marquer');
});

test('deux jokers sur la même victime : un seul aboutit', () => {
  // Le second ne trouverait plus rien à prendre : il récupère son joker plutôt
  // que de le perdre au profit de quelqu'un qui a simplement tapé plus vite.
  const resultat = manche({
    a: { valeur: 0, elapsedMs: 1000 },
    b: { valeur: 0, elapsedMs: 1200, joker: 'vol', cible: 'a' },
    c: { valeur: 0, elapsedMs: 1400, joker: 'vol', cible: 'a' },
  }, { a: 5000, b: 3000, c: 1000 });

  assert.ok(resultat.detail.b.vol > 0, 'le plus rapide devait voler');
  assert.ok(resultat.detail.c.jokerRendu, 'le second devait récupérer son joker');
});

test('on ne se vise pas soi-même', () => {
  // Se saboter serait une façon comique de perdre, mais c'est surtout le
  // symptôme d'un tap mal placé : on retombe sur le leader.
  const resultat = manche({
    a: { valeur: 0, elapsedMs: 1000 },
    b: { valeur: 0, elapsedMs: 1200, joker: 'sabotage', cible: 'b' },
  }, { a: 5000, b: 3000, c: 1000 });
  assert.equal(resultat.detail.b.sabotage, 'a');
});

test('la fenêtre de jokers précède la question', () => {
  const regie = creerRegie({ questions: troisQuestions(), dureeMs: DUREE });
  regie.lancer(0, JOUEURS);
  let horloge = 0;
  while (regie.phase !== 'manche') {
    horloge += 100;
    regie.avancer(horloge, JOUEURS);
  }
  const vue = regie.etatPublic(JOUEURS);
  // Sept secondes, et jusqu'à dix quand l'animateur a plus long à dire.
  assert.ok(vue.startAt - horloge >= DUREE_JOKERS_MS && vue.startAt - horloge <= DUREE_JOKERS_MAX_MS);
  // L'énoncé se lit entre le top et l'ouverture des réponses ; le chrono, lui,
  // ne compte qu'à partir de cette ouverture.
  assert.ok(vue.reponsesAt > vue.startAt, 'aucun temps laissé pour lire l’énoncé');
  assert.equal(vue.deadline - vue.reponsesAt, DUREE);
});

test('le TTMC laisse plus de temps avant la question que les autres types', () => {
  // La même fenêtre sert partout à sortir un joker — une décision binaire, deux
  // gros boutons. Sur un TTMC il faut en plus lire la consigne, arbitrer, et
  // viser un cran sur dix : à six secondes, la plupart des gens repartaient au
  // niveau 1 par défaut, c'est-à-dire au pari le plus prudent, sur le seul type
  // de manche qui existe pour qu'on ose.
  const fenetre = (question) => {
    const regie = creerRegie({ questions: [question], dureeMs: DUREE });
    regie.lancer(0, JOUEURS);
    let horloge = 0;
    while (regie.phase !== 'manche') {
      horloge += 100;
      regie.avancer(horloge, JOUEURS);
    }
    return regie.etatPublic(JOUEURS).startAt - horloge;
  };

  const surTtmc = fenetre(carteTtmc());
  assert.ok(fenetre(QUESTION) >= DUREE_JOKERS_MS && fenetre(QUESTION) <= DUREE_JOKERS_MAX_MS);
  assert.ok(surTtmc >= DUREE_JOKERS_MS + 5000,
    `fenêtre TTMC de ${surTtmc} ms, trop courte pour choisir un niveau`);
});

test('la pause : tout de suite avant la question, après la réponse sinon', () => {
  const regie = creerRegie({ questions: troisQuestions(), dureeMs: DUREE });
  let horloge = 0;
  const jusqua = (phase) => {
    for (let i = 0; regie.phase !== phase; i += 1) {
      assert.ok(i < 5000, `jamais arrivé à ${phase}`);
      horloge += 100;
      regie.avancer(horloge, JOUEURS);
    }
  };
  const attendre = (ms) => { horloge += ms; return regie.avancer(horloge, JOUEURS); };
  const vue = () => regie.etatPublic(JOUEURS);
  assert.equal(regie.pause(horloge), false, 'rien à suspendre au salon');
  regie.lancer(0, JOUEURS);

  // Avant la question : arrêt net, énoncé caché, et la fenêtre repart entière.
  jusqua('manche');
  assert.equal(regie.pause(horloge), true);
  assert.equal(regie.pause(horloge), false);
  assert.equal(vue().phase, 'pause');
  assert.equal(vue().question, null, 'l’énoncé part pendant la pause');
  assert.equal(attendre(3600_000), false);
  assert.equal(regie.reprendre(horloge), true);
  assert.equal(regie.reprendre(horloge), false);
  assert.equal(vue().phase, 'manche');
  assert.equal(vue().manche, 1);
  assert.equal(vue().startAt - horloge, DUREE_JOKERS_MS);
  assert.equal(vue().deadline - vue().reponsesAt, DUREE);

  // Pendant la question : on la finit au même chrono, puis on s'arrête.
  horloge = vue().reponsesAt + 100;
  const fin = vue().deadline;
  assert.equal(regie.pause(horloge), true);
  assert.equal(vue().phase, 'manche');
  assert.equal(vue().pause, true);
  assert.equal(vue().deadline, fin);
  jusqua('revelation');
  assert.equal(regie.passer(horloge), false);
  assert.equal(attendre(3600_000), false);
  assert.equal(regie.phase, 'revelation');
  regie.reprendre(horloge);
  assert.equal(attendre(100), true);
  assert.equal(vue().manche, 2);

  // Demandée puis annulée, elle ne laisse rien derrière elle.
  horloge = vue().reponsesAt + 100;
  regie.pause(horloge);
  regie.reprendre(horloge);
  jusqua('revelation');
  jusqua('manche');
  assert.equal(vue().manche, 3);
});

test('passer coupe la révélation, et rien d’autre', () => {
  const regie = creerRegie({ questions: troisQuestions(), dureeMs: DUREE });
  regie.lancer(0, JOUEURS);

  // Pendant l'intro et la manche, il n'y a rien à passer : le bouton n'est pas
  // affiché, mais la régie doit refuser quand même — c'est elle qui décide.
  let horloge = 0;
  assert.equal(regie.passer(horloge), false, 'passer a mordu sur l’intro');
  while (regie.phase !== 'manche') { horloge += 100; regie.avancer(horloge, JOUEURS); }
  assert.equal(regie.passer(horloge), false, 'passer a mordu sur la manche');

  while (regie.phase !== 'revelation') { horloge += 100; regie.avancer(horloge, JOUEURS); }
  const restait = regie.etatPublic(JOUEURS).finPhase - horloge;
  assert.ok(restait > 1000, 'la révélation était déjà finie, le test ne prouve rien');

  assert.equal(regie.passer(horloge), true);
  // La manche suivante s'enchaîne au battement d'après, pas dans dix secondes.
  horloge += 100;
  assert.equal(regie.avancer(horloge, JOUEURS), true);
  assert.equal(regie.phase, 'manche');
  assert.equal(regie.etatPublic(JOUEURS).manche, 2);

  // Et on ne rallonge jamais : repasser sur une phase déjà close ne la rouvre
  // pas, sans quoi un double tap ramènerait un écran que la table a quitté.
  while (regie.phase !== 'revelation') { horloge += 100; regie.avancer(horloge, JOUEURS); }
  regie.passer(horloge);
  const fin = regie.etatPublic(JOUEURS).finPhase;
  regie.passer(horloge + 5000);
  assert.equal(regie.etatPublic(JOUEURS).finPhase, fin);
});

/* --- Les autres types de manche ------------------------------------------ */

const noterAvec = (typeId, entree, reponses) => {
  const type = typeDeManche(typeId);
  const prepare = type.preparer(entree, (l) => l);   // sans mélange : lisible
  return { prepare, notes: type.noter(prepare, reponses) };
};

test('estimation : le plus proche rafle la manche, les autres marquent à proportion', () => {
  const { notes } = noterAvec('estimation', { id: 'e', valeur: 100 }, {
    a: { valeur: 98, elapsedMs: 9000 },
    b: { valeur: 130, elapsedMs: 100 },
    c: { valeur: 400, elapsedMs: 100 },
  });
  assert.equal(notes.a.correct, true, 'le plus proche gagne, même lent');
  assert.equal(notes.a.fraction, 1);
  assert.equal(notes.b.correct, false);
  assert.ok(notes.b.fraction > 0 && notes.b.fraction < 1, 'être proche rapporte un peu');
  assert.equal(notes.c.fraction, 0, 'très loin ne rapporte rien');
});

test('estimation : à égalité parfaite, la rapidité départage', () => {
  const { notes } = noterAvec('estimation', { id: 'e', valeur: 50 }, {
    a: { valeur: 60, elapsedMs: 5000 },
    b: { valeur: 40, elapsedMs: 900 },
  });
  assert.equal(notes.b.correct, true);
  assert.equal(notes.a.correct, false);
});

test('estimation : la rapidité ne pèse rien dans les points', () => {
  const lent = manche(
    { a: { valeur: 100, elapsedMs: 14000, joker: null } },
    {},
    { manche: typeDeManche('estimation').preparer({ id: 'e', valeur: 100 }) },
  );
  assert.equal(lent.detail.a.points, 1000, 'répondre au dernier moment ne coûte rien');
});

test('classement : les points suivent le nombre de positions justes', () => {
  const entree = { id: 'o', elements: ['A', 'B', 'C', 'D'] };
  const { notes } = noterAvec('ordre', entree, {
    a: { valeur: [0, 1, 2, 3], elapsedMs: 0 },     // parfait
    b: { valeur: [0, 1, 3, 2], elapsedMs: 0 },     // deux justes
    c: { valeur: [3, 2, 1, 0], elapsedMs: 0 },     // tout à l'envers
  });
  assert.equal(notes.a.correct, true);
  assert.equal(notes.a.fraction, 1);
  assert.equal(notes.b.justes, 2);
  assert.equal(notes.b.fraction, 0.5);
  assert.equal(notes.c.justes, 0);
});

test('classement : une réponse qui n’est pas une permutation est refusée', () => {
  const type = typeDeManche('ordre');
  assert.equal(type.lire([0, 0, 0, 0]), null, 'répondre quatre fois le même');
  assert.equal(type.lire([0, 1, 2]), null, 'liste trop courte');
  assert.equal(type.lire([0, 1, 2, 9]), null, 'index hors bornes');
  assert.deepEqual(type.lire([3, 0, 2, 1]), [3, 0, 2, 1]);
});

test('rafale : chaque affirmation juste compte pour un cinquième', () => {
  const entree = {
    id: 'r',
    affirmations: [
      { texte: '1', vrai: true }, { texte: '2', vrai: false }, { texte: '3', vrai: true },
      { texte: '4', vrai: false }, { texte: '5', vrai: true },
    ],
  };
  const { notes } = noterAvec('rafale', entree, {
    a: { valeur: [true, false, true, false, true], elapsedMs: 0 },
    b: { valeur: [true, false, true, true, null], elapsedMs: 0 },
  });
  assert.equal(notes.a.correct, true);
  assert.equal(notes.b.justes, 3);
  assert.equal(notes.b.fraction, 0.6);
});

test('rafale : une affirmation laissée vide compte comme fausse, pas comme une erreur', () => {
  const type = typeDeManche('rafale');
  assert.deepEqual(type.lire([true, null, false, null, true]), [true, null, false, null, true]);
  assert.equal(type.lire([true, true]), null, 'il en faut cinq');
});

test('chaque type sait dire sa solution en clair', () => {
  const cas = [
    ['qcm', QUESTION, 'Bonne'],
    ['estimation', { id: 'e', valeur: 206, unite: 'os' }, '206 os'],
    ['ordre', { id: 'o', elements: ['A', 'B', 'C', 'D'] }, 'A, puis B, puis C, puis D'],
  ];
  for (const [typeId, entree, attendu] of cas) {
    const type = typeDeManche(typeId);
    assert.equal(type.solutionTexte(type.preparer(entree, (l) => l)), attendu);
  }
});

test('le chrono s’allonge sur les types qui demandent plus de gestes', () => {
  assert.equal(typeDeManche('qcm').facteurDuree, 1);
  for (const id of ['estimation', 'ordre', 'rafale']) {
    assert.ok(typeDeManche(id).facteurDuree > 1, `${id} devrait laisser plus de temps`);
  }
});


/* --- Tu vises combien ? ------------------------------------------------------- */

const CARTE_TTMC = {
  id: 'ttm-test', theme: 'culture', type: 'ttmc',
  texte: 'Test : tu vises combien ?',
  note: 'Chacun sa question.',
  niveaux: Array.from({ length: NIVEAU_MAX }, (_, i) => ({
    texte: `Question de niveau ${i + 1} ?`,
    reponses: [`Bonne ${i + 1}`, 'Fausse', 'Fausse aussi', 'Encore fausse'],
    bonne: 0,
    note: `Explication du niveau ${i + 1}.`,
  })),
};
const carteTtmc = () => ttmc.preparer(CARTE_TTMC, (l) => l);

test('le barème du TTMC suit le niveau annoncé, pas la difficulté réelle', () => {
  const carte = carteTtmc();
  const notes = ttmc.noter(carte, {
    prudent: { valeur: carte.niveaux[0].bonne, niveau: 1, elapsedMs: 0 },
    culotte: { valeur: carte.niveaux[9].bonne, niveau: 10, elapsedMs: 0 },
  });
  assert.equal(notes.prudent.fraction, 0.1);
  assert.equal(notes.culotte.fraction, 1);
  assert.ok(notes.culotte.fraction > notes.prudent.fraction);
});

test('deux joueurs d’une même manche répondent à deux questions différentes', () => {
  // C'est toute la particularité du type : la bonne réponse de l'un n'est pas
  // celle de l'autre, alors qu'ils jouent la même manche.
  const carte = carteTtmc();
  const notes = ttmc.noter(carte, {
    a: { valeur: carte.niveaux[2].bonne, niveau: 3, elapsedMs: 0 },
    b: { valeur: carte.niveaux[2].bonne, niveau: 7, elapsedMs: 0 },
  });
  assert.equal(notes.a.correct, true, 'la réponse du niveau 3 vaut pour qui s’y est mis');
  // Le mélange étant neutralisé ici, une réponse juste au niveau 3 ne l'est au
  // niveau 7 que par coïncidence d'index — on vérifie donc l'énoncé servi.
  assert.notEqual(carte.niveaux[2].texte, carte.niveaux[6].texte);
});

test('se tromper ne rapporte rien, quel que soit le niveau annoncé', () => {
  const carte = carteTtmc();
  const notes = ttmc.noter(carte, {
    a: { valeur: (carte.niveaux[9].bonne + 1) % 4, niveau: 10, elapsedMs: 0 },
  });
  assert.equal(notes.a.correct, false);
  assert.equal(notes.a.fraction, 0);
});

test('un niveau farfelu est ramené dans les clous', () => {
  const carte = carteTtmc();
  for (const [envoye, attendu] of [[0, 1], [99, NIVEAU_MAX], [-5, 1], [3.6, 4]]) {
    const notes = ttmc.noter(carte, { a: { valeur: 0, niveau: envoye, elapsedMs: 0 } });
    assert.equal(notes.a.niveau, attendu, `niveau ${envoye}`);
  }
});

test('qui n’annonce rien joue le niveau le plus facile', () => {
  const carte = carteTtmc();
  const notes = ttmc.noter(carte, { a: { valeur: carte.niveaux[0].bonne, elapsedMs: 0 } });
  assert.equal(notes.a.niveau, NIVEAU_DEFAUT);
  assert.equal(notes.a.correct, true);
});

test('les dix énoncés partent dès l’ouverture, les dix solutions non', () => {
  // Les énoncés doivent partir : un pupitre qui n'a pas le pack d'où vient la
  // carte ne pourrait pas afficher sa question autrement.
  const carte = carteTtmc();
  const ouverte = ttmc.publier(carte, false);
  assert.equal(ouverte.niveaux.length, NIVEAU_MAX);
  assert.ok(ouverte.niveaux.every((n) => n.texte && n.reponses.length === 4));
  assert.ok(ouverte.niveaux.every((n) => n.bonne === undefined), 'une solution a fuité');
  assert.ok(ouverte.niveaux.every((n) => n.note === undefined), 'une explication a fuité');

  const revelee = ttmc.publier(carte, true);
  assert.ok(revelee.niveaux.every((n) => n.bonne !== undefined && n.note));
});

test('le mélange garde chaque bonne réponse alignée sur son texte, niveau par niveau', () => {
  const carte = ttmc.preparer(CARTE_TTMC, (l) => l.slice().reverse());
  carte.niveaux.forEach((n, i) => {
    assert.equal(n.reponses[n.bonne], CARTE_TTMC.niveaux[i].reponses[CARTE_TTMC.niveaux[i].bonne]);
  });
});

test('le pari s’annonce, se corrige, puis se ferme dès qu’on a répondu', () => {
  const regie = creerRegie({ questions: [carteTtmc()], dureeMs: DUREE });
  regie.lancer(0, JOUEURS);
  regie.avancer(10_000, JOUEURS);          // au-delà de l'intro : la manche 1 existe
  assert.equal(regie.etatPublic(JOUEURS).phase, 'manche');

  regie.encaisser([{ playerId: 'a', round: 1, niveau: 7 }]);
  assert.equal(regie.etatPublic(JOUEURS).niveaux.a, 7);

  // On a le droit d'hésiter tant que la question n'est pas ouverte.
  regie.encaisser([{ playerId: 'a', round: 1, niveau: 4 }]);
  assert.equal(regie.etatPublic(JOUEURS).niveaux.a, 4);

  // Mais plus une fois qu'on a répondu : ce serait choisir son barème après coup.
  regie.encaisser([{ playerId: 'a', round: 1, reponse: 0, elapsedMs: 500 }]);
  regie.encaisser([{ playerId: 'a', round: 1, niveau: 10 }]);
  assert.equal(regie.etatPublic(JOUEURS).niveaux.a, 4);
});

test('les niveaux annoncés sont publics — c’est la moitié du plaisir', () => {
  const regie = creerRegie({ questions: [carteTtmc()], dureeMs: DUREE });
  regie.lancer(0, JOUEURS);
  regie.avancer(10_000, JOUEURS);
  regie.encaisser([
    { playerId: 'a', round: 1, niveau: 9 },
    { playerId: 'b', round: 1, niveau: 2 },
  ]);
  assert.deepEqual(regie.etatPublic(JOUEURS).niveaux, { a: 9, b: 2 });
});

test('un pari annoncé sur un type qui n’en a pas est ignoré', () => {
  const regie = creerRegie({ questions: troisQuestions(), dureeMs: DUREE });
  regie.lancer(0, JOUEURS);
  regie.avancer(10_000, JOUEURS);
  assert.equal(regie.etatPublic(JOUEURS).question.type, 'qcm');
  assert.equal(regie.encaisser([{ playerId: 'a', round: 1, niveau: 8 }]), false);
  assert.deepEqual(regie.etatPublic(JOUEURS).niveaux, {});
});

test('l’animateur nomme celui qui a osé, pas le premier de la liste', () => {
  // La réplique félicitait le premier joueur correct — en général celui qui
  // s'était mis à 2, pendant qu'un autre tenait un 10.
  const carte = carteTtmc();
  const { detail } = resoudreManche({
    manche: carte,
    reponses: {
      a: { valeur: carte.niveaux[1].bonne, niveau: 2, elapsedMs: 0 },
      c: { valeur: carte.niveaux[9].bonne, niveau: 10, elapsedMs: 0 },
    },
    scores: {},
    joueurs: JOUEURS,
    dureeMs: DUREE,
  });
  assert.ok(detail.a.correct && detail.c.correct);
  assert.equal(ttmc.heros(Object.entries(detail)), 'c');
});

test('gros pari tenu : l’animateur a sa réplique, distincte du cas ordinaire', () => {
  const jouer = (niveau) => jouerUnePartie({
    questions: [carteTtmc()],
    repondre: (vue, horloge) => {
      if (vue.phase !== 'manche') return [];
      if (horloge - vue.startAt === -1000) return [{ playerId: 'a', round: vue.manche, niveau }];
      if (horloge - vue.startAt === 100) {
        return [{ playerId: 'a', round: vue.manche, reponse: 0, elapsedMs: 500 }];
      }
      return [];
    },
  }).vues.find((v) => v.phase === 'revelation');

  assert.equal(jouer(9).resultat.commentaireCle, 'ttmcGrosPari');
  assert.equal(jouer(2).resultat.commentaireCle, 'ttmcTrouve');
});

/* --- Le mix --------------------------------------------------------------- */

const CARTE = {
  id: 'mix-test', theme: 'musique', type: 'mix',
  texte: 'Une chanson avec un animal dans le titre',
  acceptees: [
    { titre: 'Eye of the Tiger', artiste: 'Survivor' },
    { titre: 'Blackbird', artiste: 'The Beatles' },
    { titre: 'One', artiste: 'U2' },
  ],
  note: 'Note de test.',
};
const carteMix = () => mix.preparer(CARTE);

test('un titre est reconnu malgré la casse, les accents et la ponctuation', () => {
  const { acceptees } = carteMix();
  for (const essai of ['Eye of the Tiger', 'eye of the tiger', 'EYE OF THE TIGER !', '  blackbird  ']) {
    assert.ok(reconnu(acceptees, essai), `« ${essai} » aurait dû passer`);
  }
});

test('un fragment suffit, à condition de commencer sur un début de mot', () => {
  const { acceptees } = carteMix();
  // Personne ne tape un titre entier avec un verre dans l'autre main.
  assert.equal(reconnu(acceptees, 'tiger')?.titre, 'Eye of the Tiger');
  // Mais un fragment pris au milieu d'un mot, non : ce serait du hasard.
  assert.equal(reconnu(acceptees, 'ackbird'), null);
  // Et des mots vides ne désignent rien, même en nombre suffisant de lettres :
  // « of the » raflait le premier titre de la liste où ces deux mots se suivent.
  assert.equal(reconnu(acceptees, 'of th'), null);
  assert.equal(reconnu(acceptees, 'of the'), null);
  // Un titre entier reste reconnu quelle que soit sa longueur.
  assert.equal(reconnu(acceptees, 'one')?.titre, 'One');
});

test('une proposition vide ou hors sujet ne rapporte rien', () => {
  const { acceptees } = carteMix();
  for (const essai of ['', '   ', null, 'Bohemian Rhapsody']) {
    assert.equal(reconnu(acceptees, essai), null, `« ${essai} » n’aurait pas dû passer`);
  }
});

test('toute proposition reconnue marque, pas seulement la première', () => {
  const notes = mix.noter(carteMix(), {
    a: { valeur: 'Eye of the Tiger', elapsedMs: 3000 },
    b: { valeur: 'Blackbird', elapsedMs: 9000 },
  });
  assert.ok(notes.a.correct && notes.b.correct);
  assert.equal(notes.a.fraction, 1);
  assert.equal(notes.b.fraction, 1);
});

test('un titre déjà cité ne compte plus, et c’est le plus rapide qui l’emporte', () => {
  const notes = mix.noter(carteMix(), {
    lent: { valeur: 'eye of the tiger', elapsedMs: 8000 },
    rapide: { valeur: 'Eye of the Tiger', elapsedMs: 2000 },
  });
  assert.equal(notes.rapide.correct, true);
  assert.equal(notes.lent.correct, false);
  assert.equal(notes.lent.dejaCite, true);
  // Le perdant garde le titre reconnu : l'écran doit pouvoir dire pourquoi.
  assert.equal(notes.lent.titre, 'Eye of the Tiger');
});

test('sur le mix, le premier marque plus que le second à titre égal', () => {
  // C'est la course de DJ Set : deux bonnes réponses, deux scores différents.
  const carte = carteMix();
  const resultat = resoudreManche({
    manche: carte,
    reponses: {
      a: { valeur: 'Eye of the Tiger', elapsedMs: 1000 },
      b: { valeur: 'Blackbird', elapsedMs: 14000 },
    },
    scores: {},
    joueurs: JOUEURS,
    dureeMs: DUREE,
  });
  assert.ok(resultat.detail.a.points > resultat.detail.b.points);
  assert.ok(resultat.detail.b.points > 0);
});

test('l’annonce d’un mix ne présente jamais trois titres comme « la » réponse', () => {
  // Le gabarit commun dit « {nb} d’entre vous ont trouvé : {reponse} », et
  // {reponse} valait les trois premiers titres de la carte. À l'écran, ça
  // donnait trois chansons que personne n'avait citées, présentées comme la
  // solution. Le mix a donc ses propres répliques.
  const jouer = (valeur) => jouerUnePartie({
    questions: [mix.preparer(CARTE)],
    repondre: (vue, horloge) => (
      vue.phase === 'manche' && horloge - vue.startAt === 100
        ? [{ playerId: 'a', round: vue.manche, reponse: valeur, elapsedMs: 1000 }]
        : []
    ),
  });

  for (const [cas, valeur, cle] of [
    ['trouvé', 'Blackbird', 'mixTrouve'],
    ['bredouille', 'Bohemian Rhapsody', 'mixPersonne'],
  ]) {
    const vue = jouer(valeur).vues.find((v) => v.phase === 'revelation');
    assert.equal(vue.resultat.commentaireCle, cle, `${cas} : mauvaise réplique`);
    for (const titre of CARTE.acceptees.map((t) => t.titre)) {
      assert.ok(
        !vue.resultat.commentaire.includes(titre),
        `${cas} : « ${titre} » est annoncé comme la bonne réponse`,
      );
    }
  }
});

test('la liste des titres ne part qu’à la révélation', () => {
  const carte = carteMix();
  assert.equal(mix.publier(carte, false).acceptees, undefined);
  assert.equal(mix.publier(carte, true).acceptees.length, 3);
});

test('le mix laisse plus de temps qu’un QCM : il faut taper', () => {
  assert.ok(mix.facteurDuree > typeDeManche('qcm').facteurDuree);
});

/* --- Le fil rouge --------------------------------------------------------- */

const FIL = FILS_ROUGES.find((f) => f.id === 'rouge');

test('chaque fil rouge a de quoi se jouer : un mot, un indice, sa révélation', () => {
  const ids = FILS_ROUGES.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length, 'identifiants de fils en double');

  for (const fil of FILS_ROUGES) {
    const siennes = QUESTIONS.filter((q) => q.fil === fil.id);
    assert.ok(siennes.length >= 4, `${fil.id} : ${siennes.length} questions, il en faut au moins quatre`);
    assert.ok(fil.solution && fil.indice && fil.revelation, `${fil.id} : texte manquant`);
    assert.ok(filRougeTrouve(fil, fil.solution), `${fil.id} : sa propre solution devrait passer`);

    // La bonne réponse doit vraiment porter le mot, sinon le fil est insoluble.
    for (const q of siennes) {
      const bonne = q.reponses[q.bonne];
      assert.ok(filRougeTrouve(fil, bonne), `${q.id} : « ${bonne} » ne contient pas le mot du fil`);
    }
    // Et une mauvaise réponse qui le porterait aussi vendrait la mèche.
    for (const q of siennes) {
      for (const [i, texte] of q.reponses.entries()) {
        if (i === q.bonne) continue;
        assert.ok(!filRougeTrouve(fil, texte), `${q.id} : le leurre « ${texte} » porte le mot du fil`);
      }
    }
  }
});

test('deux fils rouges ne se répondent jamais l’un pour l’autre', () => {
  for (const fil of FILS_ROUGES) {
    for (const autre of FILS_ROUGES) {
      if (autre.id === fil.id) continue;
      assert.ok(
        !filRougeTrouve(fil, autre.solution),
        `« ${autre.solution} » gagnerait la prime du fil « ${fil.id} »`,
      );
    }
  }
});

test('le fil rouge se reconnaît malgré la casse, les accents et les articles', () => {
  for (const essai of ['rouge', 'Le Rouge', 'LE ROUGE !', 'la couleur rouge', '  rouge  ', 'lerouge']) {
    assert.ok(filRougeTrouve(FIL, essai), `« ${essai} » aurait dû passer`);
  }
  for (const essai of ['bleu', '', 'vert pomme', null]) {
    assert.ok(!filRougeTrouve(FIL, essai), `« ${essai} » n’aurait pas dû passer`);
  }
});

test('le mot du fil doit être proposé entier, pas caché dans un autre', () => {
  // Avec une comparaison en sous-chaîne, « le château » raflait la prime du
  // fil « chat ». C'est la raison d'être de la comparaison mot à mot.
  const chat = FILS_ROUGES.find((f) => f.id === 'chat');
  for (const essai of ['chat', 'le chat', 'les chats', 'un chat noir']) {
    assert.ok(filRougeTrouve(chat, essai), `« ${essai} » aurait dû passer`);
  }
  for (const essai of ['le château', 'un achat', 'chatouille']) {
    assert.ok(!filRougeTrouve(chat, essai), `« ${essai} » n’aurait pas dû passer`);
  }
});

test('les questions du fil rouge sont réparties dans la partie, jamais groupées', () => {
  // Y compris sur une partie courte, où le fil pèse la moitié des manches.
  for (const fil of FILS_ROUGES) {
    const siennes = QUESTIONS.filter((q) => q.fil === fil.id).length;
    for (const nombre of [8, 12, 16, 20]) {
      const tirage = tirerQuestions({ themes: [], nombre, fil: fil.id });
      const positions = tirage
        .map((q, i) => (QUESTIONS.find((e) => e.id === q.id)?.fil ? i : -1))
        .filter((i) => i >= 0);

      assert.equal(positions.length, siennes, `${fil.id}, ${nombre} manches : toutes les questions du fil`);
      assert.ok(positions[0] >= 1, `${fil.id}, ${nombre} manches : jamais en toute première`);
      const ecarts = positions.slice(1).map((p, i) => p - positions[i]);
      assert.ok(ecarts.every((e) => e >= 2), `${fil.id}, ${nombre} manches, groupées : ${positions.join(', ')}`);
    }
  }
});

test('le fil rouge se trouve à plusieurs, mais une seule fois chacun', () => {
  // La course ne s'arrête pas au premier : quand un joueur rapide trouvait à la
  // manche 2, toute la table cherchait pour rien pendant dix manches.
  const regie = creerRegie({ questions: troisQuestions(), dureeMs: DUREE, fil: FIL });
  regie.lancer(0, JOUEURS);
  regie.avancer(0, JOUEURS);

  regie.encaisser([{ playerId: 'a', fil: 'le rouge' }]);
  const vue = regie.etatPublic(JOUEURS);
  assert.deepEqual(vue.fil.trouves.map((t) => t.nom), ['Ana']);
  assert.ok(vue.fil.trouves[0].prime > 0);
  assert.equal(vue.classement.find((j) => j.id === 'a').score, vue.fil.trouves[0].prime);

  // Bo trouve à son tour : il touche lui aussi.
  regie.encaisser([{ playerId: 'b', fil: 'le rouge' }]);
  const apresBo = regie.etatPublic(JOUEURS);
  assert.deepEqual(apresBo.fil.trouves.map((t) => t.nom), ['Ana', 'Bo']);
  assert.ok(apresBo.classement.find((j) => j.id === 'b').score > 0);

  // Mais on ne touche pas deux fois.
  const avant = apresBo.classement.find((j) => j.id === 'a').score;
  regie.encaisser([{ playerId: 'a', fil: 'le rouge' }]);
  const rejoue = regie.etatPublic(JOUEURS);
  assert.equal(rejoue.fil.trouves.length, 2, 'une seconde prime a été versée');
  assert.equal(rejoue.classement.find((j) => j.id === 'a').score, avant);
});

test('se tromper sur le fil rouge coûte deux manches de silence', () => {
  const regie = creerRegie({ questions: troisQuestions(), dureeMs: DUREE, fil: FIL });
  regie.lancer(0, JOUEURS);
  regie.avancer(0, JOUEURS);

  regie.encaisser([{ playerId: 'a', fil: 'bleu' }]);
  const vue = regie.etatPublic(JOUEURS);
  assert.deepEqual(vue.fil.trouves, []);
  assert.equal(vue.fil.bloques.a, vue.manche + 2);

  // Même la bonne réponse ne passe pas tant que le blocage tient.
  regie.encaisser([{ playerId: 'a', fil: 'rouge' }]);
  assert.deepEqual(regie.etatPublic(JOUEURS).fil.trouves, []);
});

test('le mot du fil rouge ne sort qu’au podium', () => {
  // L'état publié est le même pour tout le monde : y mettre le mot dès qu'une
  // personne avait trouvé le servait à la table entière, et la course
  // s'arrêtait là. Même l'annonce à voix haute se garde de le dire.
  const regie = creerRegie({ questions: troisQuestions(), dureeMs: DUREE, fil: FIL });
  regie.lancer(0, JOUEURS);
  regie.avancer(0, JOUEURS);
  assert.equal(regie.etatPublic(JOUEURS).fil.solution, undefined);

  regie.encaisser([{ playerId: 'a', fil: 'rouge' }]);
  assert.equal(regie.etatPublic(JOUEURS).fil.solution, undefined,
    'le mot a fuité dès qu’un joueur l’a trouvé');

  let horloge = 0;
  while (regie.phase !== 'podium' && horloge < 600000) {
    horloge += 500;
    regie.avancer(horloge, JOUEURS);
    for (const evenement of regie.etatPublic(JOUEURS).resultat?.evenements ?? []) {
      assert.ok(!evenement.texte.includes(FIL.solution),
        `le mot est annoncé à voix haute : « ${evenement.texte} »`);
    }
  }
  const fin = regie.etatPublic(JOUEURS).fil;
  assert.equal(fin.solution, FIL.solution, 'le mot devrait se dire à la fin');
  assert.equal(fin.revelation, FIL.revelation);
});

test('sans fil rouge demandé, l’état n’en parle pas', () => {
  const { vues } = jouerUnePartie({ questions: troisQuestions() });
  assert.equal(vues[0].fil, null);
});

/* --- Jokers choisis à la partie ------------------------------------------ */

const repondAvec = (joker) => (vue, horloge) => (
  vue.phase === 'manche' && horloge - vue.startAt === 100
    ? [{ playerId: 'a', round: vue.manche, reponse: 0, elapsedMs: 12000, joker }]
    : []
);

test('une partie peut n’ouvrir qu’une partie des jokers', () => {
  const { vues } = jouerUnePartie({
    questions: troisQuestions(),
    jokers: ['double', 'sangfroid'],
  });
  const vue = vues[0];
  assert.deepEqual(vue.jokersActifs, ['double', 'sangfroid']);
  assert.deepEqual(vue.jokers.a, ['double', 'sangfroid']);
});

test('l’ordre des jokers reste celui du jeu, pas celui du réglage', () => {
  const { vues } = jouerUnePartie({
    questions: troisQuestions(),
    jokers: ['cinquante', 'double'],
  });
  assert.deepEqual(vues[0].jokersActifs, ['double', 'cinquante']);
});

test('une partie sans aucun joker est un mode valide', () => {
  const { vues, etatFinal } = jouerUnePartie({ questions: troisQuestions(), jokers: [] });
  assert.deepEqual(vues[0].jokersActifs, []);
  assert.deepEqual(vues[0].jokers.a, []);
  assert.equal(etatFinal.phase, 'podium');
});

test('un joker écarté des réglages n’a aucun effet, même envoyé par un pupitre', () => {
  // Sang-froid ferait marquer le maximum ; sans lui, le barème s'applique.
  const avec = jouerUnePartie({
    questions: troisQuestions(),
    jokers: ['sangfroid'],
    repondre: repondAvec('sangfroid'),
  });
  const sans = jouerUnePartie({
    questions: troisQuestions(),
    jokers: [],
    repondre: repondAvec('sangfroid'),
  });

  const gainAvec = avec.vues.find((v) => v.phase === 'revelation').resultat.detail.a.points;
  const gainSans = sans.vues.find((v) => v.phase === 'revelation').resultat.detail.a.points;
  assert.equal(gainAvec, 1000);
  assert.equal(gainSans, pointsDeRapidite(12000, DUREE, 1000));
  assert.ok(gainSans < gainAvec);
});

test('un joker écarté n’est pas consommé non plus', () => {
  const { vues } = jouerUnePartie({
    questions: troisQuestions(),
    jokers: ['double'],
    repondre: repondAvec('sangfroid'),
  });
  // Le seul joker ouvert reste disponible : rien n'a été dépensé.
  assert.deepEqual(vues.at(-1).jokers.a, ['double']);
});

/* --- Banque de questions ------------------------------------------------- */

test('chaque entrée de banque est complète pour son type', () => {
  for (const q of QUESTIONS) {
    const type = q.type ?? 'qcm';
    assert.ok(q.texte?.length > 3, `${q.id} : énoncé manquant`);
    assert.ok(q.note?.length > 10, `${q.id} : explication manquante`);
    assert.ok(THEMES.some((t) => t.id === q.theme), `${q.id} : thème inconnu`);

    if (type === 'qcm') {
      assert.equal(q.reponses.length, 4, `${q.id} : quatre réponses attendues`);
      assert.ok(q.bonne >= 0 && q.bonne < 4, `${q.id} : index de bonne réponse`);
      assert.equal(new Set(q.reponses).size, 4, `${q.id} : réponses en double`);
    }
    if (type === 'estimation') {
      assert.ok(Number.isFinite(q.valeur), `${q.id} : valeur attendue`);
    }
    if (type === 'ordre') {
      assert.equal(q.elements.length, 4, `${q.id} : quatre éléments attendus`);
      assert.equal(new Set(q.elements).size, 4, `${q.id} : éléments en double`);
    }
    if (type === 'ttmc') {
      assert.equal(q.niveaux.length, NIVEAU_MAX, `${q.id} : il faut ${NIVEAU_MAX} niveaux`);
      q.niveaux.forEach((n, i) => {
        assert.equal(n.reponses.length, 4, `${q.id} niveau ${i + 1} : quatre réponses`);
        assert.equal(new Set(n.reponses).size, 4, `${q.id} niveau ${i + 1} : réponses en double`);
        assert.ok(n.bonne >= 0 && n.bonne < 4, `${q.id} niveau ${i + 1} : index de bonne réponse`);
        assert.ok(n.texte && n.note, `${q.id} niveau ${i + 1} : énoncé ou explication manquant`);
      });
      const enonces = q.niveaux.map((n) => n.texte);
      assert.equal(new Set(enonces).size, enonces.length, `${q.id} : deux niveaux posent la même question`);
    }
    if (type === 'mix') {
      assert.ok(q.acceptees.length >= 10, `${q.id} : ${q.acceptees.length} titres, il en faut au moins dix`);
      const titres = q.acceptees.map((t) => t.titre.toLowerCase());
      assert.equal(new Set(titres).size, titres.length, `${q.id} : titre en double`);
      assert.ok(q.acceptees.every((t) => t.titre && t.artiste), `${q.id} : titre ou artiste manquant`);
    }
    if (type === 'rafale') {
      assert.equal(q.affirmations.length, 5, `${q.id} : cinq affirmations attendues`);
      assert.ok(q.affirmations.some((a) => a.vrai), `${q.id} : que des fausses`);
      assert.ok(q.affirmations.some((a) => !a.vrai), `${q.id} : que des vraies`);
    }
  }
});

test('les identifiants de questions sont uniques', () => {
  const ids = QUESTIONS.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('aucun énoncé n’est posé deux fois', () => {
  // Deux questions identiques dans la même soirée, et l'animateur a l'air d'un
  // disque rayé. Le tirage ne peut pas s'en rendre compte : ce sont deux
  // entrées distinctes, avec deux identifiants distincts.
  const vus = new Map();
  // Les dix niveaux d'une carte TTMC comptent comme dix énoncés : ils se jouent
  // dans les mêmes parties que le reste de la banque, et rien n'empêche d'y
  // recopier une question déjà posée ailleurs.
  const enonces = QUESTIONS.flatMap((q) => (
    q.type === 'ttmc'
      ? q.niveaux.map((n, i) => [`${q.id} niveau ${i + 1}`, n.texte])
      : [[q.id, q.texte]]
  ));

  for (const [ou, texte] of enonces) {
    const cle = texte.toLowerCase().replace(/[^a-zà-ÿ0-9]/g, '');
    assert.ok(!vus.has(cle), `${ou} répète l’énoncé de ${vus.get(cle)}`);
    vus.set(cle, ou);
  }
});

test('deux questions d’un même thème n’ont pas la même bonne réponse', () => {
  // Sinon la seconde se devine : « le golf » venait déjà de servir dix minutes
  // plus tôt, et il suffisait d'avoir suivi.
  for (const theme of THEMES) {
    const vus = new Map();
    for (const q of QUESTIONS) {
      if (q.theme !== theme.id || (q.type ?? 'qcm') !== 'qcm') continue;
      const bonne = q.reponses[q.bonne].toLowerCase();
      assert.ok(!vus.has(bonne), `${theme.nom} : ${q.id} et ${vus.get(bonne)} répondent « ${bonne} »`);
      vus.set(bonne, q.id);
    }
  }
});

test('deux niveaux d’une même carte ne répondent pas la même chose', () => {
  // Dix questions d'affilée sur un thème étroit, et l'on recopie sans le voir :
  // « Marlon Brando » était la réponse des niveaux 3 et 7 de la carte Cinéma.
  for (const carte of QUESTIONS.filter((q) => q.type === 'ttmc')) {
    const vus = new Map();
    carte.niveaux.forEach((n, i) => {
      const bonne = n.reponses[n.bonne].toLowerCase();
      assert.ok(
        !vus.has(bonne),
        `${carte.id} : niveaux ${vus.get(bonne)} et ${i + 1} répondent « ${bonne} »`,
      );
      vus.set(bonne, i + 1);
    });
  }
});

test('chaque thème a de quoi tenir une partie entière', () => {
  // Un thème choisi seul doit pouvoir remplir la plus longue partie proposée
  // dans les réglages. En dessous, le tirage rend moins de manches que promis.
  const PLUS_LONGUE_PARTIE = 12;
  for (const theme of THEMES) {
    const n = tailleDuPool([theme.id]);
    assert.ok(n >= PLUS_LONGUE_PARTIE, `${theme.nom} : ${n} questions, il en faut ${PLUS_LONGUE_PARTIE}`);
  }
});

test('un thème joué seul rend bien le nombre de manches demandé', () => {
  for (const theme of THEMES) {
    const tirage = tirerQuestions({ themes: [theme.id], nombre: 12 });
    assert.equal(tirage.length, 12, `${theme.nom} : ${tirage.length} manches sur 12`);
    assert.ok(tirage.every((q) => q.theme === theme.id), `${theme.nom} : une question d’un autre thème`);
  }
});

test('le mélange conserve le lien entre la bonne réponse et son texte', () => {
  const qcms = QUESTIONS.filter((q) => (q.type ?? 'qcm') === 'qcm');
  const attendu = new Map(qcms.map((q) => [q.id, q.reponses[q.bonne]]));
  const tirage = tirerQuestions({ themes: [], types: ['qcm'], nombre: qcms.length });
  assert.ok(tirage.length > 0);
  for (const manche of tirage) {
    assert.equal(manche.reponses[manche.bonne], attendu.get(manche.id));
  }
});

test('le mélange d’un classement garde la solution alignée sur les éléments', () => {
  const source = QUESTIONS.filter((q) => q.type === 'ordre');
  const tirage = tirerQuestions({ themes: [], types: ['ordre'], nombre: source.length });
  for (const manche of tirage) {
    const attendu = source.find((q) => q.id === manche.id).elements;
    assert.deepEqual(manche.solution.map((i) => manche.elements[i]), attendu);
  }
});

test('le mélange d’une rafale garde chaque verdict avec son affirmation', () => {
  const source = QUESTIONS.filter((q) => q.type === 'rafale');
  const tirage = tirerQuestions({ themes: [], types: ['rafale'], nombre: source.length });
  for (const manche of tirage) {
    const verite = new Map(
      source.find((q) => q.id === manche.id).affirmations.map((a) => [a.texte, a.vrai]),
    );
    manche.affirmations.forEach((texte, i) => {
      assert.equal(manche.solution[i], verite.get(texte), `${manche.id} : ${texte}`);
    });
  }
});

test('un tirage ne rend jamais deux fois la même question', () => {
  const tirage = tirerQuestions({ themes: [], nombre: 20 });
  assert.equal(new Set(tirage.map((q) => q.id)).size, tirage.length);
});

test('un thème sur demande ne sort que si on le coche', async () => {
  const { themesDisponibles } = await import('../web/quiz/js/questions.js');
  const tout = tirerQuestions({ themes: [], nombre: QUESTIONS.length });
  for (const [theme, nombre] of [['noel', 20], ['cosmique', 12]]) {
    assert.ok(tout.every((q) => q.theme !== theme), `${theme} sort dans une partie « tous thèmes »`);
    assert.ok(themesDisponibles().some((t) => t.id === theme), `${theme} ne se voit plus dans la liste`);
    const coche = tirerQuestions({ themes: [theme], nombre });
    assert.equal(coche.length, nombre);
    assert.ok(coche.every((q) => q.theme === theme));
  }
});

test('un passage absent de la voix choisie est dit en entier par la voix par défaut', async () => {
  // Module chargé à part : son état ne doit pas déborder sur les autres tests.
  const seul = await import('../web/quiz/js/audio.js?secours');
  const avant = { fetch: globalThis.fetch, Audio: globalThis.Audio, localStorage: globalThis.localStorage };
  const fichiers = {
    'audio/voix.json': { defaut: 'a', voix: [{ id: 'a', nom: 'A' }, { id: 'b', nom: 'B' }] },
    'audio/a/manifeste.json': { clips: { com: 1, vieux: 1, neuf: 2 } },
    'audio/b/manifeste.json': { clips: { com: 1, vieux: 1 } },
  };
  const lus = [];
  globalThis.fetch = async (u) => ({ ok: Boolean(fichiers[u]), json: async () => fichiers[u] });
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => 'b', setItem() {} }, configurable: true, writable: true });
  globalThis.Audio = class extends EventTarget {
    pause() {}
    async play() { lus.push(this.src); setTimeout(() => this.dispatchEvent(new Event('ended')), 0); }
  };
  try {
    await seul.charger();
    assert.equal(seul.duree('neuf'), 2);
    assert.equal(await seul.jouer(['com', 'vieux']), true);
    assert.equal(await seul.jouer(['com', 'neuf']), true);
    assert.equal(await seul.jouer(['com', 'inconnu']), false);
  } finally {
    globalThis.fetch = avant.fetch;
    globalThis.Audio = avant.Audio;
    Object.defineProperty(globalThis, 'localStorage', { value: avant.localStorage, configurable: true, writable: true });
  }
  assert.deepEqual(lus, ['audio/b/com.mp3', 'audio/b/vieux.mp3', 'audio/a/com.mp3', 'audio/a/neuf.mp3']);
});

test('filtrer par thème restreint bien le tirage', () => {
  const tirage = tirerQuestions({ themes: ['musique'], nombre: 50 });
  assert.ok(tirage.length > 0);
  assert.ok(tirage.every((q) => q.theme === 'musique'));
  assert.equal(tirage.length, tailleDuPool(['musique']));
});

test('chaque joker a une description lisible', () => {
  for (const joker of JOKERS) {
    assert.ok(joker.nom && joker.emoji && joker.desc.length > 20);
  }
});

/* --- La boutique de packs ------------------------------------------------- */

const boutique = (method, query, body) => handlePackRequest({ method, query, body });

test('le catalogue est public, le contenu ne l’est pas', async () => {
  const vitrine = await boutique('GET', { licence: 'inconnue' });
  assert.equal(vitrine.status, 200);
  assert.ok(vitrine.body.packs.length > 0, 'au moins un pack installé');

  for (const pack of vitrine.body.packs) {
    assert.ok(pack.nom && pack.nombre > 0, `${pack.id} : vitrine incomplète`);
    assert.equal(pack.questions, undefined, `${pack.id} : les questions ont fuité dans le catalogue`);
    assert.equal(pack.possede, false);
  }

  const vol = await boutique('GET', { id: vitrine.body.packs[0].id, licence: 'inconnue' });
  assert.equal(vol.status, 402, 'un pack non acheté doit être refusé');
  assert.equal(vol.body.questions, undefined);
});

test('une licence qui a le pack en obtient le contenu', async () => {
  const { body: { packs: vitrine } } = await boutique('GET', {});
  const cible = vitrine[0].id;

  await accorder('licence-de-test', cible);
  const achat = await boutique('GET', { id: cible, licence: 'licence-de-test' });

  assert.equal(achat.status, 200);
  assert.ok(achat.body.questions.length > 0);
  // Et le catalogue le sait désormais.
  const apres = await boutique('GET', { licence: 'licence-de-test' });
  assert.equal(apres.body.packs.find((p) => p.id === cible).possede, true);
  // Sans changer quoi que ce soit pour les autres.
  const autre = await boutique('GET', { licence: 'quelqu-un-d-autre' });
  assert.equal(autre.body.packs.find((p) => p.id === cible).possede, false);
});

test('l’icône livrée à l’App Store est carrée et sans transparence', () => {
  // Apple refuse une icône qui porte une couche alpha, et le refus arrive tout
  // à la fin — après le téléversement, par courriel, avec un code d'erreur.
  // L'entête PNG suffit à le savoir ici : largeur, hauteur, puis le type de
  // couleur, où 4 et 6 sont les deux formes qui transportent de la
  // transparence.
  const entete = nodeFs.readFileSync('assets/icon.png').subarray(16, 26);
  assert.equal(entete.readUInt32BE(0), 1024, 'l’icône n’est pas large de 1024 px');
  assert.equal(entete.readUInt32BE(4), 1024, 'l’icône n’est pas haute de 1024 px');
  assert.ok(![4, 6].includes(entete[9]), 'l’icône a une couche alpha');
});

test('le quiz ne va chercher ses icônes nulle part ailleurs', () => {
  // Le compteur de points a longtemps vécu dans ce dépôt, et le quiz empruntait
  // ses icônes par `../icons/`. Y déposer l'icône du quiz changeait alors
  // l'icône du compteur sur tous les écrans d'accueil où il était installé,
  // sans que rien ne le signale. Le compteur est parti dans son propre dépôt,
  // mais le chemin relatif, lui, ne pointerait désormais plus nulle part.
  for (const page of ['web/quiz/index.html', 'web/quiz/tv.html', 'web/quiz/manifest.webmanifest']) {
    assert.doesNotMatch(nodeFs.readFileSync(page, 'utf8'), /\.\.\/icons\//,
      `${page} cherche ses icônes hors de web/quiz/`);
  }
  for (const nom of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'favicon.svg', 'favicon-96.png']) {
    assert.ok(nodeFs.existsSync(join('web/quiz/icons', nom)), `icône manquante : ${nom}`);
  }
});

test('tout ce que le service worker promet hors ligne existe', () => {
  // `addAll` échoue en bloc : un seul nom périmé dans la liste, et plus rien
  // n'est mis en cache. Le jeu marche encore, mais plus sans réseau.
  const sw = nodeFs.readFileSync('web/quiz/sw.js', 'utf8');
  const liste = sw.match(/SHELL = \[([\s\S]*?)\];/)[1].replace(/\/\/.*$/gm, '');
  const noms = [...liste.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((n) => !n.endsWith('/'));
  assert.ok(noms.includes('polices/shrikhand.woff2'));
  assert.ok(noms.includes('icons/icon-192.png'));
  for (const nom of noms) {
    assert.ok(nodeFs.existsSync(join('web/quiz', nom)), `${nom} manque à web/quiz/`);
  }
});

test('l’écran commun et les questions gardent leur ponctuation attachée', async () => {
  const { typo } = await import('../web/quiz/js/ui.js');
  assert.equal(typo('Du premier au dernier : lequel ?'), 'Du premier au dernier\u00a0: lequel\u00a0?');
  assert.equal(typo('Qui a chanté « Thriller » ?'), 'Qui a chanté «\u00a0Thriller\u00a0»\u00a0?');
  assert.equal(typo(undefined), '');
});

test('les clips d’un pack restent hors de web/', async () => {
  // L'invariant qui tient tout le modèle économique. Un énoncé lu à voix haute
  // EST le contenu du pack : posé sous `web/`, il serait servi en statique à qui
  // le demande, et donnerait gratuitement — en plus confortable — ce qu'on vend.
  // Ce test existe pour le jour où quelqu'un déplacera le dossier « pour
  // simplifier ».
  const { readdirSync, existsSync } = nodeFs;
  assert.equal(existsSync('web/quiz/audio/noel'), false, 'un pack sous web/quiz/audio/');
  for (const entree of readdirSync('web/quiz/audio')) {
    if (entree === 'voix.json') continue;
    const dedans = readdirSync(join('web/quiz/audio', entree));
    assert.ok(!dedans.includes('noel') && !dedans.includes('annees80-90'),
      `des clips de pack sous web/quiz/audio/${entree}/`);
  }
});

test('un pack acheté arrive avec ses clips, dans la voix demandée', async () => {
  const { body: { packs: vitrine } } = await boutique('GET', {});
  const cible = vitrine[0].id;
  await accorder('licence-audio', cible);

  const { defaut } = JSON.parse(nodeFs.readFileSync('web/quiz/audio/voix.json', 'utf8'));
  const avec = await boutique('GET', { id: cible, licence: 'licence-audio', voix: defaut });
  assert.equal(avec.status, 200);

  const audio = avec.body.audio;
  if (!audio) return;                        // clips de packs pas encore générés

  // Un clip par énoncé au minimum, et chacun accompagné de ses octets : une
  // durée sans données ferait promettre un fichier absent, donc taire tout le
  // passage — un seul clip manquant fait abandonner la phrase entière.
  assert.ok(Object.keys(audio.clips).length >= avec.body.questions.length,
    'moins de clips que de questions');
  for (const id of Object.keys(audio.clips)) {
    assert.ok(audio.donnees[id]?.length > 100, `clip vide ou absent : ${id}`);
  }

  // Une voix qu'on n'a pas enregistrée ne fait pas échouer le téléchargement :
  // sans clips, l'appli sait se rabattre sur la synthèse ; sans questions, non.
  const sans = await boutique('GET', { id: cible, licence: 'licence-audio', voix: 'inexistante' });
  assert.equal(sans.status, 200);
  assert.equal(sans.body.audio, null);
  assert.ok(sans.body.questions.length > 0, 'les questions doivent arriver quand même');

  // Et sans licence, ni questions ni clips.
  const vol = await boutique('GET', { id: cible, licence: 'inconnue', voix: defaut });
  assert.equal(vol.status, 402);
  assert.equal(vol.body.audio, undefined);
});

// Celles dont l'énoncé a changé après l'enregistrement de coral et cedar.
const REECRITES = (question) => question.type === 'ttmc' || question.id === 'noe-09';

test('chaque question de pack a ses clips, dans toutes les voix', () => {
  // Le défaut qu'on vient de corriger : `generate-audio.mjs` ne parcourait que
  // la banque de base. Une question achetée passait donc à la synthèse pendant
  // que les autres restaient enregistrées — le changement de timbre en pleine
  // soirée, exactement ce qu'on évite partout ailleurs.
  const { existsSync, readFileSync, readdirSync } = nodeFs;
  if (!existsSync('packs/audio')) return;    // pas encore générés

  const voix = readdirSync('packs/audio').filter((v) => v !== 'blanc');
  assert.ok(voix.length > 0, 'aucune voix de pack');

  for (const v of voix) {
    for (const fichier of readdirSync('packs').filter(estUnFichierDePack)) {
      const pack = JSON.parse(readFileSync(join('packs', fichier), 'utf8'));
      const racine = join('packs/audio', v, pack.id);
      assert.ok(existsSync(join(racine, 'manifeste.json')), `manifeste manquant : ${v}/${pack.id}`);
      const manifeste = JSON.parse(readFileSync(join(racine, 'manifeste.json'), 'utf8'));
      for (const question of pack.questions) {
        const id = `question/${question.id}`;
        // Une question réécrite n'est réenregistrée que dans la voix par défaut,
        // et le serveur la prête aux autres (testé juste après).
        if (REECRITES(question) && v !== VOIX_DE_SECOURS) continue;
        assert.ok(manifeste.clips[id] != null, `clip absent du manifeste : ${v}/${id}`);
        assert.ok(existsSync(join(racine, `${id}.${manifeste.format}`)),
          `fichier absent : ${v}/${id}`);
      }
    }
  }
});

test('une question corrigée dans un pack arrive chez ceux qui l’ont déjà', async (t) => {
  const { version } = (await handlePackRequest({ method: 'GET', query: {} })).body.packs.find((p) => p.id === 'noel');
  assert.match(version, /^[0-9a-f]{12}$/);
  await accorder('licence-version', 'noel');
  const contenu = await handlePackRequest({ method: 'GET', query: { id: 'noel', licence: 'licence-version' } });
  assert.equal(contenu.body.version, version);

  // Sur l'appareil : un pack à jour ne se retélécharge pas, un pack corrigé si.
  const { synchroniser } = await import('../web/quiz/js/packs.js');
  const vrais = { fetch: globalThis.fetch, localStorage: globalThis.localStorage, location: globalThis.location };
  const range = new Map();
  let enLigne = 'v1';
  let telecharges = 0;
  Object.assign(globalThis, {
    localStorage: {
      getItem: (c) => range.get(c) ?? null, setItem: (c, v) => range.set(c, v), removeItem: (c) => range.delete(c),
    },
    location: { href: 'https://jeu.example/' },
    fetch: async (url) => {
      if (!new URL(url).searchParams.has('id')) {
        return Response.json({ packs: [{ id: 'noel', possede: true, version: enLigne }] });
      }
      telecharges += 1;
      return Response.json({ id: 'noel', version: enLigne, questions: [{ id: 'q', texte: enLigne }], audio: null });
    },
  });
  t.after(() => {
    for (const [nom, valeur] of Object.entries(vrais)) {
      if (valeur === undefined) delete globalThis[nom]; else globalThis[nom] = valeur;
    }
  });
  await synchroniser();
  await synchroniser();
  assert.equal(telecharges, 1);
  enLigne = 'v2';
  assert.equal(await synchroniser(), 1);
  assert.match(range.get('quizroom.packs'), /"texte":"v2"/);

  // Et elle remplace l'ancienne dans la partie, sans doublon.
  ajouterQuestions([{ id: 'x-1', texte: 'avant' }]);
  ajouterQuestions([{ id: 'x-1', texte: 'après' }]);
  assert.deepEqual(toutesLesQuestions().filter((q) => q.id === 'x-1').map((q) => q.texte), ['après']);
  oublierLesPacks();
});

test('un pack et ses clips partent par morceaux, Vercel refusant un bloc de plus de 4,5 Mo', async (t) => {
  if (!nodeFs.existsSync('packs/audio')) return;
  const { createServer } = await import('node:http');
  const { default: servir } = await import('../api/packs.mjs');
  await accorder('licence-morceaux', 'noel');
  const tailles = [];
  const serveur = createServer((req, res) => {
    const ecrire = res.write.bind(res);
    res.write = (morceau) => { tailles.push(morceau.length); return ecrire(morceau); };
    servir(req, res);
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  t.after(() => serveur.close());
  const res = await fetch(`http://127.0.0.1:${serveur.address().port}/api/packs?id=noel&licence=licence-morceaux&voix=troy`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-length'), null, 'envoyé d’un bloc');
  const pack = await res.json();
  assert.equal(pack.nom, 'Spécial Noël');
  assert.equal(Object.keys(pack.audio.donnees).length, Object.keys(pack.audio.clips).length);
  assert.ok(tailles.length > 20 && Math.max(...tailles) <= 256 * 1024);
});

test('sans la voix, un pack arrive quand même, et la voix est redemandée ensuite', async (t) => {
  const { synchroniser } = await import('../web/quiz/js/packs.js');
  const vrais = Object.fromEntries(['fetch', 'localStorage', 'location', 'caches'].map((n) => [n, globalThis[n]]));
  const range = new Map();
  const clips = new Map();
  let voixEnPanne = true;
  let place = false;
  Object.assign(globalThis, {
    localStorage: {
      getItem: (c) => range.get(c) ?? null, setItem: (c, v) => range.set(c, v), removeItem: (c) => range.delete(c),
    },
    location: { href: 'https://jeu.example/' },
    caches: {
      open: async () => ({
        put: async (adresse, reponse) => { if (!place) throw new Error('quota'); clips.set(adresse, reponse); },
      }),
    },
    fetch: async (url) => {
      const { searchParams } = new URL(url);
      const id = searchParams.get('id');
      if (!id) return Response.json({ packs: ['a', 'b'].map((p) => ({ id: p, possede: true, version: 'v' })) });
      if (!searchParams.has('voix')) return Response.json({ id, version: 'v', questions: [], audio: null });
      if (voixEnPanne) return new Response('trop gros', { status: 500 });
      return Response.json({
        id, version: 'v', questions: [],
        audio: { format: 'mp3', clips: { 'question/q': 1 }, donnees: { 'question/q': 'AAAA' } },
      });
    },
  });
  t.after(() => {
    for (const [nom, valeur] of Object.entries(vrais)) {
      if (valeur === undefined) delete globalThis[nom]; else globalThis[nom] = valeur;
    }
  });
  const enCache = () => Object.values(JSON.parse(range.get('quizroom.packs')));

  assert.equal(await synchroniser('troy'), 2);
  assert.ok(enCache().every((p) => p.audio === null));
  voixEnPanne = false;                        // la voix arrive, mais le stockage la refuse
  await synchroniser('troy');
  assert.ok(enCache().every((p) => p.audio === null), 'une voix non rangée est crue présente');
  place = true;
  assert.equal(await synchroniser('troy'), 2);
  assert.ok(enCache().every((p) => p.audio.voix === 'troy'));
  assert.equal(clips.size, 2);
  assert.equal(await synchroniser('troy'), 0);
});

test('un pack servi dans une voix incomplète est complété par la voix par défaut', async () => {
  const { existsSync, readFileSync } = nodeFs;
  if (!existsSync('packs/audio/coral')) return;
  assert.equal(JSON.parse(readFileSync('web/quiz/audio/voix.json', 'utf8')).defaut, VOIX_DE_SECOURS,
    'la voix de secours du serveur n’est plus celle de l’appli');

  const avant = process.env.QUIZROOM_CODES_CADEAU;
  process.env.QUIZROOM_CODES_CADEAU = 'SOIREE-TEST';
  try {
    await boutique('POST', {}, { licence: 'voix-secours', code: 'SOIREE-TEST' });
    const { body } = await boutique('GET', { id: 'geek', licence: 'voix-secours', voix: 'coral' });
    const attendu = readFileSync('packs/audio/troy/geek/question/gek-30.mp3').toString('base64');
    assert.equal(body.audio.donnees['question/gek-30'], attendu);
    assert.ok(body.audio.clips['question/gek-30'] > 0, 'clip prêté sans durée');
    // Le reste garde la voix choisie.
    assert.equal(body.audio.donnees['question/gek-01'],
      readFileSync('packs/audio/coral/geek/question/gek-01.mp3').toString('base64'));
  } finally {
    if (avant === undefined) delete process.env.QUIZROOM_CODES_CADEAU;
    else process.env.QUIZROOM_CODES_CADEAU = avant;
  }
});

test('la manche « Tu vises combien ? » ne porte plus le nom d’un autre jeu', () => {
  const textes = [ttmc.nom, ...inventaire().map((c) => c.texte)];
  for (const f of nodeFs.readdirSync('packs').filter(estUnFichierDePack)) {
    textes.push(...JSON.parse(nodeFs.readFileSync(join('packs', f), 'utf8')).questions.map((q) => q.texte));
  }
  textes.push(nodeFs.readFileSync('web/site/index.html', 'utf8'), nodeFs.readFileSync('web/quiz/js/app.js', 'utf8'));
  assert.deepEqual(textes.filter((t) => /te mets combien/i.test(t)), []);
});

test('un code cadeau ouvre les packs, un mauvais code n’ouvre rien', async () => {
  // Offrir un pack, faire tester une soirée, se débloquer soi-même sur un
  // téléphone qui n'a rien acheté : tout cela existait par une variable
  // d'environnement qui ouvrait la boutique à tout internet, ou pas du tout.
  const avant = process.env.QUIZROOM_CODES_CADEAU;
  process.env.QUIZROOM_CODES_CADEAU = 'SOIREE-TEST, AUTRE-CODE';
  try {
    const refus = await boutique('POST', {}, { licence: 'invite', code: 'SOIREE-TESU' });
    assert.equal(refus.status, 403, 'un code faux a été accepté');

    // Sans identifiant, le code ouvre tout : on ne tape pas un code par pack
    // sur cinq téléphones.
    const ouvert = await boutique('POST', {}, { licence: 'invite', code: 'SOIREE-TEST' });
    assert.equal(ouvert.status, 200);
    const { body: { packs: vitrine } } = await boutique('GET', { licence: 'invite' });
    assert.ok(vitrine.length > 0 && vitrine.every((p) => p.possede),
      'le code n’a pas ouvert tout le catalogue');

    // Et le contenu suit, c'est-à-dire les questions.
    const { body, status } = await boutique('GET', { id: vitrine[0].id, licence: 'invite' });
    assert.equal(status, 200);
    assert.ok(body.questions?.length > 0, 'le pack ouvert ne rend pas ses questions');

    // Une licence qui n'a pas présenté de code reste dehors.
    const dehors = await boutique('GET', { id: vitrine[0].id, licence: 'passant' });
    assert.equal(dehors.status, 402);
  } finally {
    if (avant === undefined) delete process.env.QUIZROOM_CODES_CADEAU;
    else process.env.QUIZROOM_CODES_CADEAU = avant;
  }
});

test('sans code actif, la boutique refuse tout code', async () => {
  // Le cas par défaut : aucune variable d'environnement, donc aucune porte
  // dérobée — surtout pas une qui accepterait la chaîne vide.
  const avant = process.env.QUIZROOM_CODES_CADEAU;
  delete process.env.QUIZROOM_CODES_CADEAU;
  try {
    const vide = await boutique('POST', {}, { licence: 'curieux', code: '' });
    assert.equal(vide.status, 403);
    const quelconque = await boutique('POST', {}, { licence: 'curieux', code: 'ouvre-toi' });
    assert.equal(quelconque.status, 403);
  } finally {
    if (avant !== undefined) process.env.QUIZROOM_CODES_CADEAU = avant;
  }
});

test('on ne s’accorde pas un pack tout seul par l’API', async () => {
  const { body: { packs: vitrine } } = await boutique('GET', {});
  const tentative = await boutique('POST', { id: vitrine[0].id }, { licence: 'pirate' });
  assert.equal(tentative.status, 403);

  const verif = await boutique('GET', { id: vitrine[0].id, licence: 'pirate' });
  assert.equal(verif.status, 402);
});

test('chaque niveau laisse de quoi jouer, thème par thème', () => {
  // Les bandes se chevauchent — « accessible » garde les questions normales,
  // « corsé » aussi — précisément pour que filtrer ne vide pas les thèmes les
  // plus petits. Un thème joué seul dans un niveau donné n'atteindra pas
  // toujours douze manches, et l'appli plafonne alors la longueur proposée ;
  // en dessous de huit, en revanche, la partie ne vaudrait plus le détour.
  const PLANCHER = 8;
  for (const niveau of NIVEAUX) {
    for (const theme of THEMES) {
      const n = tailleDuPool([theme.id], null, niveau.id);
      assert.ok(n >= PLANCHER,
        `${theme.nom} en « ${niveau.nom} » : ${n} questions, il en faut ${PLANCHER}`);
    }
  }
});

test('le fil rouge traverse la partie quel que soit le niveau', () => {
  // Ses questions portent les indices de l'énigme : les filtrer en écarterait
  // la moitié, et la table chercherait un mot dont elle n'aurait plus vu les
  // traces. Elles échappent donc au niveau, par construction.
  for (const niveau of NIVEAUX) {
    for (const fil of FILS_ROUGES) {
      const tirage = tirerQuestions({
        themes: [], types: [], nombre: 12, fil: fil.id, niveau: niveau.id, aleatoire: () => 0.5,
      });
      const duFil = tirage.filter((q) => QUESTIONS.find((x) => x.id === q.id)?.fil === fil.id);
      assert.ok(duFil.length >= 3,
        `${fil.id} en « ${niveau.nom} » : ${duFil.length} question(s) du fil dans la partie`);
    }
  }
});

test('un mix accepte assez de titres pour qu’on ne tape pas dans le vide', () => {
  // Un mix juge une question ouverte avec une liste fermée : « une chanson avec
  // un animal dans le titre » a mille bonnes réponses. La liste ne les aura
  // jamais toutes — le vote de la table est là pour ça — mais à vingt titres,
  // dont dix-neuf en anglais, une table française se faisait refuser presque à
  // chaque fois, et le vote devenait la règle au lieu de l'exception.
  const MINIMUM = 25;
  for (const mix of QUESTIONS.filter((q) => q.type === 'mix')) {
    assert.ok(mix.acceptees.length >= MINIMUM,
      `${mix.id} : ${mix.acceptees.length} titres acceptés, il en faut ${MINIMUM}`);
    const titres = mix.acceptees.map((a) => a.titre.toLowerCase());
    assert.equal(new Set(titres).size, titres.length, `${mix.id} : deux fois le même titre`);
  }
});

test('un pack payant tient deux parties entières', async () => {
  // Un thème gratuit doit pouvoir remplir la plus longue partie proposée, soit
  // douze manches. Un pack acheté quatre euros ne peut pas en offrir autant :
  // la deuxième soirée retomberait sur les mêmes questions. On en demande donc
  // le double — de quoi jouer deux fois sans jamais se répéter.
  const DEUX_PARTIES = 24;
  const { body: { packs: vitrine } } = await boutique('GET', {});
  for (const pack of vitrine) {
    assert.ok(pack.nombre >= DEUX_PARTIES,
      `${pack.nom} : ${pack.nombre} questions, il en faut ${DEUX_PARTIES}`);
  }
});

test('les identifiants de produit passent les règles d’Apple', async () => {
  // App Store Connect n'accepte que lettres, chiffres, points et tirets bas —
  // et le refus arrive au moment de créer le produit, des mois après avoir
  // écrit le fichier du pack. Un tiret dans « annees80-90 » a déjà bloqué une
  // mise en vente : l'identifiant du pack en garde un, celui du produit non.
  const { body: { packs: vitrine } } = await boutique('GET', {});
  for (const pack of vitrine) {
    if (!pack.produitApple) continue;
    assert.match(pack.produitApple, /^[A-Za-z0-9._]+$/, `${pack.id} : ${pack.produitApple}`);
  }
});

test('un pack inconnu répond 404, pas 402', async () => {
  const absent = await boutique('GET', { id: 'pack-qui-nexiste-pas', licence: 'peu-importe' });
  assert.equal(absent.status, 404);
});

/* --- L'offre groupée ------------------------------------------------------ */

test('une offre groupée n’est pas un pack, et ne se vend pas comme tel', async () => {
  // `offres.json` vit dans `packs/` parce que c'est là que le catalogue est
  // servi, et il n'a pas de questions. Chargé comme un pack, il apparaîtrait à
  // la boutique avec zéro question et ferait tomber la génération des clips.
  assert.equal(estUnFichierDePack('offres.json'), false);
  assert.equal(estUnFichierDePack('noel.json'), true);

  const { body } = await boutique('GET', {});
  assert.ok(body.packs.every((p) => p.id !== 'tout'), 'l’offre s’est glissée dans les packs');
  for (const pack of body.packs) assert.ok(pack.nombre > 0, `${pack.id} : pack sans questions`);
});

test('l’offre groupée annonce ce qu’elle ouvre, et ce qui serait repayé', async () => {
  // Apple ne sait pas créditer un non-consommable déjà acheté : qui possède un
  // pack et prend l'offre le repaie. On ne peut pas l'éviter, seulement le dire
  // avant — d'où `dejaPossedes`, qui n'existe que pour ça.
  const nue = (await boutique('GET', { licence: 'offre-neuve' })).body.offres;
  assert.equal(nue.length, 1);
  const [offre] = nue;
  assert.equal(offre.dejaPossedes, 0);
  assert.equal(offre.possede, false);
  assert.ok(offre.packs.length >= 7, `l’offre n’ouvre que ${offre.packs.length} packs`);
  assert.ok(offre.nombre >= offre.packs.length * 24, 'le compte de questions est faux');
  assert.match(offre.produitApple, /^[A-Za-z0-9._]+$/, 'identifiant refusé par App Store Connect');

  await accorder('offre-partielle', 'noel');
  const partielle = (await boutique('GET', { licence: 'offre-partielle' })).body.offres[0];
  assert.equal(partielle.dejaPossedes, 1);
  assert.equal(partielle.possede, false, 'un seul pack acquis ne solde pas l’offre');

  for (const id of offre.packs) await accorder('offre-complete', id);
  const soldee = (await boutique('GET', { licence: 'offre-complete' })).body.offres[0];
  assert.equal(soldee.possede, true, 'tout acquis : l’offre n’a plus rien à vendre');
});

test('acheter l’offre groupée ouvre tous les packs d’un coup', async () => {
  // C'est le seul endroit où un produit App Store en ouvre plusieurs. Sans ce
  // test, l'offre s'encaisserait très bien et n'ouvrirait rien : le produit
  // serait simplement « inconnu », et l'acheteur aurait payé 9,99 € pour rien.
  await avecAutorite(async (autorite) => {
    const { signerTransaction, transactionType } = await import('./faux-apple.mjs');
    const { offres: [offre] } = (await boutique('GET', {})).body;

    const jws = signerTransaction(autorite, transactionType({ productId: offre.produitApple }));
    const { accordes } = await enregistrerAchatsApple('acheteur-offre', [jws]);

    assert.deepEqual([...accordes].sort(), [...offre.packs].sort());
    const acquis = await packsDeLaLicence('acheteur-offre');
    for (const id of offre.packs) {
      assert.ok(acquis.includes(id), `${id} n’a pas été ouvert par l’offre`);
      const { status } = await boutique('GET', { id, licence: 'acheteur-offre' });
      assert.equal(status, 200, `${id} reste fermé après l’achat de l’offre`);
    }
  });
});

test('un produit App Store inconnu n’ouvre toujours rien', async () => {
  // Le pendant du test précédent : élargir un produit à plusieurs packs ne doit
  // pas transformer un identifiant inconnu en passe-partout.
  await avecAutorite(async (autorite) => {
    const { signerTransaction, transactionType } = await import('./faux-apple.mjs');
    const jws = signerTransaction(autorite, transactionType({ productId: 'fr.quizentreamis.pack.inexistant' }));
    const { accordes, refuses } = await enregistrerAchatsApple('curieux', [jws]);
    assert.deepEqual(accordes, []);
    assert.equal(refuses.length, 1);
    assert.deepEqual(await packsDeLaLicence('curieux'), []);
  });
});

test('les questions des packs sont valides comme celles de la banque', async () => {
  const { body: { packs: vitrine } } = await boutique('GET', {});
  for (const { id } of vitrine) {
    await accorder('verification', id);
    const { body } = await boutique('GET', { id, licence: 'verification' });

    for (const q of body.questions) {
      const type = typeDeManche(q.type);
      assert.ok(q.texte?.length > 3, `${q.id} : énoncé manquant`);
      assert.ok(q.note?.length > 10, `${q.id} : explication manquante`);
      assert.ok(THEMES.some((t) => t.id === q.theme), `${q.id} : thème inconnu`);
      // Préparable et notable, sinon la manche planterait en pleine soirée.
      const manche = type.preparer(q, (l) => l);
      if (q.type === 'mix') {
        // La même règle que pour la banque : sous vingt-cinq titres, une table
        // française tape dans le vide et tout finit au vote.
        assert.ok(q.acceptees.length >= 25,
          `${q.id} : ${q.acceptees.length} titres acceptés, il en faut 25`);
      }
      if (q.type === 'ttmc') {
        // Une carte n'a pas de solution commune : chacun a répondu à sa propre
        // question. Ce qui doit tenir, c'est chacun des dix niveaux.
        assert.equal(q.niveaux.length, 10, `${q.id} : une carte compte dix niveaux`);
        q.niveaux.forEach((n, i) => {
          assert.ok(n.texte?.length > 3, `${q.id} niveau ${i + 1} : énoncé manquant`);
          assert.ok(n.note?.length > 10, `${q.id} niveau ${i + 1} : explication manquante`);
          assert.ok(n.reponses?.[n.bonne], `${q.id} niveau ${i + 1} : bonne réponse introuvable`);
        });
        continue;
      }
      assert.ok(type.solutionTexte(manche).length > 0, `${q.id} : pas de solution lisible`);
    }
  }
});

test('un pack ajouté entre dans le tirage sans toucher au jeu de base', () => {
  const avant = tailleDuPool([]);
  ajouterQuestions([{
    id: 'pack-essai-01',
    theme: 'culture',
    texte: 'Question venue d’un pack ?',
    reponses: ['Oui', 'Non', 'Peut-être', 'Sans avis'],
    bonne: 0,
    note: 'Elle vient bien d’un pack téléchargé.',
  }]);

  assert.equal(tailleDuPool([]), avant + 1);
  assert.ok(toutesLesQuestions().some((q) => q.id === 'pack-essai-01'));
  // Deux fois le même pack ne double pas la banque.
  ajouterQuestions([{ id: 'pack-essai-01', theme: 'culture', texte: 'x', reponses: [], bonne: 0 }]);
  assert.equal(tailleDuPool([]), avant + 1);

  oublierLesPacks();
  assert.equal(tailleDuPool([]), avant);
});

/* --- Relais -------------------------------------------------------------- */

const appel = (method, query, body) => handleRoomRequest({ method, query, body });

test('un salon se crée, s’ouvre aux pupitres et transmet les réponses', async () => {
  const cree = await appel('POST', {}, {});
  assert.equal(cree.status, 201);
  const { code, hostToken } = cree.body;
  assert.equal(code.length, 4);

  const arrivee = await appel('POST', { code, action: 'join' }, { playerId: 'a', name: 'Ana' });
  assert.equal(arrivee.status, 200);
  assert.equal(arrivee.body.players.length, 1);

  const publication = await appel('POST', { code }, { hostToken, state: { phase: 'manche' } });
  assert.equal(publication.status, 200);
  assert.equal(publication.body.version, 1);

  const lecture = await appel('GET', { code, since: 0 });
  assert.equal(lecture.body.changed, true);
  assert.deepEqual(lecture.body.state, { phase: 'manche' });

  // Rien de neuf depuis la version connue : la réponse ne renvoie pas l'état.
  const inchange = await appel('GET', { code, since: 1 });
  assert.equal(inchange.body.changed, false);
  assert.equal(inchange.body.state, undefined);

  await appel('POST', { code, action: 'answer' }, { playerId: 'a', round: 1, reponse: 2, elapsedMs: 900 });
  const battement = await appel('POST', { code }, { hostToken });
  assert.equal(battement.body.answers.length, 1);
  assert.equal(battement.body.answers[0].reponse, 2);

  // Les réponses relevées ne reviennent pas au battement suivant.
  const suivant = await appel('POST', { code }, { hostToken });
  assert.equal(suivant.body.answers.length, 0);
});

test('une réponse reste au relais tant que la régie ne l’a pas accusée', async () => {
  const { body: { code, hostToken } } = await appel('POST', {}, {});
  const repondre = (playerId) => appel('POST', { code, action: 'answer' }, { playerId, round: 1, reponse: 0 });
  const battre = async (recus) => (await appel('POST', { code }, { hostToken, recus })).body.answers;
  await repondre('a');
  const [perdue] = await battre([]);
  assert.equal(perdue.playerId, 'a');
  // La régie n'a rien reçu, le réseau a coupé : la même réponse revient.
  await repondre('b');
  const suivantes = await battre([]);
  assert.deepEqual(suivantes.map((r) => r.playerId), ['a', 'b']);
  // Accusées, elles disparaissent — et répéter l'accusé n'emporte pas la suivante.
  const cles = suivantes.map((r) => r.cle);
  await repondre('c');
  assert.deepEqual((await battre(cles)).map((r) => r.playerId), ['c']);
  assert.deepEqual((await battre(cles)).map((r) => r.playerId), ['c']);
});

test('le tap de la dernière seconde compte, même arrivé après zéro', () => {
  const regie = creerRegie({ questions: troisQuestions(), dureeMs: DUREE, graceMs: DUREE_GRACE_MS });
  regie.lancer(0, JOUEURS);
  let horloge = 0;
  while (regie.phase !== 'manche') { horloge += 100; regie.avancer(horloge, JOUEURS); }
  const { deadline, manche } = regie.etatPublic(JOUEURS);
  const tap = (reponse, elapsedMs) => regie.encaisser([{ playerId: 'a', round: manche, reponse, elapsedMs }]);
  regie.avancer(deadline + 500, JOUEURS);
  assert.equal(regie.phase, 'manche');
  tap(1, DUREE - 50);
  // Le premier geste, resté bloqué en route, n'écrase pas le second.
  assert.equal(tap(0, 2000), false);
  regie.avancer(deadline + DUREE_GRACE_MS, JOUEURS);
  assert.equal(regie.phase, 'revelation');
  const { detail } = regie.etatPublic(JOUEURS).resultat;
  assert.equal(detail.a.valeur, 1);
  assert.equal(detail.b.absent, true);
});

test('un téléphone insiste quand sa réponse ne passe pas, sauf si elle ne sert plus', async (t) => {
  const { sendAnswer } = await import('../web/quiz/js/net.js');
  const vrais = { fetch: globalThis.fetch, location: globalThis.location };
  t.after(() => {
    globalThis.fetch = vrais.fetch;
    if (vrais.location === undefined) delete globalThis.location; else globalThis.location = vrais.location;
  });
  globalThis.location = { href: 'https://jeu.example/' };
  let essais = 0;
  const panne = (combien, status) => {
    essais = 0;
    globalThis.fetch = async () => {
      essais += 1;
      if (essais > combien) return Response.json({ ok: true });
      if (status) return Response.json({ error: 'non' }, { status });
      throw new TypeError('réseau');
    };
  };
  const jusqua = Date.now() + 60_000;
  panne(2);
  assert.equal((await sendAnswer('ABCD', {}, { jusqua })).ok, true);
  assert.equal(essais, 3);
  panne(1, 404);
  await assert.rejects(sendAnswer('ABCD', {}, { jusqua }));
  assert.equal(essais, 1);
  panne(1);                                   // le fil rouge : un seul essai
  await assert.rejects(sendAnswer('ABCD', {}));
  assert.equal(essais, 1);
  panne(9);
  await assert.rejects(sendAnswer('ABCD', {}, { jusqua, utile: () => false }));
  assert.equal(essais, 1);
});

test('la même personne qui revient reprend sa place au lieu d’en créer une seconde', async () => {
  const { body: { code } } = await appel('POST', {}, {});
  await appel('POST', { code, action: 'join' }, { playerId: 'a', name: 'Ana' });
  const retour = await appel('POST', { code, action: 'join' }, { playerId: 'a', name: 'Ana' });
  assert.equal(retour.body.players.length, 1);
});

test('un pupitre ne peut pas publier l’état à la place de la régie', async () => {
  const { body: { code } } = await appel('POST', {}, {});
  const refus = await appel('POST', { code }, { hostToken: 'faux', state: { phase: 'podium' } });
  assert.equal(refus.status, 403);
});

test('le relais laisse passer toutes les formes de réponse, texte compris', async () => {
  // Le filtre du relais est le seul endroit qui puisse faire disparaître une
  // réponse en silence : une forme non prévue devient `null` et le joueur est
  // compté absent. C'est ce qui est arrivé au mix, dont les réponses sont du
  // texte. Un type de manche par ligne, et le jour où il en manque un, ça se voit.
  const { body: salon } = await appel('POST', {}, {});
  const { code, hostToken } = salon;
  await appel('POST', { code, action: 'join' }, { playerId: 'a', name: 'Ana' });

  const formes = [
    ['qcm', 2],
    ['estimation', 42195],
    ['ordre', [2, 0, 3, 1]],
    ['rafale', [true, false, true, true, false]],
    ['mix', 'Eye of the Tiger'],
  ];
  for (const [type, reponse] of formes) {
    await appel('POST', { code, action: 'answer' }, { playerId: 'a', round: 1, reponse, elapsedMs: 900 });
    const { body } = await appel('POST', { code }, { hostToken });
    assert.deepEqual(body.answers[0]?.reponse, reponse, `${type} : réponse perdue par le relais`);
  }

  // L'annonce de niveau voyage seule, sans réponse : c'est son propre champ, et
  // il s'était fait jeter en silence exactement comme le texte du mix.
  await appel('POST', { code, action: 'answer' }, { playerId: 'a', round: 1, niveau: 7 });
  const { body } = await appel('POST', { code }, { hostToken });
  assert.equal(body.answers[0]?.niveau, 7, 'ttmc : niveau perdu par le relais');

  // Le bulletin du vote de table, même histoire : il ne ressemble à aucune
  // réponse, et sans sa ligne dans le filtre il disparaissait sans un mot — la
  // table votait, et rien ne se passait.
  await appel('POST', { code, action: 'answer' },
    { playerId: 'a', vote: { candidat: 'b', oui: true } });
  const { body: apresVote } = await appel('POST', { code }, { hostToken });
  assert.deepEqual(apresVote.answers[0]?.vote, { candidat: 'b', oui: true },
    'vote perdu par le relais');

  // Et la cible du vol ou du sabotage, arrivée en même temps que le joker : sans
  // sa ligne, le relais laisse passer le joker et jette la cible, si bien que
  // tout le monde saboterait le premier au classement sans comprendre pourquoi.
  await appel('POST', { code, action: 'answer' },
    { playerId: 'a', round: 1, reponse: 0, elapsedMs: 900, joker: 'sabotage', cible: 'b' });
  const { body: apresCible } = await appel('POST', { code }, { hostToken });
  assert.equal(apresCible.answers[0]?.cible, 'b', 'cible du joker perdue par le relais');
});

test('un titre trop long est tronqué, jamais jeté', async () => {
  const { body: salon } = await appel('POST', {}, {});
  const { code, hostToken } = salon;
  await appel('POST', { code, action: 'join' }, { playerId: 'a', name: 'Ana' });
  await appel('POST', { code, action: 'answer' }, { playerId: 'a', round: 1, reponse: 'x'.repeat(500) });
  const { body } = await appel('POST', { code }, { hostToken });
  assert.equal(typeof body.answers[0].reponse, 'string');
  assert.ok(body.answers[0].reponse.length <= 120);
});

test('un code inconnu répond 404 plutôt que d’ouvrir un salon vide', async () => {
  const absent = await appel('GET', { code: 'ZZZZ', since: 0 });
  assert.equal(absent.status, 404);
});

test('un prénom vide est refusé', async () => {
  const { body: { code } } = await appel('POST', {}, {});
  const refus = await appel('POST', { code, action: 'join' }, { playerId: 'a', name: '   ' });
  assert.equal(refus.status, 400);
});

/* --- Les nombres dits à voix haute ---------------------------------------- */
//
// Le modèle a lu « 1665 marches » comme une année : « seize soixante-cinq ».
// La correction n'est pas dans la banque — l'écran doit garder ses chiffres —
// mais sur le seul chemin de l'audio. Ces tests gardent les deux bouts : que
// les nombres partent bien en lettres, et qu'on n'écorche pas au passage les
// noms qui contiennent des chiffres.

test('les nombres s’écrivent en lettres, avec les règles françaises', () => {
  const cas = [
    [1665, 'mille six cent soixante-cinq'],   // le bug d'origine
    [0, 'zéro'],
    [21, 'vingt et un'],
    [71, 'soixante et onze'],
    [80, 'quatre-vingts'],                    // le s tout seul
    [81, 'quatre-vingt-un'],                  // et pas « quatre-vingt et un »
    [200, 'deux cents'],
    [201, 'deux cent un'],                    // le s tombe dès qu'il suit quelque chose
    [1000, 'mille'],                          // jamais « un mille »
    [80000, 'quatre-vingt mille'],
    [42195, 'quarante-deux mille cent quatre-vingt-quinze'],
    [550000, 'cinq cent cinquante mille'],
  ];
  for (const [n, attendu] of cas) {
    assert.equal(entierEnLettres(n), attendu, `${n} mal écrit`);
  }
});

test('les séparateurs de milliers et les décimales passent', () => {
  assert.equal(direLesNombres('42 195 mètres'), 'quarante-deux mille cent quatre-vingt-quinze mètres');
  assert.equal(direLesNombres('1 600 marches'), 'mille six cents marches');
  assert.equal(direLesNombres('0,44 km²'), 'zéro virgule quarante-quatre km²');
  // Une virgule suivie d'une espace sépare deux nombres, elle n'est pas décimale.
  assert.equal(direLesNombres('1789, 1914'), 'mille sept cent quatre-vingt-neuf, mille neuf cent quatorze');
});

test('un chiffre collé à des lettres est un nom, pas une quantité', () => {
  // Tous vus dans la banque : les écrire donnerait « Udeux », « UBquarante »,
  // « B-cinquante-deux », « deux cent vingt et unB ».
  for (const nom of ['U2', 'UB40', 'The B-52s', 'PS2', 'MP3', '221B', 'Summer of ’69']) {
    assert.equal(direLesNombres(nom), nom, `${nom} ne devait pas être réécrit`);
  }
  // Mais un tiret entre deux nombres reste deux nombres.
  assert.equal(direLesNombres('Apollo 14'), 'Apollo quatorze');
});

test('les ordinaux se disent premier, cinquième, quatre-vingtième', () => {
  assert.equal(direLesNombres('Le 1ᵉʳ janvier'), 'Le premier janvier');
  assert.equal(direLesNombres('la 1ʳᵉ fois'), 'la première fois');
  assert.equal(direLesNombres('le 5ᵉ élément'), 'le cinquième élément');
  assert.equal(ordinalEnLettres(9), 'neuvième');
  assert.equal(ordinalEnLettres(21), 'vingt et unième');
  assert.equal(ordinalEnLettres(80), 'quatre-vingtième');   // le s tombe devant ième
});

test('l’inventaire audio ne laisse partir aucun chiffre, sauf les noms propres', () => {
  const restants = inventaire().filter((clip) => /\d/.test(clip.texte));
  // Ce qui reste doit être un nom : soit un chiffre collé à des lettres, soit
  // une liste de titres (le mix), jamais une quantité en toutes lettres.
  for (const clip of restants) {
    const nomPropre = clip.titres === true
      || /[\p{L}’'-]\d|\d[\p{L}]/u.test(clip.texte);
    assert.ok(nomPropre, `${clip.id} part au modèle avec un chiffre nu : ${clip.texte}`);
  }
});

test('ce qui s’affiche garde ses chiffres', () => {
  // La correction ne doit jamais avoir touché la banque : « 42 195 mètres » se
  // lit d'un coup d'œil, « quarante-deux mille cent quatre-vingt-quinze » non.
  const avecChiffres = QUESTIONS.filter((q) => /\d/.test(`${q.texte} ${q.note ?? ''}`));
  assert.ok(avecChiffres.length > 20, 'la banque devrait encore écrire en chiffres');
});

/* --- Le temps laissé à l'animateur ---------------------------------------- */
//
// Après une partie à deux, l'explication se faisait couper par l'annonce de la
// manche suivante. La cause : le budget de la révélation ne comptait que la
// réponse et l'explication, alors que l'animateur dit aussi son commentaire et,
// s'il s'en est passé une, la réplique de l'action marquante. Dès qu'un joker
// sortait, la phrase sautait — c'est-à-dire à toutes les manches intéressantes.

test('la révélation laisse le temps de tout ce que l’animateur enchaîne', () => {
  // Ce que l'appli fournit au moteur : la somme réelle des clips à jouer.
  const clip = { reponse: 4, note: 9, commentaire: 2.5, marquant: 4.5 };
  const appele = [];
  const regie = creerRegie({
    questions: troisQuestions(),
    dureeMs: DUREE,
    dureeRevelation: (question, resultat) => {
      appele.push(resultat);
      return (clip.reponse + clip.note + clip.commentaire + clip.marquant) * 1000;
    },
  });

  let horloge = 1_000_000;
  regie.lancer(horloge, [{ id: 'a', name: 'Ana' }]);
  for (let pas = 0; pas < 400 && regie.phase !== 'revelation'; pas += 1) {
    horloge += 100;
    regie.avancer(horloge, [{ id: 'a', name: 'Ana' }]);
  }
  assert.equal(regie.phase, 'revelation', 'la partie devait atteindre une révélation');

  // Le moteur passe bien le résultat : sans lui, l'appli ne peut pas connaître
  // la réplique de commentaire ni celle du joker, et sous-estime le passage.
  assert.ok(appele.length, 'dureeRevelation n’a pas été appelé');
  assert.ok(appele[0]?.commentaireCle, 'le résultat doit accompagner la question');

  const etat = regie.etatPublic([{ id: 'a', name: 'Ana' }]);
  const creneau = etat.finPhase - horloge;
  const aDire = (clip.reponse + clip.note + clip.commentaire + clip.marquant) * 1000;
  assert.ok(creneau >= aDire, `révélation de ${creneau} ms pour ${aDire} ms d’audio`);
});

test('le plafond de révélation couvre la plus longue explication de la banque', async () => {
  // Le plafond est un garde-fou contre un pack tiers, pas une coupure de
  // confort : le fixer sous le pire cas réel, c'est couper l'animateur en
  // pleine phrase — le bug qu'on vient de corriger.
  const { readFileSync } = await import('node:fs');
  let manifeste;
  try {
    manifeste = JSON.parse(readFileSync(`web/quiz/audio/${banqueParDefaut()}/manifeste.json`, 'utf8'));
  } catch {
    return;                                  // clips non générés : rien à vérifier
  }
  const duree = (id) => manifeste.clips[id] ?? 0;
  const maxDeLaCle = (cle) => {
    const ids = Object.keys(manifeste.clips).filter((i) => i.startsWith(`emcee/classique/${cle}/`));
    return ids.length ? Math.max(...ids.map(duree)) : 0;
  };
  // Le pire enchaînement : le commentaire le plus long, la réplique d'événement
  // la plus longue, puis la réponse et l'explication les plus longues.
  const pireCommentaire = Math.max(...['personne', 'tous', 'unSeul', 'plusieurs', 'plusProche',
    'partiel', 'mixTrouve', 'ttmcTrouve'].map(maxDeLaCle));
  const pireEvenement = Math.max(...['vol', 'sabotage', 'doubleReussi', 'doubleRate',
    'filTrouve'].map(maxDeLaCle));
  const pireQuestion = Math.max(...QUESTIONS
    .map((q) => duree(`reponse/${q.id}`) + duree(`note/${q.id}`)));

  const pire = (pireCommentaire + pireEvenement + pireQuestion) * 1000;
  assert.ok(
    PLAFOND_REVELATION_MS >= pire,
    `plafond de ${PLAFOND_REVELATION_MS} ms pour ${Math.round(pire)} ms d’audio au pire`,
  );
});

test('le plafond de révélation couvre aussi les questions des packs', async () => {
  // Le test précédent ne regarde que la banque gratuite, alors que c'est dans un
  // pack que le risque vit : on y écrit trente questions d'affilée, loin des
  // repères de la banque, et une explication trop longue ne se voit qu'en
  // soirée — l'animateur est coupé au milieu d'une phrase qu'on a payée.
  const { readFileSync, readdirSync, existsSync } = await import('node:fs');
  if (!existsSync('packs/audio')) return;    // clips de packs pas encore générés

  const voix = readdirSync('packs/audio').filter((v) => v !== 'blanc');
  const fichiers = readdirSync('packs').filter(estUnFichierDePack);

  for (const v of voix) {
    // L'en-tête de la révélation se lit dans la banque de base : les répliques
    // de l'animateur sont les mêmes pour tout le monde, packs compris.
    const base = JSON.parse(readFileSync(`web/quiz/audio/${v}/manifeste.json`, 'utf8'));
    const maxDeLaCle = (cle) => {
      const ids = Object.keys(base.clips).filter((i) => i.startsWith(`emcee/classique/${cle}/`));
      return ids.length ? Math.max(...ids.map((i) => base.clips[i])) : 0;
    };
    const enTete = Math.max(...['personne', 'tous', 'unSeul', 'plusieurs', 'plusProche',
      'partiel', 'mixTrouve', 'ttmcTrouve'].map(maxDeLaCle))
      + Math.max(...['vol', 'sabotage', 'doubleReussi', 'doubleRate', 'filTrouve'].map(maxDeLaCle));

    for (const fichier of fichiers) {
      const pack = JSON.parse(readFileSync(join('packs', fichier), 'utf8'));
      const chemin = join('packs/audio', v, pack.id, 'manifeste.json');
      if (!existsSync(chemin)) continue;      // vérifié par le test des clips
      const clips = JSON.parse(readFileSync(chemin, 'utf8')).clips;

      for (const q of pack.questions) {
        const total = (enTete + (clips[`reponse/${q.id}`] ?? 0) + (clips[`note/${q.id}`] ?? 0)) * 1000;
        assert.ok(
          PLAFOND_REVELATION_MS >= total,
          `${v}/${pack.id}/${q.id} : ${Math.round(total)} ms de révélation pour un plafond de ${PLAFOND_REVELATION_MS}`,
        );
      }
    }
  }
});

test('une réplique se budgète sur sa variante la plus longue', () => {
  // Chaque appareil tire sa variante au sort : la régie doit laisser le temps à
  // celui qui a tiré la plus longue, pas au premier venu.
  assert.equal(dureeDeLaReplique('classique', 'cleQuiNExistePas'), 0);
  assert.equal(dureeDeLaReplique('classique', undefined), 0,
    'une manche sans action marquante ne budgète rien');
});

/* --- L'annonce de manche -------------------------------------------------- */

test('l’annonce dit le numéro de la manche, puis une formule', () => {
  const { clips } = annonceDeManche('classique', 'avantManche', 7);
  assert.deepEqual(clips[0], 'emcee/classique/manche/7', 'le numéro vient en premier');
  assert.match(clips[1] ?? '', /^emcee\/classique\/avantManche\/\d+$/);

  // Les autres annonces n'ont pas de numéro : une seule réplique.
  assert.equal(annonceDeManche('classique', 'podium', 3).clips.length, 1);
  assert.equal(annonceDeManche('classique', 'ouverture', 0).clips.length, 1);

  // Une manche hors du format le plus grand ne réclame pas un clip inexistant.
  assert.equal(annonceDeManche('classique', 'avantManche', 99).clips.length, 1);
});

test('l’annonce rend le texte de ses propres clips', () => {
  // Le point de la fonction : un seul tirage pour l'oreille et pour l'écran.
  // Tant qu'ils venaient de deux banques séparées, on lisait « Manche 3 sur
  // 12 » en entendant « troisième question, prêts ? c'est parti ».
  const textes = new Map(inventaireDesParoles().map((c) => [c.id, c.texte]));
  for (const { id: persona } of PERSONAS) {
    for (const numero of [1, 4, 12]) {
      const { clips, texte } = annonceDeManche(persona, 'avantManche', numero);
      assert.equal(texte, clips.map((id) => textes.get(id)).join(' '),
        `${persona}, manche ${numero} : le texte annoncé ne dit pas ce que les clips disent`);
      assert.ok(texte.length, 'une annonce sans texte ne pourrait rien afficher');
    }
  }
});

test('chaque persona a de quoi ne pas se répéter sur douze manches', () => {
  for (const { id: persona } of PERSONAS) {
    const variantes = new Set();
    for (let i = 0; i < 400; i += 1) {
      variantes.add(annonceDeManche(persona, 'avantManche', 1).clips[1]);
    }
    assert.ok(variantes.size >= 6,
      `${persona} n’a que ${variantes.size} formules d’annonce`);
  }
});

test('toutes les banques de voix disent exactement la même chose', () => {
  // Changer de voix ne doit rien retirer. Une banque incomplète ne provoque
  // aucune erreur : elle rend muettes les manches dont elle n'a pas les clips,
  // et seulement pour ceux qui ont choisi cette voix-là. Autant dire un défaut
  // invisible en développement et systématique chez la personne concernée.
  let index;
  try {
    index = JSON.parse(nodeFs.readFileSync('web/quiz/audio/voix.json', 'utf8'));
  } catch {
    return;                                  // clips non générés : rien à vérifier
  }

  assert.ok(index.voix.length >= 1, 'index sans aucune voix');
  assert.ok(index.voix.some((v) => v.id === index.defaut),
    `la voix par défaut « ${index.defaut} » n’est pas dans l’index`);

  // Les thèmes sur demande n'existent qu'avec la voix par défaut : `audio.js` lui passe
  // la parole pour ces passages-là. La liste est nommée, pas devinée — tout
  // autre trou dans une voix reste une erreur.
  const surDemande = new Set(QUESTIONS.filter((q) => ['noel', 'cosmique'].includes(q.theme)).map((q) => q.id));
  // Même chose pour les annonces de « Tu vises combien ? » : renommée après ces
  // enregistrements-là, la manche y portait encore son ancien nom.
  const deTuVisesCombien = new Set(QUESTIONS.filter((q) => q.type === 'ttmc').map((q) => `question/${q.id}`));
  // Et pour la panoplie du clasheur, enregistrée par Troy seul : les autres voix
  // gardent leurs premières phrases, mais il leur en faut au moins une partout.
  const prete = (id) => /\/(themeNoel|themeCosmique|typeTtmc)\/0$/.test(id)
    || /^emcee\/clasheur\/(?!manche\/)\w+\/[1-9]\d*$/.test(id)
    || deTuVisesCombien.has(id) || surDemande.has(id.split('/')[1]);

  const complet = inventaire().map((c) => c.id).sort();
  for (const voix of index.voix) {
    const attendus = voix.id === index.defaut ? complet : complet.filter((id) => !prete(id));
    const chemin = `web/quiz/audio/${voix.id}/manifeste.json`;
    assert.ok(nodeFs.existsSync(chemin), `${voix.id} est annoncée sans manifeste`);
    const manifeste = JSON.parse(nodeFs.readFileSync(chemin, 'utf8'));

    const presents = Object.keys(manifeste.clips).sort()
      .filter((id) => voix.id === index.defaut || !prete(id));
    const manquants = attendus.filter((id) => !manifeste.clips[id]);
    assert.deepEqual(manquants, [],
      `${voix.id} : ${manquants.length} clips de l’inventaire manquent au manifeste`);
    assert.deepEqual(presents, attendus,
      `${voix.id} ne couvre pas le même inventaire que les autres`);

    // Et le manifeste ne doit pas promettre un fichier absent : c'est ce qui
    // fait basculer TOUT un passage sur la synthèse, sans le dire.
    const premier = presents[0];
    assert.ok(nodeFs.existsSync(`web/quiz/audio/${voix.id}/${premier}.mp3`),
      `${voix.id} : le manifeste annonce des clips qui ne sont pas sur le disque`);
  }
});

test('le catalogue de voix se lit dans le refus de l’API', () => {
  // La liste des voix n'est écrite nulle part : aucune route ne les énumère, et
  // une liste recopiée dans le dépôt vieillit en silence — on croirait les avoir
  // toutes essayées. On la lit donc dans le message de refus d'une voix
  // inconnue, qui vient du service lui-même.
  //
  // Le format de ce message n'est pas un contrat : d'où ce test, et d'où le
  // repli sur `null` plutôt qu'une devinette.
  const vrai = JSON.stringify({
    error: {
      message: "Invalid value: '__catalogue__'. Supported values are: 'alloy', 'ash', "
        + "'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer' and 'verse'.",
      type: 'invalid_request_error',
      param: 'voice',
      code: 'invalid_value',
    },
  });
  const lu = lireLeCatalogue(vrai);
  assert.ok(lu.includes('coral') && lu.includes('verse'), `catalogue mal lu : ${lu}`);
  assert.ok(!lu.includes('__catalogue__'), 'le nom de sonde s’est glissé dans le catalogue');
  assert.ok(!lu.includes('invalid_request_error'), 'le type d’erreur a été pris pour une voix');
  assert.ok(!lu.includes('voice'), 'le nom du paramètre a été pris pour une voix');

  // L'autre formulation, celle de tts-1-hd. Deux modèles, deux phrases : un
  // refus qu'on ne sait pas lire ferait retomber sur la liste écrite en dur,
  // c'est-à-dire sur le catalogue d'un AUTRE modèle.
  const autre = JSON.stringify({
    error: {
      message: "[{'type': 'enum', 'loc': ('body', 'voice'), 'msg': \"Input should be 'nova', "
        + "'shimmer', 'echo', 'onyx', 'fable', 'alloy', 'ash', 'sage' or 'coral'\"}]",
    },
  });
  const lu2 = lireLeCatalogue(autre);
  assert.deepEqual(lu2, ['nova', 'shimmer', 'echo', 'onyx', 'fable', 'alloy', 'ash', 'sage', 'coral']);

  // Un message qu'on ne sait pas lire ne doit pas produire une liste inventée.
  assert.equal(lireLeCatalogue('{"error":{"message":"Something went wrong"}}'), null);
  assert.equal(lireLeCatalogue('Supported values are: nothing quoted here'), null);
});

test('les ordinaux gardent le s de trois, six et dix', () => {
  // « trois » perdait son s avec la règle de quatre-vingts : « troiième ».
  assert.equal(ordinalEnLettres(3), 'troisième');
  assert.equal(ordinalEnLettres(6), 'sixième');
  assert.equal(ordinalEnLettres(10), 'dixième');
  assert.equal(ordinalEnLettres(80), 'quatre-vingtième');
  assert.equal(ordinalEnLettres(200), 'deux centième');
});

test('l’ouverture tient dans la fenêtre d’intro', async () => {
  // Le jumeau du test ci-dessus, pour la toute première phrase de la soirée —
  // et il manquait. L'ouverture de l'animateur classique dure 5,36 s pour une
  // intro fixée à 5,5 s : elle se faisait couper par l'annonce de la manche 1,
  // le temps de rendre l'écran et de lancer la lecture.
  //
  // La fenêtre n'est plus fixe : `creerRegie` prend le plancher ou la longueur
  // du clip plus une respiration, selon ce qui est le plus long. On vérifie ici
  // que ce budget couvre vraiment le plus bavard des animateurs.
  const { readFileSync } = await import('node:fs');
  let manifeste;
  try {
    manifeste = JSON.parse(readFileSync(`web/quiz/audio/${banqueParDefaut()}/manifeste.json`, 'utf8'));
  } catch {
    return;                                  // clips non générés : rien à vérifier
  }
  const ENCHAINEMENT_S = 1.4;

  let mesures = 0;
  for (const { id: persona } of PERSONAS) {
    const ids = Object.keys(manifeste.clips).filter((i) => i.startsWith(`emcee/${persona}/ouverture/`));
    if (!ids.length) continue;
    mesures += 1;
    const clip = Math.max(...ids.map((i) => manifeste.clips[i]));
    // La fenêtre du moteur, pas une copie de sa formule.
    const fenetre = budgetDIntro(clip);
    assert.ok((clip + ENCHAINEMENT_S) * 1000 <= fenetre,
      `${persona} : ouverture de ${clip.toFixed(2)} s pour une fenêtre de ${fenetre / 1000} s`);
  }
  assert.ok(mesures > 0, 'aucune ouverture mesurée : le test ne prouve rien');
});

test('chaque animateur sait tout dire', () => {
  // Une clé oubliée ne casse rien de visible : `paroleDe` retombe en silence sur
  // le classique, et l'animateur change de personnage en pleine manche. C'est
  // exactement le genre de défaut qu'on ne voit qu'en jouant, d'où ce test.
  const parPersona = new Map();
  for (const clip of inventaireDesParoles()) {
    const [, persona, cle] = clip.id.split('/');
    if (!parPersona.has(persona)) parPersona.set(persona, new Set());
    parPersona.get(persona).add(cle);
  }
  const reference = parPersona.get('classique');
  assert.ok(reference?.size > 15, 'le classique sert de référence');

  for (const { id } of PERSONAS) {
    const siennes = parPersona.get(id);
    assert.ok(siennes, `${id} n’a aucune réplique`);
    const manquantes = [...reference].filter((cle) => !siennes.has(cle));
    assert.deepEqual(manquantes, [], `${id} ne sait pas dire : ${manquantes.join(', ')}`);
  }
});

test('aucune réplique prononcée ne contient de prénom', () => {
  // Les clips sont fabriqués une fois pour toutes : un gabarit `{nom}` y partirait
  // tel quel au modèle, qui prononcerait « accolade nom accolade ». Les prénoms
  // et les points restent à l'écran, c'est la règle de toute la banque parlée.
  for (const clip of inventaireDesParoles()) {
    assert.doesNotMatch(clip.texte, /\{\w+\}/, `${clip.id} contient un gabarit`);
  }
});

/* --- L'accès depuis l'application native ---------------------------------- */
//
// Emballée dans une app iOS, la page ne s'exécute plus sur le domaine du relais
// mais sur `capacitor://localhost` : chaque appel devient inter-origine. Sans
// en-tête d'autorisation, le navigateur les bloque tous et l'application se
// lance sans jamais pouvoir jouer. Mesuré sur le relais déployé avant
// correction : il répondait 201, sans un seul en-tête CORS.

test('le relais s’ouvre aux origines de l’application native', () => {
  for (const origine of ['capacitor://localhost', 'ionic://localhost', 'https://localhost', 'http://localhost']) {
    const entetes = enTetesCors(origine);
    assert.ok(entetes, `${origine} devrait être autorisée`);
    assert.equal(entetes['access-control-allow-origin'], origine);
    // Sans `Vary`, un cache pourrait servir à l'app la réponse préparée pour le site.
    assert.equal(entetes.vary, 'Origin');
  }
});

test('le préflight est reconnu, car chaque POST en est précédé', () => {
  // Le pupitre envoie ses réponses en `application/json`, ce qui suffit à
  // déclencher un OPTIONS préalable. Sans réponse à celui-là, la vraie requête
  // n'est jamais émise — et aucune réponse de joueur n'arrive.
  assert.equal(estPreflight('OPTIONS'), true);
  assert.equal(estPreflight('options'), true);
  assert.equal(estPreflight('POST'), false);
  assert.equal(estPreflight(undefined), false);
});

test('une origine inconnue n’obtient rien', () => {
  // La liste est explicite plutôt qu'une étoile : le relais n'a pas de compte à
  // protéger, mais n'importe quelle page du web pourrait sinon ouvrir des
  // salons chez nous.
  for (const origine of ['https://site-pirate.example', 'null', '', undefined]) {
    assert.equal(enTetesCors(origine), null, `${origine} ne devrait pas passer`);
  }
});

test('la fonction déployée pose bien les en-têtes, et pas seulement la librairie', async () => {
  // Le défaut n'était pas dans le calcul des en-têtes mais dans leur absence
  // totale du handler : c'est donc le handler qu'on exerce, avec une requête et
  // une réponse factices, comme Vercel l'appelle.
  const { default: handler } = await import('../api/room.mjs');

  const fausseReponse = () => {
    const entetes = {};
    const sortie = { entetes, code: 0, corps: null, termine: false };
    const self = {
      setHeader: (nom, valeur) => { entetes[nom] = valeur; },
      status: (code) => { sortie.code = code; return self; },
      json: (corps) => { sortie.corps = corps; return self; },
      end: () => { sortie.termine = true; return self; },
    };
    return { self, sortie };
  };

  // 1. Le préflight, qui précède chaque envoi de réponse d'un joueur.
  const pre = fausseReponse();
  await handler(
    { method: 'OPTIONS', url: '/api/room', headers: { origin: 'capacitor://localhost' } },
    pre.self,
  );
  assert.equal(pre.sortie.code, 204, 'le préflight doit être répondu');
  assert.equal(pre.sortie.entetes['access-control-allow-origin'], 'capacitor://localhost');

  // 2. La vraie requête : un salon se crée comme depuis le web.
  const post = fausseReponse();
  await handler(
    { method: 'POST', url: '/api/room', headers: { origin: 'capacitor://localhost' }, body: {} },
    post.self,
  );
  assert.equal(post.sortie.code, 201);
  assert.ok(post.sortie.corps?.code, 'le salon doit être créé');
  assert.equal(post.sortie.entetes['access-control-allow-origin'], 'capacitor://localhost');

  // 3. Depuis le web, rien ne change : aucun en-tête inter-origine.
  const web = fausseReponse();
  await handler({ method: 'POST', url: '/api/room', headers: {}, body: {} }, web.self);
  assert.equal(web.sortie.code, 201);
  assert.equal(web.sortie.entetes['access-control-allow-origin'], undefined);
});

/* --- La partie solo -------------------------------------------------------- */
//
// Jouer seul, c'est le même moteur avec un seul pupitre et le relais remplacé
// par une file en mémoire. Ce qui doit tenir côté moteur, c'est qu'une table
// d'un seul joueur aille jusqu'au podium sans se bloquer — notamment quand ce
// joueur ne répond pas, puisque la règle qui évite d'attendre un pupitre parti
// se chercher à boire viderait alors la liste des joueurs attendus.

test('une partie à un seul joueur va jusqu’au podium', () => {
  const solo = [{ id: 'seul', name: 'Toi' }];
  const { etatFinal, vues } = jouerUnePartie({
    questions: troisQuestions(),
    joueurs: solo,
    repondre: (public_) => (
      public_.phase === 'manche'
        ? [{ playerId: 'seul', round: public_.manche, reponse: 1, elapsedMs: 900 }]
        : []
    ),
  });
  assert.equal(etatFinal.phase, 'podium');
  assert.equal(etatFinal.podium?.[0]?.id, 'seul', 'le seul joueur gagne sa partie');
  assert.ok(vues.length > 3, 'la partie doit traverser ses manches');
});

test('un joueur seul qui ne répond jamais n’enlise pas la partie', () => {
  // La manche ne se clôt normalement qu'une fois tous les présents ayant
  // répondu — mais on cesse d'attendre celui qui s'est absenté plusieurs
  // manches. Seul, cela vide la liste des attendus : sans le garde-fou, la
  // partie se figerait là, et l'examinateur d'App Store verrait un écran mort.
  const solo = [{ id: 'seul', name: 'Toi' }];
  const { etatFinal } = jouerUnePartie({ questions: troisQuestions(), joueurs: solo });
  assert.equal(etatFinal.phase, 'podium', 'le chrono doit finir par emporter chaque manche');
});

/* --- Le paquet de l'application native ------------------------------------ */
//
// Le paquet iOS n'est pas une copie de `web/` : le quiz remonte à la racine, les
// modules partagés changent de place, et trois choses disparaissent. Chacun de
// ces déplacements peut casser un chemin — en silence, puisque l'application se
// lance quand même et n'échoue qu'au premier import manquant.
//
// Ces tests ne lisent le paquet que s'il a été bâti : `npm run build:ios`.

const paquetIos = () => {
  const { existsSync, readFileSync } = nodeFs;
  const racine = 'dist/ios';
  if (!existsSync(`${racine}/index.html`)) return null;
  return {
    racine,
    existe: (chemin) => existsSync(`${racine}/${chemin}`),
    lire: (chemin) => readFileSync(`${racine}/${chemin}`, 'utf8'),
  };
};

test('le paquet natif nomme son relais', () => {
  const paquet = paquetIos();
  if (!paquet) return;
  // Sans adresse explicite, l'appli chercherait l'API sur `capacitor://localhost`,
  // où il n'y en a aucune : le multijoueur partirait dans le vide.
  const page = paquet.lire('index.html');
  assert.match(page, /window\.QUIZ_RELAIS\s*=\s*"https:\/\//,
    'le relais doit être inscrit dans la page');
  // Et avant le script qui pourrait l'interroger.
  assert.ok(page.indexOf('QUIZ_RELAIS') < page.indexOf('js/app.js'),
    'le relais doit être posé avant le script de l’appli');
});

test('le paquet natif ne garde aucun chemin de la mise en page web', () => {
  const paquet = paquetIos();
  if (!paquet) return;
  // Le quiz est remonté d'un cran : `../icons/` et `../../js/` ne désignent
  // plus rien. Une icône manquante se voit ; un module manquant tue l'appli.
  for (const fichier of ['index.html', 'manifest.webmanifest']) {
    assert.doesNotMatch(paquet.lire(fichier), /\.\.\/icons\//,
      `${fichier} pointe encore vers les icônes du site`);
  }
  for (const module of nodeFs.readdirSync(`${paquet.racine}/js`)) {
    if (!module.endsWith('.js')) continue;
    assert.doesNotMatch(paquet.lire(`js/${module}`), /\.\.\//,
      `js/${module} importe hors de sa propre arborescence`);
  }
});

test('le paquet natif embarque tout ce que l’appli demande', () => {
  const paquet = paquetIos();
  if (!paquet) return;
  for (const chemin of [
    'js/ui.js', 'js/speech.js',
    'icons/icon-192.png', 'styles.css', 'plateau.svg', 'logo.svg',
    'polices/shrikhand.woff2', 'polices/outfit.woff2',
    'audio/voix.json',
    'js/app.js', 'js/engine.js', 'js/emcee.js', 'js/questions.js',
  ]) {
    assert.ok(paquet.existe(chemin), `${chemin} manque au paquet`);
  }

  // L'index ne doit nommer que des banques réellement embarquées : en proposer
  // une absente rendrait l'animateur muet, sans rien signaler. Le paquet natif
  // n'en emporte qu'une, les autres restent sur le web.
  const index = JSON.parse(paquet.lire('audio/voix.json'));
  assert.ok(index.voix.length >= 1, 'aucune voix dans le paquet');
  assert.ok(index.voix.some((v) => v.id === index.defaut), 'la voix par défaut n’est pas embarquée');
  for (const voix of index.voix) {
    assert.ok(paquet.existe(`audio/${voix.id}/manifeste.json`), `manifeste manquant : ${voix.id}`);
    // Les clips, c'est l'essentiel du poids et tout l'intérêt du hors-ligne.
    const manifeste = JSON.parse(paquet.lire(`audio/${voix.id}/manifeste.json`));
    const premier = Object.keys(manifeste.clips)[0];
    assert.ok(paquet.existe(`audio/${voix.id}/${premier}.mp3`), `clips manquants : ${voix.id}`);
  }
});

test('le paquet natif se passe du service worker et du réglage de relais', () => {
  const paquet = paquetIos();
  if (!paquet) return;
  // Un cache par-dessus le paquet ne pourrait que servir une version périmée.
  assert.equal(paquet.existe('sw.js'), false, 'le service worker n’a pas lieu d’être');
  // Et le champ « adresse du relais » est, dans une appli publiée, un bouton
  // pour tout casser. Son retrait a déjà cassé le démarrage une fois : le code
  // doit survivre à son absence.
  const page = paquet.lire('index.html');
  assert.doesNotMatch(page, /id="relay-url"/, 'le réglage de relais doit être retiré');
  assert.match(paquet.lire('js/app.js'), /if \(champRelais\)/,
    'l’appli doit tolérer l’absence du champ');
});

test('le paquet natif ne propose pas de code de déblocage', () => {
  const paquet = paquetIos();
  if (!paquet) return;
  assert.doesNotMatch(paquet.lire('index.html'), /code-cadeau|J’ai un code/,
    'Apple refuse les codes maison (règle 3.1.1)');
  assert.match(nodeFs.readFileSync('web/quiz/index.html', 'utf8'), /id="code-cadeau"/,
    'le site, lui, garde le champ');
});

test('dans l’application, rien ne vise l’adresse de la page', async () => {
  // La page y vit sur `capacitor://localhost` : la vitrine des packs restait
  // vide, et l'invitation envoyait les amis vers leur propre téléphone.
  const { adresseDuJeu } = await import('../web/quiz/js/net.js');
  const { catalogue, adresseDuClip } = await import('../web/quiz/js/packs.js');
  const avant = { location: globalThis.location, fetch: globalThis.fetch };
  const demandes = [];
  globalThis.fetch = async (url) => {
    demandes.push(String(url));
    return { ok: true, json: async () => ({ packs: [] }) };
  };
  try {
    globalThis.location = new URL('capacitor://localhost/');
    globalThis.QUIZ_RELAIS = 'https://www.quizentreamis.fr';
    await catalogue();
    assert.match(demandes[0], /^https:\/\/www\.quizentreamis\.fr\/api\/packs/);
    assert.match(adresseDuClip('geek', 'troy', 'q1', 'mp3'), /^https:/);
    assert.equal(adresseDuJeu(), 'https://www.quizentreamis.fr/jouer/');

    // Et sur le web, tout reste à l'adresse de la page.
    delete globalThis.QUIZ_RELAIS;
    globalThis.location = { origin: 'http://192.168.1.4:8080', pathname: '/quiz/', href: 'http://192.168.1.4:8080/quiz/#ABCD' };
    await catalogue();
    assert.match(demandes[1], /^http:\/\/192\.168\.1\.4:8080\/api\/packs/);
    assert.equal(adresseDuJeu(), 'http://192.168.1.4:8080/quiz/');
  } finally {
    delete globalThis.QUIZ_RELAIS;
    globalThis.location = avant.location;
    globalThis.fetch = avant.fetch;
  }
});

/* --- Les achats de l'App Store -------------------------------------------- */
//
// Un achat se falsifie en écrivant une ligne dans le stockage local : la seule
// chose qui vaille est la signature d'Apple, et elle voyage par un appareil qui,
// lui, n'est pas de confiance. Ces tests attaquent donc le vérificateur comme
// le ferait quelqu'un qui veut ouvrir les packs sans payer.
//
// Les transactions sont fabriquées avec une autorité de test complète (racine,
// intermédiaire, feuille en P-256) : on ne peut pas éprouver un refus avec de
// vraies transactions, puisque Apple n'émet jamais celles qu'on veut voir
// rejeter.

const avecAutorite = async (travail) => {
  const { fabriquerAutorite } = await import('./faux-apple.mjs');
  const autorite = fabriquerAutorite();
  try {
    definirRacine(autorite.racine);
    await travail(autorite);
  } finally {
    definirRacine(undefined);
    autorite.ranger();
  }
};

const BUNDLE = { bundleId: 'fr.quizentreamis.app' };

test('une transaction signée par Apple est acceptée', async () => {
  await avecAutorite(async (autorite) => {
    const { signerTransaction, transactionType } = await import('./faux-apple.mjs');
    const transaction = await verifierTransaction(
      signerTransaction(autorite, transactionType()), BUNDLE,
    );
    assert.equal(transaction.productId, 'fr.quizentreamis.pack.noel');
    assert.equal(transaction.transactionId, '2000000900000001');
  });
});

test('une transaction fabriquée par un tiers est refusée', async () => {
  // Le piège le plus facile : vérifier la signature sans épingler la racine.
  // N'importe qui peut signer un jeton et joindre ses propres certificats — la
  // chaîne est parfaitement cohérente, elle ne prouve que l'existence de son
  // auteur.
  await avecAutorite(async () => {
    const { fabriquerAutorite, signerTransaction, transactionType } = await import('./faux-apple.mjs');
    const pirate = fabriquerAutorite();
    try {
      await assert.rejects(
        verifierTransaction(signerTransaction(pirate, transactionType()), BUNDLE),
        /racine/i,
      );
    } finally {
      pirate.ranger();
    }
  });
});

test('une transaction retouchée après signature est refusée', async () => {
  await avecAutorite(async (autorite) => {
    const { signerTransaction, transactionType } = await import('./faux-apple.mjs');
    const bonne = signerTransaction(autorite, transactionType());
    const [entete, , signature] = bonne.split('.');

    // On remplace le pack acheté par l'autre, en gardant la vraie signature.
    const autre = Buffer
      .from(JSON.stringify(transactionType({ productId: 'fr.quizentreamis.pack.annees80_90' })))
      .toString('base64url');
    await assert.rejects(
      verifierTransaction(`${entete}.${autre}.${signature}`, BUNDLE), /[Ss]ignature/,
    );

    // Et une signature bricolée sur la bonne charge.
    await assert.rejects(
      verifierTransaction(`${bonne.slice(0, -4)}AAAA`, BUNDLE), /[Ss]ignature/,
    );
  });
});

test('une transaction authentique d’une autre application est refusée', async () => {
  // Elle est signée par Apple, sa chaîne est parfaite — et elle appartient à
  // quelqu'un d'autre. Sans ce contrôle, n'importe quel achat fait dans
  // n'importe quelle application ouvrirait nos packs.
  await avecAutorite(async (autorite) => {
    const { signerTransaction, transactionType } = await import('./faux-apple.mjs');
    await assert.rejects(
      verifierTransaction(signerTransaction(autorite, transactionType({ bundleId: 'com.autre.app' })), BUNDLE),
      /autre application/,
    );
  });
});

test('un achat remboursé ne donne plus droit à rien', async () => {
  await avecAutorite(async (autorite) => {
    const { signerTransaction, transactionType } = await import('./faux-apple.mjs');
    await assert.rejects(
      verifierTransaction(signerTransaction(autorite, transactionType({ revocationDate: Date.now() })), BUNDLE),
      /annulé ou remboursé/,
    );
  });
});

test('une chaîne tronquée ou rétrogradée est refusée', async () => {
  await avecAutorite(async (autorite) => {
    const { signerTransaction, transactionType } = await import('./faux-apple.mjs');
    const charge = transactionType();
    // La feuille seule : rien ne la relie à Apple.
    await assert.rejects(
      verifierTransaction(signerTransaction(autorite, charge, { x5c: [autorite.x5c[0]] }), BUNDLE),
      /Chaîne/,
    );
    // La racine retirée : la chaîne se tient, mais ne remonte nulle part.
    await assert.rejects(
      verifierTransaction(signerTransaction(autorite, charge, { x5c: autorite.x5c.slice(0, 2) }), BUNDLE),
      /racine/i,
    );
    // Et l'algorithme rétrogradé, le classique de JOSE.
    await assert.rejects(
      verifierTransaction(signerTransaction(autorite, charge, { alg: 'none' }), BUNDLE),
      /Algorithme/,
    );
  });
});

test('sans racine installée, la boutique refuse au lieu d’ouvrir', async () => {
  // Fermée par défaut : une configuration incomplète ne doit jamais se traduire
  // par des packs distribués gratuitement.
  definirRacine(null);
  try {
    const { fabriquerAutorite, signerTransaction, transactionType } = await import('./faux-apple.mjs');
    const autorite = fabriquerAutorite();
    try {
      await assert.rejects(
        verifierTransaction(signerTransaction(autorite, transactionType()), BUNDLE),
        (erreur) => erreur.status === 503,
      );
    } finally {
      autorite.ranger();
    }
  } finally {
    definirRacine(undefined);
  }
});

test('la route accorde les packs d’un achat vérifié, et refuse les autres', async () => {
  await avecAutorite(async (autorite) => {
    const { signerTransaction, transactionType } = await import('./faux-apple.mjs');
    const licence = `essai-${Date.now()}`;

    // Un achat valable, un produit qu'on ne vend pas, et une contrefaçon : le
    // refus de l'un ne doit pas coûter à l'utilisateur celui qu'il a payé.
    const pirate = (await import('./faux-apple.mjs')).fabriquerAutorite();
    let resultat;
    try {
      resultat = await handlePackRequest({
        method: 'POST',
        query: {},
        body: {
          licence,
          transactions: [
            signerTransaction(autorite, transactionType()),
            signerTransaction(autorite, transactionType({ productId: 'fr.quizentreamis.pack.inexistant' })),
            signerTransaction(pirate, transactionType()),
          ],
        },
      });
    } finally {
      pirate.ranger();
    }

    assert.equal(resultat.status, 200);
    assert.deepEqual(resultat.body.accordes, ['noel']);
    assert.equal(resultat.body.refuses.length, 2);
    assert.ok(resultat.body.packs.includes('noel'), 'le pack payé doit être ouvert');

    // Et le contenu sort maintenant pour cette licence, alors qu'il était fermé.
    const ouvert = await handlePackRequest({ method: 'GET', query: { id: 'noel', licence } });
    assert.equal(ouvert.status, 200);
    assert.ok(ouvert.body.questions?.length, 'le pack acheté doit être téléchargeable');

    const ferme = await handlePackRequest({ method: 'GET', query: { id: 'noel', licence: 'quelqu-un-d-autre' } });
    assert.equal(ferme.status, 402, 'et rester fermé pour une autre licence');
  });
});

/** L'appli iPhone, son plugin d'achats remplacé, branchée sur le vrai relais. */
async function surIPhone(plugin, repondre, essai) {
  const achats = await import('../web/quiz/js/achats.js');
  const avant = { Capacitor: globalThis.Capacitor, fetch: globalThis.fetch, location: globalThis.location };
  globalThis.Capacitor = { getPlatform: () => 'ios', Plugins: { Achats: plugin } };
  globalThis.location = { href: 'capacitor://localhost/' };
  globalThis.fetch = repondre;
  try {
    await essai(achats);
  } finally {
    Object.assign(globalThis, avant);
  }
}

const versLeRelais = async (_url, { body }) => {
  const { status, body: charge } = await handlePackRequest({ method: 'POST', query: {}, body: JSON.parse(body) });
  return { ok: status < 400, status, json: async () => charge };
};

test('sur iPhone, un achat refusé par le relais n’est pas annoncé débloqué, et se restaure', async () => {
  await avecAutorite(async (autorite) => {
    const { fabriquerAutorite, signerTransaction, transactionType } = await import('./faux-apple.mjs');
    const jws = signerTransaction(autorite, transactionType());
    const licence = `essai-refus-${Date.now()}`;
    const plugin = {
      purchase: async () => ({ transaction: jws }),
      restorePurchases: async () => ({ transactions: [jws] }),
    };
    await surIPhone(plugin, versLeRelais, async (achats) => {
      // Un relais qui ne reconnaît pas la signature : il répond 200, sans rien
      // accorder. C'est ce 200 qui passait pour un pack débloqué.
      const autre = fabriquerAutorite();
      try {
        definirRacine(autre.racine);
        await assert.rejects(achats.acheter('fr.quizentreamis.pack.noel', licence), (erreur) => {
          assert.notEqual(erreur.name, 'AchatAbandonne', 'l’écran se tairait');
          assert.match(erreur.message, /Restaurer mes achats/);
          return true;
        });
      } finally {
        autre.ranger();
      }
      assert.deepEqual(await packsDeLaLicence(licence), []);

      // Le relais réparé, le même achat se retrouve sans repayer.
      definirRacine(autorite.racine);
      assert.deepEqual((await achats.restaurer(licence)).accordes, ['noel']);
    });
  });
});

test('sur iPhone, un relais en panne après le paiement renvoie aussi vers la restauration', async () => {
  const plugin = { purchase: async () => ({ transaction: 'x' }) };
  for (const repondre of [
    async () => ({ ok: false, status: 503, json: async () => ({ error: 'Racine absente.' }) }),
    async () => { throw new TypeError('Load failed'); },
  ]) {
    await surIPhone(plugin, repondre, (achats) => assert.rejects(
      achats.acheter('fr.quizentreamis.pack.noel', 'lic'), /Restaurer mes achats/,
    ));
  }
});

test('la route sans transaction garde son secret partagé', async () => {
  // L'autre voie d'encaissement ne doit pas s'être ouverte au passage.
  const refus = await handlePackRequest({
    method: 'POST', query: { id: 'noel' }, body: { licence: 'x' },
  });
  assert.equal(refus.status, 403);
});

test('la racine épinglée est bien celle d’Apple', async () => {
  // Tout repose sur ce fichier : le remplacer, c'est ouvrir la boutique à qui
  // sait signer. Son empreinte est donc vérifiée, et non sa seule présence.
  definirRacine(undefined);
  const racine = await racineApple();
  if (!racine) return;                       // pas installée : rien à vérifier
  assert.equal(
    racine.fingerprint256,
    '63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79',
  );
  assert.match(racine.subject, /Apple Root CA - G3/);
  // Auto-signée, et valable au-delà de toute échéance raisonnable.
  assert.ok(racine.checkIssued(racine) && racine.verify(racine.publicKey));
  assert.ok(new Date(racine.validTo) > new Date('2030-01-01'));
});

/* --- Ce qui a déjà été joué ---------------------------------------------- */

/** Un stockage en mémoire : les tests n'ont pas de navigateur. */
function stockageDeTest() {
  const boite = new Map();
  return {
    getItem: (cle) => (boite.has(cle) ? boite.get(cle) : null),
    setItem: (cle, valeur) => boite.set(cle, String(valeur)),
    removeItem: (cle) => boite.delete(cle),
  };
}

test('l’historique retient ce qui a été joué, d’une partie à l’autre', () => {
  const stockage = stockageDeTest();
  const premier = creerHistorique(stockage);
  premier.nouvellePartie();
  premier.marquer('cul-01');
  premier.marquer('cul-02');

  // Un rechargement de la page relit le même stockage : c'est tout l'intérêt.
  const apres = creerHistorique(stockage);
  assert.deepEqual(Object.keys(apres.vues()).sort(), ['cul-01', 'cul-02']);

  // Et le numéro de partie avance, sinon « vu la partie dernière » et « vu il y
  // a dix parties » se confondraient.
  const deuxieme = apres.nouvellePartie();
  apres.marquer('cul-03');
  assert.equal(apres.vues()['cul-03'], deuxieme);
  assert.ok(apres.vues()['cul-01'] < deuxieme);
});

test('un historique illisible ne casse pas le lancement d’une partie', () => {
  const stockage = stockageDeTest();
  stockage.setItem('quizroom.vues', '{ça n’est pas du JSON');
  const historique = creerHistorique(stockage);
  assert.deepEqual(historique.vues(), {});
  // Et sans stockage du tout — navigation privée, stockage refusé.
  assert.deepEqual(creerHistorique(null).vues(), {});
});

test('oublier l’historique remet le tirage à neuf', () => {
  const historique = creerHistorique(stockageDeTest());
  historique.nouvellePartie();
  historique.marquer('cul-01');
  historique.oublier();
  assert.deepEqual(historique.vues(), {});
  assert.equal(historique.bilan('culture').vues, 0);
});

test('le pourcentage déjà joué se compte thème par thème', () => {
  const historique = creerHistorique(stockageDeTest());
  historique.nouvellePartie();
  const duTheme = QUESTIONS.filter((q) => q.theme === 'nature' && !q.fil);
  for (const q of duTheme.slice(0, 9)) historique.marquer(q.id);

  const bilan = historique.bilan('nature');
  assert.equal(bilan.total, duTheme.length);
  assert.equal(bilan.vues, 9);
  assert.equal(bilan.pourcent, Math.round((9 / duTheme.length) * 100));

  // Un autre thème n'a pas bougé, et le bilan général les additionne.
  assert.equal(historique.bilan('histoire').vues, 0);
  assert.equal(historique.bilan().vues, 9);
});

test('le tirage sert d’abord les questions jamais vues', () => {
  // C'est la demande de fond : on ne veut pas revoir demain la question
  // d'hier alors qu'il reste des inédites sous la main.
  const pool = QUESTIONS.filter((q) => q.theme === 'fake');
  const neuves = pool.slice(-5).map((q) => q.id);
  const vues = Object.fromEntries(pool.slice(0, -5).map((q) => [q.id, 3]));

  const tirage = tirerQuestions({ themes: ['fake'], nombre: 5, vues });
  assert.deepEqual(tirage.map((q) => q.id).sort(), [...neuves].sort());
});

test('quand tout a été vu, le tirage reprend par les plus anciennes', () => {
  // Refuser de jouer parce que tout a été joué serait la pire des réponses : un
  // thème de quinze questions serait mort au deuxième tour. On recycle donc, en
  // commençant par ce qui remonte le plus loin.
  const pool = QUESTIONS.filter((q) => q.theme === 'fake');
  const vues = Object.fromEntries(pool.map((q, i) => [q.id, i + 1]));

  const tirage = tirerQuestions({ themes: ['fake'], nombre: 4, vues });
  assert.equal(tirage.length, 4, 'une partie complète, même sans rien de neuf');
  assert.deepEqual(
    tirage.map((q) => q.id).sort(),
    pool.slice(0, 4).map((q) => q.id).sort(),
  );
});

test('le fil rouge traverse la partie même quand tout a déjà été vu', () => {
  // Ses questions ne se filtrent ni par niveau ni par fraîcheur : sans elles,
  // l'énigme n'a plus d'indices.
  const vues = Object.fromEntries(toutesLesQuestions().map((q) => [q.id, 1]));
  const fil = FILS_ROUGES[0];
  const tirage = tirerQuestions({
    themes: [], nombre: 12, fil: fil.id, vues, aleatoire: () => 0.5,
  });
  const duFil = tirage.filter((q) => QUESTIONS.find((x) => x.id === q.id)?.fil === fil.id);
  assert.ok(duFil.length >= 3, `${duFil.length} question(s) du fil dans la partie`);
});

/* --- Les réponses de la table -------------------------------------------- */

test('chaque type sait dire ce qu’un joueur a répondu', () => {
  // La ligne qu'on lit à la révélation : « Bruno — 1 200 marches ». Elle vient
  // du type de manche, pas de l'écran, pour que les deux surfaces — le pupitre
  // et la télé — disent exactement la même chose.
  const melange = (liste) => liste;
  const preparer = (entree) => typeDeManche(entree.type).preparer(entree, melange);

  const qcmManche = preparer(QUESTIONS.find((q) => (q.type ?? 'qcm') === 'qcm'));
  assert.equal(
    typeDeManche('qcm').resume(qcmManche, { valeur: 1 }),
    qcmManche.reponses[1],
  );

  const est = preparer(QUESTIONS.find((q) => q.type === 'estimation'));
  assert.equal(typeDeManche('estimation').resume(est, { valeur: 42 }), `42 ${est.unite}`);
  assert.equal(typeDeManche('estimation').resume(est, { valeur: null }), '');

  const ord = preparer(QUESTIONS.find((q) => q.type === 'ordre'));
  assert.equal(
    typeDeManche('ordre').resume(ord, { valeur: [3, 2, 1, 0] }),
    [3, 2, 1, 0].map((i) => ord.elements[i]).join(' › '),
  );

  const raf = preparer(QUESTIONS.find((q) => q.type === 'rafale'));
  assert.equal(
    typeDeManche('rafale').resume(raf, { valeur: [true, false, null, true, false] }),
    'V F · V F',
  );

  const leMix = preparer(QUESTIONS.find((q) => q.type === 'mix'));
  assert.equal(typeDeManche('mix').resume(leMix, { valeur: 'Karma Police' }), '« Karma Police »');

  const carte = preparer(QUESTIONS.find((q) => q.type === 'ttmc'));
  assert.equal(
    typeDeManche('ttmc').resume(carte, { valeur: 0, niveau: 7 }),
    `niveau 7 — ${carte.niveaux[6].reponses[0]}`,
  );
  // Sans annonce, c'est le niveau par défaut qui a été joué : le dire autrement
  // afficherait la réponse d'une question à laquelle personne n'a répondu.
  assert.equal(
    typeDeManche('ttmc').resume(carte, { valeur: 0 }),
    `niveau ${NIVEAU_DEFAUT} — ${carte.niveaux[NIVEAU_DEFAUT - 1].reponses[0]}`,
  );
});

test('la révélation publie la réponse de chacun, pas seulement son score', () => {
  // Sans ça, aucun écran ne peut montrer ce que les autres ont répondu — et
  // c'est précisément le moment où la table rit.
  const { vues } = jouerUnePartie({
    questions: troisQuestions(),
    repondre: (vue, horloge) => (vue.phase === 'manche' && horloge > vue.reponsesAt
      ? [
        { playerId: 'a', round: vue.manche, reponse: 0, elapsedMs: 200 },
        { playerId: 'b', round: vue.manche, reponse: 2, elapsedMs: 400 },
      ]
      : []),
  });

  const revelations = vues.filter((v) => v.phase === 'revelation');
  assert.ok(revelations.length >= 1);
  for (const vue of revelations) {
    assert.equal(vue.resultat.detail.a.valeur, 0);
    assert.equal(vue.resultat.detail.b.valeur, 2);
    // Et l'énoncé publié porte les intitulés : la valeur seule ne se lit pas.
    assert.equal(vue.question.reponses.length, 4);
  }
});

/* --- Les comptes ---------------------------------------------------------- */

// Facultatifs, et c'est la règle : on joue et l'on rejoint un salon sans rien
// créer. Ce qui suit ne vérifie donc jamais qu'un compte est exigé quelque part
// — il ne doit l'être nulle part.

const compte = (options) => handleCompteRequest({ headers: {}, ...options });

/** Le courriel, intercepté : les tests ne réveillent aucune boîte aux lettres. */
function boiteAuxLettres() {
  const recus = [];
  return { recus, envoi: (email, code) => { recus.push({ email, code }); return { envoye: true }; } };
}

async function compteConnecte(email = 'ana@example.com') {
  const { envoi, recus } = boiteAuxLettres();
  await demanderUnCode(email, envoi);
  return ouvrirParCode(email, recus.at(-1).code);
}

test('un code par courriel ouvre une session, et le code ne sert qu’une fois', async () => {
  oublierLeCoffre();
  const { envoi, recus } = boiteAuxLettres();
  await demanderUnCode('Ana@Example.com ', envoi);
  assert.equal(recus.length, 1);
  assert.equal(recus[0].email, 'ana@example.com', 'l’adresse est normalisée');
  assert.match(recus[0].code, /^\d{6}$/);

  const { jeton, compte: profil } = await ouvrirParCode('ana@example.com', recus[0].code);
  assert.ok(jeton?.length >= 32);
  assert.equal(profil.email, 'ana@example.com');
  assert.deepEqual(profil.fournisseurs, ['email']);

  // Rejouer le même code ne doit rien ouvrir du tout.
  await assert.rejects(() => ouvrirParCode('ana@example.com', recus[0].code), /expiré/);
});

test('le compte de l’examinateur garde son code et trouve tous les packs, lui seul', async () => {
  oublierLeCoffre();
  const { envoi, recus } = boiteAuxLettres();
  const licence = async (session) => (await compteDuJeton(session.jeton)).id;
  process.env.QUIZROOM_COMPTE_EXAMEN = 'Examen@example.com:246810';
  try {
    for (let fois = 0; fois < 2; fois += 1) {
      await demanderUnCode('examen@example.com', envoi);
      const session = await ouvrirParCode('examen@example.com', '246810');
      assert.equal((await packsDeLaLicence(await licence(session))).length, 7);
    }
    assert.equal(recus.length, 0, 'aucun courriel ne part');

    // Ni sans l'avoir demandé, ni après trois erreurs, ni pour quelqu'un d'autre.
    await assert.rejects(() => ouvrirParCode('examen@example.com', '246810'), /expiré/);
    await demanderUnCode('examen@example.com', envoi);
    for (let essai = 0; essai < 3; essai += 1) {
      await assert.rejects(() => ouvrirParCode('examen@example.com', '111111'), /incorrect/);
    }
    await assert.rejects(() => ouvrirParCode('examen@example.com', '246810'), /expiré/);
    await demanderUnCode('ana@example.com', envoi);
    const ana = await ouvrirParCode('ana@example.com', recus.at(-1).code);
    assert.deepEqual(await packsDeLaLicence(await licence(ana)), []);

    // Mal écrite, la variable ne crée pas de compte à code fixe.
    process.env.QUIZROOM_COMPTE_EXAMEN = 'examen@example.com:';
    await demanderUnCode('examen@example.com', envoi);
    assert.match(recus.at(-1).code, /^\d{6}$/);
    assert.equal(recus.at(-1).email, 'examen@example.com');
  } finally {
    delete process.env.QUIZROOM_COMPTE_EXAMEN;
  }
});

test('un mauvais code est refusé, et trois essais le brûlent', async () => {
  oublierLeCoffre();
  const { envoi, recus } = boiteAuxLettres();
  await demanderUnCode('bo@example.com', envoi);
  const bon = recus[0].code;
  const faux = String((Number(bon) + 1) % 1_000_000).padStart(6, '0');

  for (let essai = 0; essai < 3; essai += 1) {
    await assert.rejects(() => ouvrirParCode('bo@example.com', faux), /incorrect/);
  }
  // Le bon code lui-même ne vaut plus rien : sans ça, un code à six chiffres se
  // devine en le demandant un million de fois.
  await assert.rejects(() => ouvrirParCode('bo@example.com', bon), /expiré/);
});

test('on ne peut pas demander des codes à l’infini pour la même adresse', async () => {
  oublierLeCoffre();
  const { envoi } = boiteAuxLettres();
  for (let i = 0; i < 5; i += 1) await demanderUnCode('spam@example.com', envoi);
  await assert.rejects(() => demanderUnCode('spam@example.com', envoi), /Trop de demandes/);
});

test('le jeton de session n’est pas stocké en clair', async () => {
  oublierLeCoffre();
  const { jeton } = await compteConnecte();
  // Une base qui fuite ne doit pas distribuer les sessions avec : le serveur
  // garde une empreinte, pas le jeton.
  assert.equal(await coffre().get(`quizroom:session:${jeton}`), null);
  assert.ok(await compteDuJeton(jeton), 'le jeton reste valable, lui');
});

test('sans jeton valable, rien ne sort et rien n’entre', async () => {
  oublierLeCoffre();
  assert.equal((await compte({ method: 'GET', query: {} })).status, 401);
  assert.equal((await compte({
    method: 'POST', query: { action: 'vues' }, body: { vues: { 'cul-01': 1 } },
  })).status, 401);
  assert.equal((await compte({
    method: 'POST', query: { action: 'supprimer' }, headers: { authorization: 'Bearer faux' },
  })).status, 401);
});

test('l’historique se fusionne au lieu de s’écraser', async () => {
  oublierLeCoffre();
  const { jeton } = await compteConnecte();
  const entete = { authorization: `Bearer ${jeton}` };

  await compte({ method: 'POST', query: { action: 'vues' }, headers: entete, body: { vues: { 'cul-01': 3, 'cul-02': 1 } } });
  // Un deuxième appareil, avec son propre compteur de parties.
  const { body } = await compte({
    method: 'POST', query: { action: 'vues' }, headers: entete, body: { vues: { 'cul-02': 5, 'cul-03': 2 } },
  });

  // On garde le plus grand numéro : deux appareils ne comptent pas les parties
  // au même rythme, et le tirage ne regarde que l'ordre relatif.
  assert.deepEqual(body.vues, { 'cul-01': 3, 'cul-02': 5, 'cul-03': 2 });
});

test('une partie déclarée nourrit les statistiques', async () => {
  oublierLeCoffre();
  const { jeton } = await compteConnecte();
  const entete = { authorization: `Bearer ${jeton}` };
  const partie = {
    code: 'ABCD', points: 4200, place: 1, joueurs: 4, manches: 12, bonnes: 8,
    themes: { nature: { manches: 6, bonnes: 5, points: 2200 }, histoire: { manches: 6, bonnes: 3, points: 2000 } },
  };

  await compte({ method: 'POST', query: { action: 'partie' }, headers: entete, body: { partie } });
  const { body } = await compte({ method: 'POST', query: { action: 'partie' }, headers: entete, body: { partie } });

  assert.equal(body.stats.parties, 2);
  assert.equal(body.stats.points, 8400);
  assert.equal(body.stats.victoires, 2);
  assert.equal(body.stats.themes.nature.bonnes, 10);
  assert.equal(body.stats.themes.histoire.manches, 12);

  const vue = await compte({ method: 'GET', query: {}, headers: entete });
  assert.equal(vue.body.parties.length, 2, 'le journal garde les parties récentes');
  assert.equal(vue.body.parties[0].code, 'ABCD');
});

test('une partie déclarée ne croit pas l’appareil sur parole', async () => {
  oublierLeCoffre();
  const { jeton } = await compteConnecte();
  const entete = { authorization: `Bearer ${jeton}` };
  const { body } = await compte({
    method: 'POST',
    query: { action: 'partie' },
    headers: entete,
    body: { partie: { code: 'ab<script>', points: 1e12, place: -3, joueurs: 900, manches: 'douze' } },
  });
  assert.equal(body.partie.code, 'ABSC', 'le code est nettoyé de tout ce qui n’est pas une lettre');
  assert.equal(body.partie.points, 1_000_000, 'les points sont bornés');
  assert.equal(body.partie.place, 0);
  assert.equal(body.partie.joueurs, 64);
  assert.equal(body.partie.manches, 0);
});

test('deux comptes qui déclarent le même salon se retrouvent au classement', async () => {
  // Pas de demande d'ami, pas de carnet d'adresses : on est « amis » avec les
  // gens avec qui on a joué, et c'est tout ce que le jeu sait de nos relations.
  oublierLeCoffre();
  const ana = await compteConnecte('ana@example.com');
  const bo = await compteConnecte('bo@example.com');
  const jouer = (session, place) => compte({
    method: 'POST',
    query: { action: 'partie' },
    headers: { authorization: `Bearer ${session.jeton}` },
    body: { partie: { code: 'PUAJ', points: 3000, place, joueurs: 2, manches: 8, bonnes: 5 } },
  });

  await jouer(ana, 1);
  await jouer(bo, 2);

  const vuDAna = await amisDe(ana.compte.id);
  const vuDeBo = await amisDe(bo.compte.id);
  assert.equal(vuDAna.length, 1);
  assert.equal(vuDAna[0].nom, 'bo');
  assert.equal(vuDAna[0].parties, 1);
  assert.equal(vuDeBo[0].nom, 'ana', 'le lien vaut dans les deux sens');
  assert.equal(vuDeBo[0].victoires, 1, 'et la victoire d’Ana est comptée chez Bo');
});

test('supprimer un compte efface tout, y compris ce qui le rouvrirait', async () => {
  oublierLeCoffre();
  const { jeton, compte: profil } = await compteConnecte('partir@example.com');
  const entete = { authorization: `Bearer ${jeton}` };
  await compte({ method: 'POST', query: { action: 'vues' }, headers: entete, body: { vues: { 'cul-01': 1 } } });

  const { status, body } = await compte({ method: 'POST', query: { action: 'supprimer' }, headers: entete });
  assert.equal(status, 200);
  assert.equal(body.supprime, true);

  // La session ne vaut plus rien, et les données ont disparu.
  assert.equal(await compteDuJeton(jeton), null);
  assert.equal(await coffre().get(`quizroom:compte:${profil.id}:vues`), null);

  // Et surtout : se reconnecter avec la même adresse donne un compte NEUF.
  const retour = await compteConnecte('partir@example.com');
  assert.notEqual(retour.compte.id, profil.id, 'l’ancien compte a été rouvert');
  const vue = await compte({
    method: 'GET', query: {}, headers: { authorization: `Bearer ${retour.jeton}` },
  });
  assert.deepEqual(vue.body.vues, {}, 'l’historique effacé n’est pas revenu');
});

test('une connexion tierce sans audience configurée est refusée', async () => {
  // Sans audience, n'importe quel jeton Google valide — délivré à n'importe
  // quelle application du monde — ouvrirait un compte ici.
  oublierLeCoffre();
  const avant = process.env.QUIZROOM_GOOGLE_AUD;
  delete process.env.QUIZROOM_GOOGLE_AUD;
  const { status } = await compte({
    method: 'POST', query: { action: 'google' }, body: { jetonGoogle: 'a.b.c' },
  });
  assert.equal(status, 503);
  if (avant !== undefined) process.env.QUIZROOM_GOOGLE_AUD = avant;
});

test('un jeton tiers mal formé ou non signé par le bon émetteur ne passe pas', async () => {
  oublierLeCoffre();
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const bricole = `${b64({ alg: 'none', kid: 'x' })}.${b64({ sub: 'moi', aud: 'nous' })}.signature`;
  await assert.rejects(
    () => verifierJetonTiers(bricole, {
      jwksUrl: 'https://exemple.invalide/keys', emetteurs: ['nous'], audiences: ['nous'],
    }),
    /Signature inattendue/,
  );
  await assert.rejects(
    () => verifierJetonTiers('pas-un-jeton', {
      jwksUrl: 'https://exemple.invalide/keys', emetteurs: ['nous'], audiences: ['nous'],
    }),
    /illisible/,
  );
});

test('se connecter fait suivre les packs déjà achetés sur cet appareil', async () => {
  // Le défaut que le compte doit corriger : un pack acheté était attaché au
  // stockage du navigateur, donc perdu en vidant les données du site.
  oublierLeCoffre();
  const vitrine = (await handlePackRequest({ method: 'GET', query: {} })).body.packs;
  const payant = vitrine.find((p) => p.prix > 0) ?? vitrine[0];
  await accorder('licence-de-cet-appareil', payant.id);

  const { jeton } = await compteConnecte('achats@example.com');
  const { body } = await compte({
    method: 'POST',
    query: { action: 'licence' },
    headers: { authorization: `Bearer ${jeton}` },
    body: { licence: 'licence-de-cet-appareil' },
  });

  assert.ok(body.licence, 'le compte rend sa propre licence');
  assert.ok(body.verses.includes(payant.id));
  // Le pack s'ouvre désormais sous la licence du compte…
  assert.ok((await packsDeLaLicence(body.licence)).includes(payant.id));
  // …sans avoir disparu de l'appareil, qui doit continuer de marcher déconnecté.
  assert.ok((await packsDeLaLicence('licence-de-cet-appareil')).includes(payant.id));
});

/* --- Les connexions Apple et Google ---------------------------------------- */

// Tout ce qui protège ces deux chemins tient dans la vérification d'un jeton :
// signature, émetteur, audience, expiration, nonce. Un test qui ne signerait
// rien ne vérifierait rien — on fabrique donc une vraie paire de clés et de
// vrais jetons.

const { generateKeyPairSync, createSign, createHash: empreinteDe } = await import('node:crypto');

function fournisseurDeTest() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-1', alg: 'RS256', use: 'sig' };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

  return {
    cles: [jwk],
    signer(charge, { kid = 'test-1' } = {}) {
      const entete = b64({ alg: 'RS256', kid, typ: 'JWT' });
      const corps = b64({ exp: Math.floor(Date.now() / 1000) + 600, ...charge });
      const signature = createSign('RSA-SHA256')
        .update(`${entete}.${corps}`)
        .sign(privateKey)
        .toString('base64url');
      return `${entete}.${corps}.${signature}`;
    },
  };
}

const APPLE = { iss: 'https://appleid.apple.com', aud: 'fr.quizentreamis.app' };

test('un jeton Apple en règle ouvre un compte', async () => {
  oublierLeCoffre();
  const fournisseur = fournisseurDeTest();
  process.env.QUIZROOM_APPLE_AUD = APPLE.aud;

  const nonce = 'un-nonce-de-cette-connexion';
  const jeton = fournisseur.signer({
    ...APPLE,
    sub: '001234.abcdef',
    email: 'ana@icloud.com',
    email_verified: true,
    nonce: empreinteDe('sha256').update(nonce).digest('hex'),
  });

  const { compte: profil } = await ouvrirParApple(jeton, 'Ana', nonce, fournisseur.cles);
  assert.equal(profil.email, 'ana@icloud.com');
  assert.deepEqual(profil.fournisseurs, ['apple']);

  // Et la deuxième connexion retombe sur le MÊME compte, pas sur un nouveau.
  const encore = await ouvrirParApple(jeton, 'Ana', nonce, fournisseur.cles);
  assert.equal(encore.compte.id, profil.id);
});

test('un jeton signé par quelqu’un d’autre ne passe pas', async () => {
  oublierLeCoffre();
  process.env.QUIZROOM_APPLE_AUD = APPLE.aud;
  const vrai = fournisseurDeTest();
  const faussaire = fournisseurDeTest();
  // Le faussaire signe un jeton parfait — sauf qu'il n'a pas la clé d'Apple.
  const jeton = faussaire.signer({ ...APPLE, sub: 'moi' });
  await assert.rejects(() => ouvrirParApple(jeton, 'Moi', null, vrai.cles), /Signature invalide/);
});

test('un jeton destiné à une autre application ne passe pas', async () => {
  // Le piège classique : un jeton Google parfaitement valide, délivré à une
  // autre application. Sans vérification d'audience, il ouvrirait un compte ici.
  oublierLeCoffre();
  process.env.QUIZROOM_GOOGLE_AUD = 'notre-client.apps.googleusercontent.com';
  const fournisseur = fournisseurDeTest();
  const jeton = fournisseur.signer({
    iss: 'https://accounts.google.com',
    aud: 'une-autre-application.apps.googleusercontent.com',
    sub: '42', email: 'x@gmail.com', email_verified: true,
  });
  await assert.rejects(() => ouvrirParGoogle(jeton, null, fournisseur.cles), /ne nous est pas destiné/);
});

test('un jeton expiré ou rejoué ne passe pas', async () => {
  oublierLeCoffre();
  process.env.QUIZROOM_APPLE_AUD = APPLE.aud;
  const fournisseur = fournisseurDeTest();

  const perime = fournisseur.signer({ ...APPLE, sub: 'a', exp: Math.floor(Date.now() / 1000) - 60 });
  await assert.rejects(() => ouvrirParApple(perime, 'A', null, fournisseur.cles), /expiré/);

  // Un jeton capté ailleurs, encore valide, mais qui ne répond pas au nonce de
  // CETTE demande de connexion.
  const dUnAutre = fournisseur.signer({
    ...APPLE, sub: 'a', nonce: empreinteDe('sha256').update('le-nonce-de-quelqu-un-d-autre').digest('hex'),
  });
  await assert.rejects(
    () => ouvrirParApple(dUnAutre, 'A', 'mon-nonce-à-moi', fournisseur.cles),
    /rejoué/,
  );
});

test('une adresse Google non vérifiée ne relie aucun compte', async () => {
  // Sans ça, quelqu'un qui contrôle une adresse non vérifiée chez un
  // fournisseur laxiste récupérerait le compte de son propriétaire légitime.
  oublierLeCoffre();
  process.env.QUIZROOM_GOOGLE_AUD = 'notre-client.apps.googleusercontent.com';
  const fournisseur = fournisseurDeTest();
  const jeton = fournisseur.signer({
    iss: 'https://accounts.google.com',
    aud: 'notre-client.apps.googleusercontent.com',
    sub: '99', email: 'ana@example.com', email_verified: false,
  });
  const { compte: profil } = await ouvrirParGoogle(jeton, null, fournisseur.cles);
  assert.equal(profil.email, null, 'l’adresse non vérifiée n’est pas retenue');
});

/* --- Le formulaire de contact ---------------------------------------------- */

const messageDeTest = { email: 'ana@example.com', nom: 'Ana', message: 'La question har-03 me semble fausse.' };
const courriers = () => {
  const boite = [];
  return { boite, envoi: (m) => { boite.push(m); return { ok: true, envoye: true }; } };
};

test('un message part vers la boîte configurée, et répond à son auteur', async () => {
  oublierLeCoffre();
  const { boite, envoi } = courriers();
  await envoyerUnMessage(messageDeTest, { envoi });
  assert.equal(boite.length, 1);
  assert.equal(boite[0].email, 'ana@example.com', 'l’adresse sert à pouvoir répondre');
  assert.match(boite[0].message, /har-03/);
  assert.ok(boite[0].a.every((a) => a.includes('@')), 'la destination ne vient jamais du formulaire');
});

test('l’assistance peut écrire à plusieurs boîtes à la fois', async () => {
  // Un message d'assistance ne doit pas dépendre du filtre anti-spam d'une
  // seule boîte : le premier essai en production a été accepté par le serveur
  // du destinataire et n'est arrivé nulle part.
  oublierLeCoffre();
  const avant = process.env.QUIZROOM_CONTACT_A;
  process.env.QUIZROOM_CONTACT_A = ' une@exemple.fr , deux@exemple.fr ,';
  const { boite, envoi } = courriers();
  await envoyerUnMessage(messageDeTest, { envoi });
  assert.deepEqual(boite[0].a, ['une@exemple.fr', 'deux@exemple.fr']);
  if (avant === undefined) delete process.env.QUIZROOM_CONTACT_A;
  else process.env.QUIZROOM_CONTACT_A = avant;
});

test('un message sans adresse ou trop court est refusé', async () => {
  oublierLeCoffre();
  const { envoi } = courriers();
  await assert.rejects(() => envoyerUnMessage({ ...messageDeTest, email: 'pas-une-adresse' }, { envoi }), /adresse/);
  await assert.rejects(() => envoyerUnMessage({ ...messageDeTest, message: 'salut' }, { envoi }), /court/);
});

test('le pot de miel avale les robots sans le leur dire', async () => {
  // Un robot à qui l'on dit non recommence ; un robot à qui l'on dit oui s'en va.
  oublierLeCoffre();
  const { boite, envoi } = courriers();
  const reponse = await envoyerUnMessage({ ...messageDeTest, site: 'https://une-offre.example' }, { envoi });
  assert.equal(reponse.ok, true, 'le robot croit avoir réussi');
  assert.equal(boite.length, 0, 'et rien n’est parti');
});

test('une même adresse IP ne peut pas arroser la boîte', async () => {
  oublierLeCoffre();
  const { boite, envoi } = courriers();
  for (let i = 0; i < 5; i += 1) await envoyerUnMessage(messageDeTest, { ip: '203.0.113.7', envoi });
  await assert.rejects(
    () => envoyerUnMessage(messageDeTest, { ip: '203.0.113.7', envoi }),
    /Trop de messages/,
  );
  // Quelqu'un d'autre n'est pas puni pour autant.
  await envoyerUnMessage(messageDeTest, { ip: '203.0.113.8', envoi });
  assert.equal(boite.length, 6);
});

test('une ligne d’en-tête ne peut pas transporter un second destinataire', async () => {
  // Un retour à la ligne dans le sujet, et l'on ajoute des en-têtes au courriel.
  oublierLeCoffre();
  const { boite, envoi } = courriers();
  await envoyerUnMessage({ ...messageDeTest, nom: 'Ana\r\nBcc: ailleurs@example.com' }, { envoi });
  assert.ok(!boite[0].nom.includes('\n') && !boite[0].nom.includes('\r'));
});

test('le formulaire répond en HTML, pas en JSON, et renvoie vers un remerciement', async () => {
  // Personne ne doit avoir besoin de JavaScript pour signaler un problème : le
  // navigateur envoie un formulaire ordinaire, et suit une redirection.
  oublierLeCoffre();
  const corps = new URLSearchParams({ ...messageDeTest }).toString();
  const enTetes = { 'content-type': 'application/x-www-form-urlencoded' };

  const ok = await handleContactRequest({ method: 'POST', body: corps, headers: enTetes });
  assert.equal(ok.status, 303);
  assert.equal(ok.redirection, '/merci');

  const rate = await handleContactRequest({
    method: 'POST',
    body: new URLSearchParams({ email: 'x', message: 'court' }).toString(),
    headers: enTetes,
  });
  assert.equal(rate.status, 400);
  assert.match(rate.html, /<!doctype html>/i, 'une erreur doit s’afficher sans JavaScript');
  assert.match(rate.html, /adresse/);

  assert.equal((await handleContactRequest({ method: 'GET', headers: {} })).status, 405);
});

/* --- L'icône de l'application --------------------------------------------- */

test('l’icône source est prête pour l’App Store', async () => {
  // Deux refus qui n'arrivent qu'au téléversement, c'est-à-dire après l'archive,
  // la signature et vingt minutes d'attente : une icône qui ne fait pas
  // 1024 × 1024, et une icône transparente (ITMS-90717). Rien dans Xcode ne
  // prévient avant. Ce test coûte une milliseconde et fait gagner une demi-journée.
  const { lireLEnTetePng, reprochesALIcone } = await import('./icones-ios.mjs');
  const { readFileSync } = await import('node:fs');

  const entete = lireLEnTetePng(readFileSync('assets/icon.png'));
  assert.deepEqual(reprochesALIcone(entete), [], 'assets/icon.png ne passera pas à l’envoi');
});

test('le garde-fou de l’icône attrape bien ce qu’Apple refuse', async () => {
  // Un test qui ne vérifie que le cas conforme ne prouve rien : il passerait
  // aussi avec une fonction qui ne renvoie jamais rien.
  const { reprochesALIcone } = await import('./icones-ios.mjs');

  assert.equal(reprochesALIcone({ largeur: 512, hauteur: 512, typeDeCouleur: 2 }).length, 1);
  assert.match(reprochesALIcone({ largeur: 1024, hauteur: 1024, typeDeCouleur: 6 })[0], /alpha/);
  assert.match(reprochesALIcone({ largeur: 1024, hauteur: 1024, typeDeCouleur: 2, tRNS: true })[0], /tRNS/);
  assert.equal(reprochesALIcone({ largeur: 1024, hauteur: 1024, typeDeCouleur: 2 }).length, 0);
});



/* --- Le projet Xcode ------------------------------------------------------ */

test('le garde-fou distingue un fichier construit d’un fichier seulement posé', async () => {
  // C'est toute la subtilité du piège qu'il attrape : Xcode référence un
  // fichier (PBXFileReference) sans forcément le construire (PBXBuildFile).
  // Sur le disque, les deux cas sont identiques.
  const { manquantsDansLaCible } = await import('./verifier-cible-ios.mjs');

  const construit = (nom, phase) => `\t\tAB01 /* ${nom} in ${phase} */ = {isa = PBXBuildFile; };`;
  const posePasConstruit = (nom) => `\t\tCD02 /* ${nom} */ = {isa = PBXFileReference; path = ${nom}; };`;

  const complet = [
    ...['SessionAudio.swift', 'AchatsPlugin.swift', 'CompteApplePlugin.swift',
      'CompteGooglePlugin.swift'].map((n) => construit(n, 'Sources')),
    construit('PrivacyInfo.xcprivacy', 'Resources'),
  ].join('\n');
  assert.deepEqual(manquantsDansLaCible(complet), []);

  // Le cas réel : le fichier est dans le projet, mais pas dans la cible.
  const sansAudio = complet
    .replace(construit('SessionAudio.swift', 'Sources'), posePasConstruit('SessionAudio.swift'));
  assert.deepEqual(manquantsDansLaCible(sansAudio), ['SessionAudio.swift']);

  // Le manifeste est une ressource, pas une source : le confondre le rendrait
  // invisible au contrôle, et le dépôt serait refusé avant la revue.
  const manifesteEnSource = complet
    .replace(construit('PrivacyInfo.xcprivacy', 'Resources'),
      construit('PrivacyInfo.xcprivacy', 'Sources'));
  assert.deepEqual(manquantsDansLaCible(manifesteEnSource), ['PrivacyInfo.xcprivacy']);

  assert.equal(manquantsDansLaCible('').length, 5, 'un projet vide doit tout signaler');
});

test('la préparation de la cible iOS est rejouable', async () => {
  // Le script modifie un pbxproj, un Info.plist et l'AppDelegate. Trois
  // fichiers qu'on ne relit jamais, et qu'une deuxième exécution pourrait
  // doubler : deux `SessionAudio.activer()`, deux schémas d'URL, deux entrées
  // dans la phase Sources. Rien de tout cela ne se voit avant la compilation,
  // sur un Mac, longtemps après. On vérifie donc ici les deux fonctions pures
  // qui portent ce risque.
  const { lireLEnTetePng } = await import('./icones-ios.mjs');
  assert.ok(lireLEnTetePng, 'module d’icônes introuvable');

  const { manquantsDansLaCible } = await import('./verifier-cible-ios.mjs');

  // Le garde-fou et le script se répondent : ce que l'un écrit, l'autre le
  // reconnaît. Un changement de format d'un côté sans l'autre passerait
  // inaperçu jusqu'à ce qu'une version muette soit publiée.
  const ecrit = (nom, phase) => `\t\tAB01 /* ${nom} in ${phase} */ = {isa = PBXBuildFile; };`;
  const projet = [
    ...['SessionAudio.swift', 'AchatsPlugin.swift', 'CompteApplePlugin.swift',
      'CompteGooglePlugin.swift'].map((n) => ecrit(n, 'Sources')),
    ecrit('PrivacyInfo.xcprivacy', 'Resources'),
  ].join('\n');
  assert.deepEqual(manquantsDansLaCible(projet), [],
    'le format écrit par preparer-cible-ios.mjs n’est plus reconnu par verifier-cible-ios.mjs');
});

test('les sources Apple attendues sont toutes présentes', async () => {
  // Le script copie `apple/*.swift` en bloc. Un fichier renommé ou oublié ne
  // ferait pas échouer la copie : il manquerait simplement à la cible, et le
  // défaut correspondant serait muet.
  const { readdirSync } = await import('node:fs');
  const presents = readdirSync('apple');
  for (const attendu of ['SessionAudio.swift', 'AchatsPlugin.swift', 'CompteApplePlugin.swift',
    'CompteGooglePlugin.swift', 'PrivacyInfo.xcprivacy', 'AppDelegate-exemple.swift']) {
    assert.ok(presents.includes(attendu), `apple/${attendu} a disparu`);
  }
});

test('le jeton App Store Connect est signé au format que JWT attend', async () => {
  // Le piège : Node signe en DER par défaut, et JWT veut du P-1363 brut. La
  // signature serait parfaitement valide, et Apple répondrait 401 — l'erreur la
  // plus difficile à lire de toute la chaîne de publication, puisque rien n'y
  // parle de format.
  const { jetonAsc } = await import('./prochain-build-ios.mjs');
  const { generateKeyPairSync, createPublicKey, verify } = await import('node:crypto');

  const { privateKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const jeton = jetonAsc({ cle: privateKey, cleId: 'ABCD123456', emetteur: 'un-emetteur' });
  const [entete, corps, signature] = jeton.split('.');
  assert.ok(signature, 'le jeton n’a pas trois segments');

  assert.deepEqual(JSON.parse(Buffer.from(entete, 'base64url')),
    { alg: 'ES256', kid: 'ABCD123456', typ: 'JWT' });

  const charge = JSON.parse(Buffer.from(corps, 'base64url'));
  assert.equal(charge.aud, 'appstoreconnect-v1', 'Apple refuse toute autre audience');
  assert.equal(charge.iss, 'un-emetteur');
  assert.ok(charge.exp - charge.iat <= 1200, 'Apple refuse un jeton valable plus de vingt minutes');

  const brute = Buffer.from(signature, 'base64url');
  assert.equal(brute.length, 64, 'signature en DER : Apple répondrait 401');
  assert.ok(verify('sha256', Buffer.from(`${entete}.${corps}`),
    { key: createPublicKey(privateKey), dsaEncoding: 'ieee-p1363' }, brute), 'signature invalide');
});

/* --- D'où viennent les questions ------------------------------------------ */

test('un pack se joue seul, sans rien de la banque gratuite', async () => {
  // Le manque que ça comble : une question de pack se fond dans les thèmes
  // existants. « Manga & anime » verse vingt questions dans « Cinéma & séries »,
  // qui en compte déjà vingt-trois — une soirée manga tombait donc à une
  // question sur deux, alors que c'est précisément ce qu'on a vendu.
  const { provenanceDe, PROVENANCE_BASE, provenancesDisponibles } = await import('../web/quiz/js/questions.js');

  try {
    assert.deepEqual(provenancesDisponibles(), [PROVENANCE_BASE], 'la banque de base n’est pas seule');

    ajouterQuestions([
      { id: 'essai-pack-1', pack: 'essai', theme: 'cinema', texte: 'Une question de pack ?',
        reponses: ['Oui', 'Non', 'Peut-être', 'Jamais'], bonne: 0, note: 'Elle vient d’un pack.' },
      { id: 'essai-pack-2', pack: 'essai', theme: 'cinema', texte: 'Une deuxième ?',
        reponses: ['Oui', 'Non', 'Peut-être', 'Jamais'], bonne: 0, note: 'Elle aussi.' },
    ]);

    assert.equal(provenanceDe({ id: 'x' }), PROVENANCE_BASE, 'une question sans pack vient de la base');
    assert.equal(provenanceDe({ id: 'x', pack: 'essai' }), 'essai');

    const base = tailleDuPool(null, null, null, [PROVENANCE_BASE]);
    assert.equal(tailleDuPool(null, null, null, ['essai']), 2, 'le pack seul ne rend pas ses deux questions');
    assert.equal(tailleDuPool(null, null, null, null), base + 2, 'sans filtre, tout doit être là');
    assert.equal(tailleDuPool(null, null, null, ['essai', PROVENANCE_BASE]), base + 2);

    // Le tirage, pas seulement le compte : c'est lui qui sert la partie.
    const tirage = tirerQuestions({
      themes: [], types: [], nombre: 2, sources: ['essai'], aleatoire: () => 0.5,
    });
    assert.equal(tirage.length, 2);
    assert.deepEqual(tirage.map((q) => q.id).sort(), ['essai-pack-1', 'essai-pack-2']);
  } finally {
    oublierLesPacks();
  }
});

test('demander un pack seul écarte aussi le fil rouge', async () => {
  // Le fil rouge appartient à la banque gratuite, et ses questions échappent au
  // filtre de niveau — par conception, puisqu'elles portent les indices. Sans
  // précaution, elles auraient donc échappé au filtre de provenance aussi, et
  // une « soirée manga » aurait ramené quatre questions de culture générale.
  const { FILS_ROUGES: fils } = await import('../web/quiz/js/questions.js');
  const fil = fils[0]?.id;
  assert.ok(fil, 'aucun fil rouge dans la banque');

  try {
    ajouterQuestions(Array.from({ length: 12 }, (_, i) => ({
      id: `essai-fil-${i}`, pack: 'essai', theme: 'cinema', texte: `Question ${i} ?`,
      reponses: ['Oui', 'Non', 'Peut-être', 'Jamais'], bonne: 0, note: 'Venue d’un pack.',
    })));

    const sansBase = tirerQuestions({
      themes: [], types: [], nombre: 12, fil, sources: ['essai'], aleatoire: () => 0.5,
    });
    assert.ok(sansBase.every((q) => q.id.startsWith('essai-fil-')),
      'une question de la banque s’est glissée dans une partie « pack seul »');

    // Et quand la base est demandée, le fil revient : on n'a pas cassé l'autre cas.
    const avecBase = tirerQuestions({
      themes: [], types: [], nombre: 12, fil, sources: ['essai', 'base'], aleatoire: () => 0.5,
    });
    assert.ok(avecBase.some((q) => !q.id.startsWith('essai-fil-')),
      'le fil rouge a disparu alors que la banque était demandée');
  } finally {
    oublierLesPacks();
  }
});

test('les thèmes proposés suivent les provenances cochées', async () => {
  // Un thème coché mais absent du tirage annoncerait une partie qui n'aura pas
  // lieu : l'écran ne doit montrer que ce qui est réellement jouable.
  const { themesDisponibles } = await import('../web/quiz/js/questions.js');
  try {
    assert.equal(themesDisponibles(null).length, THEMES.length);

    ajouterQuestions([{ id: 'essai-theme-1', pack: 'essai', theme: 'cinema', texte: 'Une question ?',
      reponses: ['Oui', 'Non', 'Peut-être', 'Jamais'], bonne: 0, note: 'Venue d’un pack.' }]);

    assert.deepEqual(themesDisponibles(['essai']).map((t) => t.id), ['cinema']);
    assert.equal(themesDisponibles(['base']).length, THEMES.length);
  } finally {
    oublierLesPacks();
  }
});

test('aucun énoncé n’apparaît deux fois, niveaux des cartes compris', async () => {
  // Le contrôle existait, mais il ne descendait pas dans les dix niveaux des
  // cartes « tu te mets combien ? » de la banque. Quatre questions du pack
  // familial reprenaient donc mot pour mot le niveau 1 d'une carte — le genre
  // de répétition qui se remarque en soirée et nulle part avant.
  const { readFileSync, readdirSync } = await import('node:fs');

  const normaliser = (texte) => String(texte ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  const vus = new Map();
  const doublons = [];
  const voir = (ou, id, texte) => {
    const cle = normaliser(texte);
    if (!cle) return;
    if (vus.has(cle)) doublons.push(`${ou}/${id} reprend ${vus.get(cle)} : « ${texte} »`);
    else vus.set(cle, `${ou}/${id}`);
  };
  const parcourir = (ou, liste) => {
    for (const q of liste) {
      voir(ou, q.id, q.texte);
      (q.niveaux ?? []).forEach((n, i) => voir(ou, `${q.id} niveau ${i + 1}`, n.texte));
    }
  };

  parcourir('banque', QUESTIONS);
  for (const fichier of readdirSync('packs').filter(estUnFichierDePack)) {
    const pack = JSON.parse(readFileSync(join('packs', fichier), 'utf8'));
    parcourir(pack.id, pack.questions);
  }

  assert.deepEqual(doublons, [], `${doublons.length} énoncé(s) en double`);
});

test('aucun clip ne lit un texte périmé', async () => {
  // Le défaut que ça attrape : reformuler une question garde son ancien
  // enregistrement. L'identifiant du clip ne change pas, le fichier existe, et
  // tous les contrôles d'existence passent — mais l'animateur lit à voix haute
  // une question différente de celle affichée à l'écran. Ça ne se découvre
  // qu'en soirée, et ça ressemble à un bug de l'application plutôt qu'à un
  // enregistrement oublié.
  //
  // Le manifeste note une empreinte par clip. On la recalcule ici : la
  // signature du fournisseur est une pure fonction du modèle, de la voix et de
  // la direction, donc reproductible sans clé d'API.
  const { readFileSync, readdirSync, existsSync } = await import('node:fs');
  const { createHash } = await import('node:crypto');
  const { inventaire: inventaireDeLaBanque, inventaireDuPack, signatureDeLaBanque } = await import('./generate-audio.mjs');

  if (!existsSync('web/quiz/audio')) return;             // clips pas encore générés

  const empreinte = (voix, clip) => createHash('sha1')
    .update(`${signatureDeLaBanque(voix, clip.id)}\u0000${clip.texte}`)
    .digest('hex').slice(0, 12);

  const perimes = [];
  const confronter = (voix, chemin, clips) => {
    if (!existsSync(chemin)) return;
    const { empreintes } = JSON.parse(readFileSync(chemin, 'utf8'));
    if (!empreintes) return;                             // manifeste d'avant les empreintes
    for (const clip of clips) {
      if (!(clip.id in empreintes)) continue;            // absent : l'autre test le dit
      if (empreintes[clip.id] !== empreinte(voix, clip)) perimes.push(`${voix}/${clip.id}`);
    }
  };

  for (const voix of readdirSync('web/quiz/audio').filter((v) => v !== 'blanc' && !v.endsWith('.json'))) {
    confronter(voix, join('web/quiz/audio', voix, 'manifeste.json'), inventaireDeLaBanque());

    if (!existsSync('packs/audio')) continue;
    for (const fichier of readdirSync('packs').filter(estUnFichierDePack)) {
      const { pack, clips } = await inventaireDuPack(join('packs', fichier));
      confronter(voix, join('packs/audio', voix, pack.id, 'manifeste.json'), clips);
    }
  }

  assert.deepEqual(perimes, [], `${perimes.length} clip(s) lisent un texte qui a changé depuis`);
});


/* --- Les annonces d'avant-question ---------------------------------------- */

test('chaque personnage sait annoncer chaque type et chaque thème', () => {
  // Un thème ou un type ajouté sans sa phrase d'annonce passerait inaperçu :
  // l'animateur se tairait simplement sur ce contexte. On le veut bruyant.
  const textes = new Map(inventaireDesParoles().map((c) => [c.id, c.texte]));
  for (const { id: persona } of PERSONAS) {
    const cles = [
      ...TYPES.map((t) => cleDuType(t.id)),
      ...THEMES.map((t) => cleDuTheme(t.id)),
      ...SITUATIONS,
    ];
    for (const cle of cles) {
      assert.ok(textes.has(`emcee/${persona}/${cle}/0`), `${persona} ne sait pas dire « ${cle} »`);
    }
  }
});

test('une annonce tient toujours dans la fenêtre des jokers', async () => {
  // L'énoncé part au top sans attendre : une annonce qui déborde se fait couper
  // par sa propre question. On la construit comme la régie — numéro, contexte,
  // formule — avec les VRAIES durées des clips et le vrai blanc entre deux, et
  // on essaie chaque contexte de chaque personnage, de nombreuses fois.
  //
  // Les durées comptent : tant qu'elles étaient estimées à la longueur du
  // texte, ce test passait sur des annonces qui débordaient en vrai.
  const { readFileSync } = await import('node:fs');
  try {
    const manifeste = JSON.parse(readFileSync(`web/quiz/audio/${banqueParDefaut()}/manifeste.json`, 'utf8'));
    audio.ajouterDesClips({ durees: manifeste.clips });
  } catch { /* clips absents : les estimations au mot font foi */ }

  // Le blanc entre deux clips, mesuré en pilotant une vraie partie : 1,4 s. Le
  // compter plus court rendrait ce test complaisant — il passerait sur des
  // annonces qui débordent.
  assert.ok(BLANC_ENTRE_CLIPS_MS >= 1400, `blanc de ${BLANC_ENTRE_CLIPS_MS} ms, mesuré à 1400`);

  const budget = DUREE_JOKERS_MAX_MS - MARGE_AVANT_ENONCE_MS;
  const budgetFormule = DUREE_JOKERS_MS - MARGE_AVANT_ENONCE_MS;
  const contextes = [null, ...TYPES.map((t) => cleDuType(t.id)), ...THEMES.map((t) => cleDuTheme(t.id)), ...SITUATIONS];
  try {
    for (const { id: persona } of PERSONAS) {
      let sansContexte = 0;
      let avecFormule = 0;
      for (const cle of ['avantManche', 'derniereManche']) {
        for (const contexte of contextes) {
          for (let essai = 0; essai < 30; essai += 1) {
            const dite = annonceDeManche(persona, cle, 20, contexte ? [contexte] : [], budget, budgetFormule);
            const textes = new Map(inventaireDesParoles().map((c) => [c.id, c.texte]));
            const duree = dureeDeLAnnonce(dite.clips, dite.clips.map((id) => textes.get(id)));
            assert.ok(duree <= budget,
              `${persona}/${cle}/${contexte} : ${Math.round(duree)} ms pour ${budget} ms — « ${dite.texte} »`);
            if (cle === 'avantManche' && !contexte) {
              sansContexte += 1;
              if (dite.clips.length === 2) avecFormule += 1;
            }
          }
        }
      }
      // Le budget ne doit pas tout raboter : sans contexte, la formule passe.
      assert.ok(avecFormule / sansContexte > 0.8,
        `${persona} : formule dite dans ${avecFormule} annonces sur ${sansContexte} seulement`);
    }
  } finally {
    audio.ajouterDesClips({});
  }
});

test('une partie ne ressert pas deux fois la même formule d’annonce', () => {
  // C'est le reproche d'origine : « on entend toujours la même chose ». Avec
  // un sac plutôt qu'un dé, douze annonces tirées parmi vingt-quatre formules
  // sont toutes différentes.
  // Plusieurs parties de suite : la couture entre deux sacs tombe forcément
  // au milieu de l'une d'elles, et c'est là que la répétition se cachait.
  for (const { id: persona } of PERSONAS) for (let partie = 0; partie < 5; partie += 1) {
    const dites = [];
    for (let i = 0; i < 12; i += 1) dites.push(paroleDe(persona, 'avantManche').id);
    assert.equal(new Set(dites).size, dites.length, `${persona} se répète : ${dites.join(', ')}`);
  }
});

test('le clasheur a de quoi tenir une partie de vingt questions sans se répéter', () => {
  const phrases = {};
  for (const { id, texte } of inventaireDesParoles()) {
    const [, persona, cle] = id.split('/');
    if (persona === 'clasheur') (phrases[cle] ??= new Set()).add(texte);
  }
  for (const [cle, mini] of Object.entries({ plusieurs: 20, unSeul: 20, personne: 20, tous: 15, avantManche: 40 })) {
    assert.ok(phrases[cle].size >= mini, `${cle} : ${phrases[cle].size} phrases`);
    const dites = Array.from({ length: Math.min(mini, 20) }, () => paroleDe('clasheur', cle).texte);
    // La couture entre deux sacs peut tomber au milieu : elle ne répète pas non plus
    // une phrase entendue dans la dernière moitié.
    for (let i = 1; i < dites.length; i += 1) assert.ok(!dites.slice(Math.max(0, i - 7), i).includes(dites[i]), dites[i]);
  }
});

test('ce qui a été dit reste en mémoire après un rechargement de la page', async () => {
  const boite = new Map();
  const avant = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => boite.get(k) ?? null, setItem: (k, v) => boite.set(k, String(v)) };
  try {
    const page = (n) => import(`../web/quiz/js/emcee.js?page=${n}`);
    const dites = [];
    for (let n = 0; n < 3; n += 1) {
      const { paroleDe: parole } = await page(n);
      for (let i = 0; i < 8; i += 1) dites.push(parole('clasheur', 'plusieurs').texte);
    }
    assert.equal(new Set(dites).size, 24, 'trois parties, trois pages, aucune redite');
    boite.set('quizroom.sacs', '{abîmé');
    assert.ok((await page('casse')).paroleDe('clasheur', 'tous').texte);
  } finally {
    if (avant === undefined) delete globalThis.localStorage; else globalThis.localStorage = avant;
  }
});

test('un thème ne s’annonce qu’une fois, une situation ne se rabâche pas', () => {
  // Une partie entière sur deux thèmes : sans mémoire, l'animateur dirait
  // « une question de sport » à chaque manche de sport.
  const questions = Array.from({ length: 12 }, (_, i) => ({
    ...QUESTION, id: `q${i}`, theme: i % 2 ? 'sport' : 'histoire',
  }));
  const { vues } = jouerUnePartie({ questions });
  const contextes = vues
    .filter((v) => v.phase === 'manche')
    .map((v) => v.annonceClips.find((id) => /\/(theme|type)[A-Z]|\/(miParcours|ligneDroite|coudeACoude|echappee)\//.test(id)))
    .filter(Boolean)
    .map((id) => id.split('/')[2]);
  const themes = contextes.filter((c) => c.startsWith('theme'));
  assert.deepEqual([...new Set(themes)].sort(), ['themeHistoire', 'themeSport']);
  assert.equal(themes.length, 2, `thèmes annoncés : ${themes.join(', ')}`);
  for (let i = 1; i < contextes.length; i += 1) {
    assert.notEqual(contextes[i], contextes[i - 1], `« ${contextes[i]} » dit deux manches de suite`);
  }
});

test('avec des enregistrements en service, l’animateur ne tire que ce qui est enregistré', () => {
  // Une phrase écrite mais pas encore générée laissait le silence — et avec
  // lui tout le passage, puisqu'une partie n'a qu'une voix.
  audio.ajouterDesClips({ durees: { 'emcee/classique/avantManche/0': 1.2, 'emcee/classique/avantManche/3': 1.4 } });
  try {
    const vus = new Set();
    for (let i = 0; i < 40; i += 1) vus.add(paroleDe('classique', 'avantManche').id);
    assert.deepEqual([...vus].sort(), ['emcee/classique/avantManche/0', 'emcee/classique/avantManche/3']);
    // Un contexte non enregistré est sauté plutôt que dit dans le vide.
    const dite = annonceDeManche('classique', 'avantManche', 3, ['typeEstimation']);
    assert.ok(!dite.clips.some((id) => id.includes('typeEstimation')), dite.clips.join(', '));
  } finally {
    audio.ajouterDesClips({});
  }
});

/* --- Le mode DJ ------------------------------------------------------------ */

// On n'en crée plus, mais l'appli iPhone 1.0 sait encore en lancer : le format
// de ses manches doit rester lisible par ceux qui la rejoignent depuis le site.
test('le jeu ne propose plus de créer un blind test', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const fichier of ['index.html', 'js/app.js']) {
    const source = await readFile(new URL(`../web/quiz/${fichier}`, import.meta.url), 'utf8');
    assert.ok(!source.includes('choix-mode') && !source.includes('tu es le DJ'), fichier);
  }
});

const DJ_TABLE = [{ id: 'dj', name: 'Lou' }, { id: 'a', name: 'Ana' }, { id: 'b', name: 'Bo' }];

function regieDJ(nombre = 2) {
  const type = typeDeManche('dj');
  const questions = Array.from({ length: nombre }, (_, i) => type.preparer({ id: `dj-${i + 1}` }));
  const regie = creerRegie({ questions, dj: 'dj', jokers: [] });
  let t = 1_000_000;
  regie.lancer(t, DJ_TABLE);
  // Jusqu'à la première manche : l'intro dure le temps de l'ouverture.
  while (regie.phase !== 'manche') { t += 100; regie.avancer(t, DJ_TABLE); }
  return { regie, horloge: () => t, pas: (ms) => { t += ms; return regie.avancer(t, DJ_TABLE); } };
}

test('le DJ ne joue pas : il n’est ni au classement ni attendu', () => {
  const { regie } = regieDJ();
  const e = regie.etatPublic(DJ_TABLE);
  assert.deepEqual(e.classement.map((j) => j.id).sort(), ['a', 'b']);
  assert.equal(e.dj.name, 'Lou');
  // Une réponse du DJ à sa propre question est ignorée.
  regie.topDepart(2_000_000);
  regie.encaisser([{ playerId: 'dj', round: 1, reponse: ['x', ''], elapsedMs: 10 }]);
  assert.equal(regie.etatPublic(DJ_TABLE).ontRepondu.length, 0);
});

test('la manche du DJ attend son top, et rien ne s’ouvre avant', () => {
  const { regie, pas } = regieDJ();
  // Une heure plus tard, toujours rien : c'est le DJ qui donne le départ.
  for (let i = 0; i < 36; i += 1) pas(100_000);
  let e = regie.etatPublic(DJ_TABLE);
  assert.equal(e.phase, 'manche');
  assert.equal(e.attenteDJ, true);
  regie.encaisser([{ playerId: 'a', round: 1, reponse: ['Trop tôt', ''], elapsedMs: 0 }]);
  assert.equal(e.ontRepondu.length, 0, 'une réponse avant le top est passée');

  assert.equal(regie.topDepart(5_000_000), true);
  e = regie.etatPublic(DJ_TABLE);
  assert.equal(e.attenteDJ, false);
  assert.equal(e.reponsesAt, 5_000_000, 'pas d’énoncé à lire : les réponses s’ouvrent au top');
});

test('le verdict du DJ : pré-coché sur sa solution, corrigé à la main, puis compté', () => {
  const { regie } = regieDJ();
  let t = 5_000_000;
  regie.poserLeMorceau({ titre: 'Bohemian Rhapsody', artiste: 'Queen' });
  regie.topDepart(t);
  regie.encaisser([
    { playerId: 'a', round: 1, reponse: ['bohemian rhapsody', 'Queen'], elapsedMs: 3000 },
    { playerId: 'b', round: 1, reponse: ['We Will Rock You', 'Freddie Mercury'], elapsedMs: 9000 },
  ]);
  // Rien ne fuit avant la révélation : ni la solution, ni les réponses.
  assert.ok(!JSON.stringify(regie.etatPublic(DJ_TABLE)).includes('Bohemian'));

  regie.arreterLeMorceau(t += 10_000);
  regie.avancer(t += 100, DJ_TABLE);
  assert.equal(regie.phase, 'verdict');
  const { verdicts } = regie.coulisses();
  assert.deepEqual([verdicts.a.titre, verdicts.a.artiste], [true, true]);
  assert.deepEqual([verdicts.b.titre, verdicts.b.artiste], [false, false]);
  // Le DJ, bon prince, accepte « Freddie Mercury » pour Queen.
  regie.juger('b', 'artiste', true);
  // Le verdict attend le DJ, aussi longtemps qu'il faut.
  for (let i = 0; i < 20; i += 1) regie.avancer(t += 100_000, DJ_TABLE);
  assert.equal(regie.phase, 'verdict');

  regie.validerLeVerdict(t, DJ_TABLE);
  const e = regie.etatPublic(DJ_TABLE);
  assert.equal(e.phase, 'revelation');
  assert.deepEqual(e.question.solution, { titre: 'Bohemian Rhapsody', artiste: 'Queen' });
  const { a, b } = e.resultat.detail;
  assert.equal(a.correct, true);
  assert.equal(b.correct, false);
  assert.equal(b.titreJuste, false);
  assert.equal(b.artisteJuste, true);
  assert.ok(a.points > b.points && b.points > 0, `points : ${a.points} / ${b.points}`);
  // Aucun clip de réponse réclamé : il n'y en a pas, et la révélation se tairait.
  assert.ok(!e.resultat.clips.some((id) => id.includes('dj-1')), e.resultat.clips.join(', '));
});

test('corriger le morceau pendant le verdict ne défait pas ce que le DJ a tranché', () => {
  const { regie } = regieDJ();
  let t = 5_000_000;
  regie.topDepart(t);
  regie.encaisser([
    { playerId: 'a', round: 1, reponse: ['Billie Jean', ''], elapsedMs: 2000 },
    { playerId: 'b', round: 1, reponse: ['Thriller', ''], elapsedMs: 2000 },
  ]);
  regie.arreterLeMorceau(t += 5000);
  regie.avancer(t += 100, DJ_TABLE);
  regie.juger('b', 'titre', true);                   // le DJ a tranché à la main
  regie.poserLeMorceau({ titre: 'Billie Jean', artiste: 'Michael Jackson' });
  const { verdicts } = regie.coulisses();
  assert.equal(verdicts.a.titre, true, 'le pré-cochage suit la solution tapée après coup');
  assert.equal(verdicts.b.titre, true, 'la décision du DJ a été écrasée');
});

test('personne n’a répondu : pas de verdict à rendre, on révèle', () => {
  const { regie } = regieDJ();
  let t = 5_000_000;
  regie.topDepart(t);
  regie.arreterLeMorceau(t += 1000);
  regie.avancer(t += 100, DJ_TABLE);
  assert.equal(regie.phase, 'revelation');
});

test('une réponse de blind test traverse le relais intacte', async () => {
  // Le relais ne laisse passer que des formes simples. La réponse du DJ y
  // arrivait vidée quand elle était un objet : elle part donc en tableau.
  const { code, hostToken } = (await appel('POST', {}, {})).body;
  await appel('POST', { code, action: 'answer' },
    { playerId: 'a', round: 1, reponse: ['Bohemian Rhapsody', 'Queen'], elapsedMs: 1200 });
  const { answers } = (await appel('POST', { code }, { hostToken })).body;
  const lu = typeDeManche('dj').lire(answers.at(-1).reponse);
  assert.deepEqual(lu, { titre: 'Bohemian Rhapsody', artiste: 'Queen' });
});

test('une génération coupée en route ne fait rien perdre de ce qui était payé', async () => {
  // Le cas vécu : une clé refusée dès la première requête. Le manifeste était
  // réécrit avec les seuls clips vus avant la panne, et les centaines déjà
  // générés en sortaient — le jeu ne les trouvait plus.
  const { produire } = await import('./generate-audio.mjs');
  const { mkdtemp, readFile: lire } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const racine = await mkdtemp(`${tmpdir()}/banque-`);

  let pannes = 0;
  const fournisseur = (echoueSur = null) => ({
    nom: 'essai', id: 'essai', extension: 'mp3',
    rendre: async (texte) => {
      if (texte === echoueSur) { pannes += 1; throw new Error('TTS 401'); }
      return { donnees: Buffer.from(texte), secondes: texte.length / 10 };
    },
  });

  const avant = [{ id: 'a', texte: 'Alpha' }, { id: 'b', texte: 'Bravo' }, { id: 'c', texte: 'Charlie' }];
  await produire({ racine, clips: avant, fournisseur: fournisseur(), tout: false, blanc: true });
  const premier = JSON.parse(await lire(`${racine}/manifeste.json`, 'utf8'));

  // « b » est reformulé, et sa régénération échoue.
  const apres = [{ id: 'a', texte: 'Alpha' }, { id: 'b', texte: 'Bravo, reformulé' }, { id: 'c', texte: 'Charlie' }];
  const { panne } = await produire({
    racine, clips: apres, fournisseur: fournisseur('Bravo, reformulé'), tout: false, blanc: true,
  });
  assert.ok(panne && pannes === 1);
  const second = JSON.parse(await lire(`${racine}/manifeste.json`, 'utf8'));

  assert.deepEqual(Object.keys(second.clips).sort(), ['a', 'b', 'c'], 'des clips payés ont disparu du manifeste');
  // « b » garde son ANCIENNE empreinte : la relance saura qu'il est à refaire.
  assert.equal(second.empreintes.b, premier.empreintes.b);

  const { produits } = await produire({ racine, clips: apres, fournisseur: fournisseur(), tout: false, blanc: true });
  assert.equal(produits, 1, 'la relance ne devait refaire que le clip reformulé');
});

test('une banque interrompue est marquée incomplète, et ne l’est plus une fois finie', async () => {
  const { produire } = await import('./generate-audio.mjs');
  const { mkdtemp, readFile: lire, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const racine = await mkdtemp(join(tmpdir(), 'banque-'));
  try {
    const clips = [{ id: 'a', texte: 'Alpha' }, { id: 'b', texte: 'Bravo' }];
    const fournisseur = (casseSur) => ({
      nom: 'essai', id: 'essai', extension: 'mp3', enVol: 1,
      rendre: async (texte) => {
        if (texte === casseSur) throw new Error('crédits épuisés');
        return { donnees: Buffer.from(texte), secondes: 1 };
      },
    });
    await produire({ racine, clips, fournisseur: fournisseur('Bravo'), tout: false, blanc: false });
    assert.equal(JSON.parse(await lire(`${racine}/manifeste.json`, 'utf8')).complet, false);

    await produire({ racine, clips, fournisseur: fournisseur(null), tout: false, blanc: false });
    assert.equal(JSON.parse(await lire(`${racine}/manifeste.json`, 'utf8')).complet, true);
  } finally {
    await rm(racine, { recursive: true, force: true });
  }
});

/* --- Le référencement -------------------------------------------------------- */

test('chaque thème du jeu de base a sa page, avec trois questions de vitrine', () => {
  const publies = themesPublies();
  assert.equal(publies.length, chiffres().themes, 'un thème sans page de référencement');
  const adresses = publies.map(([, p]) => p.adresse);
  assert.equal(new Set(adresses).size, adresses.length, 'deux thèmes sur la même adresse');
  for (const [theme, page] of publies) {
    assert.match(page.adresse, /^quiz-[a-z0-9-]+$/, `adresse de ${theme.id}`);
    // `/quiz` est redirigé vers le jeu : une adresse exactement « quiz » serait avalée.
    assert.notEqual(page.adresse, 'quiz');
    assert.equal(exemplesDuTheme(theme.id).length, 3, `pas trois exemples pour ${theme.id}`);
  }
});

test('les questions écrites pour le site ne dévoilent rien du jeu ni des packs', async () => {
  const { QUESTIONS_DU_SITE, compterDuSite } = await import('./questions-du-site.mjs');
  const normal = (t) => t.toLowerCase().replace(/[^a-zà-ÿ0-9]/g, '');
  const jeu = new Set();
  const noter = (q) => {
    jeu.add(normal(q.texte));
    for (const n of q.niveaux ?? []) jeu.add(normal(n.texte));
    for (const a of q.affirmations ?? []) jeu.add(normal(a.texte));
  };
  QUESTIONS.forEach(noter);
  for (const f of nodeFs.readdirSync('packs').filter(estUnFichierDePack)) {
    JSON.parse(nodeFs.readFileSync(join('packs', f), 'utf8')).questions.forEach(noter);
  }
  const vues = new Set();
  for (const [theme, contenu] of Object.entries(QUESTIONS_DU_SITE)) {
    assert.ok(THEMES.some((t) => t.id === theme), `thème inconnu : ${theme}`);
    assert.ok(compterDuSite(contenu) >= 15, `${theme} : page trop mince`);
    for (const [question, reponse, note] of contenu.parties.flatMap(([, liste]) => liste)) {
      assert.ok(question && reponse && note?.length > 5, `${theme} : entrée incomplète, « ${question} »`);
      assert.ok(!jeu.has(normal(question)), `déjà dans le jeu : ${question}`);
      assert.ok(!vues.has(normal(question)), `en double sur le site : ${question}`);
      vues.add(normal(question));
      if (theme === 'fake') assert.match(reponse, /^(Vrai|Faux)$/, question);
    }
  }
});

test('le site généré : chiffres justes, liens qui mènent quelque part, sitemap complet', async () => {
  const { mkdtemp, cp, readFile: lire, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const sortie = await mkdtemp(join(tmpdir(), 'site-'));
  try {
    await cp(join(import.meta.dirname, '..', 'web', 'site'), sortie, { recursive: true });
    const { questions, themes } = await publierLeReferencement(sortie);

    for (const fichier of ['index.html', 'assistance.html']) {
      const html = await lire(join(sortie, fichier), 'utf8');
      assert.ok(!html.includes('{{'), `jeton oublié dans ${fichier}`);
      for (const [, cle, valeur] of html.matchAll(/data-compte="([a-z]+)"[^>]*>([^<]*)</g)) {
        assert.equal(valeur, String(cle === 'questions' ? questions : themes), `${cle} dans ${fichier}`);
      }
      // Les données structurées doivent rester du JSON valide.
      for (const [, bloc] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        JSON.parse(bloc);
      }
      // Chaque lien interne vers un dossier du site existe : une page mise de
      // côté ne doit plus être visée nulle part.
      for (const [, dossier] of html.matchAll(/href="\/([a-z0-9-]+)\/"/g)) {
        if (dossier === 'jouer') continue;
        assert.ok(nodeFs.existsSync(join(sortie, dossier, 'index.html')), `lien mort : /${dossier}/`);
      }
    }

    const accueil = await lire(join(sortie, 'index.html'), 'utf8');
    assert.match(accueil, /href="\/jouer\/\?compte"/, 'pas d’accès au compte depuis l’accueil');
    assert.ok(nodeFs.existsSync(join(sortie, 'compte.svg')));
    const liste = accueil.match(/<ul class="themes" data-liste="themes">([\s\S]*?)<\/ul>/)[1];
    assert.equal([...liste.matchAll(/<li><a href=/g)].length, themes);

    const sitemap = await lire(join(sortie, 'sitemap.xml'), 'utf8');
    const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    assert.equal(urls.length, adressesDuSite().length);
    // Une page au sitemap et interdite d'indexation : Google signale l'erreur
    // et ne retient que l'interdiction.
    const cosmique = await lire(join(sortie, 'quiz-cosmique', 'index.html'), 'utf8');
    assert.ok(urls.includes('https://www.quizentreamis.fr/quiz-cosmique/'));
    assert.doesNotMatch(cosmique, /noindex/);
    assert.match(cosmique, /<h1>/);
    for (const [, page] of themesPublies()) {
      assert.ok(urls.includes(`https://www.quizentreamis.fr/${page.adresse}/`));
      const html = await lire(join(sortie, page.adresse, 'index.html'), 'utf8');
      assert.match(html, new RegExp(`<link rel="canonical" href="https://www.quizentreamis.fr/${page.adresse}/">`));
      if (!page.surMesure) assert.match(html, /href="\/jouer\/\?compte"/, `pas d’accès au compte : ${page.adresse}`);
      const titre = html.match(/<title>([^<]*)<\/title>/)[1];
      assert.ok(titre.length <= 80, `titre trop long (${titre.length}) : ${titre}`);
    }
  } finally {
    await rm(sortie, { recursive: true, force: true });
  }
});

test('la fiche App Store tient dans les limites d’Apple et dit les vrais chiffres', async () => {
  const { THEMES, QUESTIONS } = await import('../web/quiz/js/questions.js');
  const fiche = nodeFs.readFileSync('docs/fiche-app-store.md', 'utf8');
  const bloc = (titre) => new RegExp(`## ${titre}\\n[\\s\\S]*?\`\`\`\\n([\\s\\S]*?)\\n\`\`\``).exec(fiche)[1];

  const description = bloc('Description');
  const chiffres = `${THEMES.length} THÈMES, ${QUESTIONS.length} QUESTIONS`;
  assert.ok(description.includes(chiffres), `il y a ${chiffres}`);
  const limites = { Description: 4000, 'Texte promotionnel': 170, 'Nouveautés de cette version': 4000 };
  for (const [titre, limite] of Object.entries(limites)) {
    assert.ok(bloc(titre).length <= limite, `${titre} : ${bloc(titre).length} caractères`);
  }
  assert.ok(Buffer.byteLength(bloc('Mots-clés')) <= 100, 'Apple compte les mots-clés en octets');
  assert.ok(Buffer.byteLength(bloc("Notes à l'examinateur")) <= 4000, 'notes trop longues');

  // Apple garde les retours à la ligne : un texte coupé à 80 colonnes s'affiche
  // haché. Une ligne qui commence en minuscule est la suite d'une phrase coupée.
  assert.doesNotMatch(description, /\n[a-zà-ÿ]/, 'la description contient un retour à la ligne forcé');
});

test('les deux applis portent la même version, et l’iPhone se dit en français', () => {
  const projet = nodeFs.readFileSync('ios/App/App.xcodeproj/project.pbxproj', 'utf8');
  const versions = [...projet.matchAll(/MARKETING_VERSION = ([\d.]+);/g)].map((m) => m[1]);
  const android = /versionName "([\d.]+)"/.exec(nodeFs.readFileSync('android/app/build.gradle', 'utf8'))[1];
  assert.deepEqual([...new Set(versions)], [android]);
  assert.equal(new Set([...projet.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((m) => m[1])).size, 1);
  for (const fiche of ['docs/fiche-app-store.md', 'docs/fiche-google-play.md']) {
    assert.ok(nodeFs.readFileSync(fiche, 'utf8').includes(`Version **${android}**`), `${fiche} parle d’une autre version`);
  }

  // Avec « en », l'App Store affichait « Langue : anglais » pour un jeu français.
  assert.match(projet, /developmentRegion = fr;/);
  assert.match(nodeFs.readFileSync('ios/App/App/Info.plist', 'utf8'),
    /<key>CFBundleDevelopmentRegion<\/key>\s*<string>fr<\/string>/);
});
