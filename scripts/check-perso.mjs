// Vérifie les quiz personnalisés : la récolte des anecdotes, qui voit quoi, et
// le passage dans le jeu.
//
//   npm run check:perso
//
// Aucun appel dehors : le stockage est en mémoire, le faux Redis tient en une
// table, et la fausse IA est un petit serveur local.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs';
import { createServer } from 'node:http';

import {
  handleAnecdotesRequest, ANECDOTES_MAX, ANECDOTE_MAX, PERSONNES_MAX, DUREE_JOURS, REPONSE_MAX, NOM_MAX,
  PROPOSITIONS_PAR_HEURE, PROPOSITIONS_PAR_QUIZ, PROPOSITIONS_PAR_JOUR, LOT, LOTS_PAR_QUIZ,
} from '../lib/anecdotes.js';
import { demanderUnCode, ouvrirParCode, handleCompteRequest } from '../lib/comptes.js';
import { ajouterLeDit, creerLaDictee } from '../web/site/anecdote/dictee.js';
import { clipsDicibles } from '../web/quiz/js/emcee.js';
import { AVANT, APRES, texteDit } from '../lib/voix-perso.js';
import {
  versLeJeu, installerLePerso, oublierLePerso, persoInstalles, questionsPerso, estPerso,
  sansLePrenom, estPrete, dejaLue, prenomsDe, piquesDeRetard, clipsPerso, clipsAFaire, clipsDuQuiz, rangerUnClip, PHRASES,
} from '../web/quiz/js/perso.js';
import {
  ajouterQuestions, oublierLesPacks, tirerQuestions, themesDisponibles, nomDuTheme, QUESTIONS,
} from '../web/quiz/js/questions.js';
import { creerRegie, resoudreManche } from '../web/quiz/js/engine.js';

const appel = (action, donnees = {}, ip = '') => handleAnecdotesRequest({
  method: 'POST',
  body: { action, ...donnees },
  headers: {
    ...(ip ? { 'x-forwarded-for': ip } : {}),
    ...(action === 'creer' ? { authorization: `Bearer ${paul.jeton}` } : {}),
  },
});

// Il faut un compte pour créer un quiz, et pour ce seul geste ici.
const ouvrirUnCompte = async (email) => {
  let recu;
  await demanderUnCode(email, async (_, code) => { recu = code; return {}; });
  return { email, code: recu, jeton: (await ouvrirParCode(email, recu)).jeton };
};
const paul = await ouvrirUnCompte('paul@example.com');
const reussi = async (...args) => {
  const { status, body } = await appel(...args);
  assert.equal(status, 200, body.error);
  return body;
};
const refuse = async (attendu, ...args) => {
  const { status, body } = await appel(...args);
  assert.equal(status, attendu, JSON.stringify(body));
  assert.ok(body.error);
  return body.error;
};

/** Un quiz et ses personnes. `sur` est la première : la plupart des tests n'en veulent qu'une. */
const creer = async (...noms) => {
  const neuf = await reussi('creer', { personnes: noms.length ? noms : ['Léa'], organisateur: 'Paul' });
  const { personnes } = await reussi('voir', { id: neuf.id });
  return { ...neuf, personnes, sur: personnes[0].id };
};
const HISTOIRE = 'Léa a oublié son propre gâteau dans le train.';
const FAUSSES = ['Elle a adopté un paon', 'Elle a raté son avion deux fois', 'Elle a mangé une bougie'];

test('le parcours : un lien, des dépôts de plusieurs téléphones, des questions', async () => {
  const { id, cle, sur } = await creer();
  // Tous en même temps : aucun dépôt ne doit en effacer un autre.
  const envois = await Promise.all([1, 2, 3, 4, 5].map((n) => reussi('deposer', {
    id, sur, texte: `${HISTOIRE} Version ${n}.`, auteur: `Proche ${n}`,
  })));
  assert.equal(new Set(envois.map((e) => e.numero)).size, 5);

  let quiz = await reussi('gerer', { id, cle });
  assert.equal(quiz.anecdotes.length, 5);
  assert.ok(quiz.anecdotes.every((a) => a.question === null));

  await reussi('preparer', {
    id, cle, numero: envois[0].numero, question: { texte: 'Laquelle est vraie ?', bonne: 'Le gâteau oublié', fausses: FAUSSES },
  });
  quiz = await reussi('gerer', { id, cle });
  const [prete] = quiz.anecdotes.filter((a) => a.question);
  assert.equal(prete.id, envois[0].numero);
  assert.deepEqual(prete.question.fausses, FAUSSES);
});

test('un proche ne voit ni les anecdotes ni les secrets', async () => {
  const { id, cle, sur } = await creer();
  await reussi('deposer', { id, sur, texte: HISTOIRE });
  const vu = await reussi('voir', { id });
  assert.deepEqual(Object.keys(vu).sort(), ['cloture', 'expire', 'ia', 'nom', 'organisateur', 'ouvert', 'personnes']);

  for (const action of ['gerer', 'preparer', 'ecarter', 'ajouter', 'enlever', 'ouvrir', 'minuter', 'supprimer']) {
    await refuse(403, action, { id });
    await refuse(403, action, { id, cle: `${cle}x` });
    await refuse(403, action, { id, cle: { length: 3 } });
  }
  // Et l'organisateur ne reçoit pas les empreintes.
  const brut = JSON.stringify(await reussi('gerer', { id, cle }));
  assert.doesNotMatch(brut, /retrait|"cle"/);
});

test('un quiz sur toute la bande : chacun son compteur, visible de tous', async () => {
  const { id, cle, personnes } = await creer('Léa', 'Hugo', 'Ana');
  const [lea, hugo, ana] = personnes.map((p) => p.id);
  const compteur = async () => (await reussi('voir', { id })).personnes.map((p) => [p.nom, p.nombre]);
  assert.deepEqual(await compteur(), [['Léa', 0], ['Hugo', 0], ['Ana', 0]]);

  await refuse(400, 'deposer', { id, texte: HISTOIRE });
  await refuse(400, 'deposer', { id, sur: 'inconnu', texte: HISTOIRE });
  const une = await reussi('deposer', { id, sur: lea, texte: HISTOIRE });
  await reussi('deposer', { id, sur: lea, texte: HISTOIRE });
  await reussi('deposer', { id, sur: hugo, texte: HISTOIRE });
  assert.deepEqual(await compteur(), [['Léa', 2], ['Hugo', 1], ['Ana', 0]]);
  await reussi('retirer', { id, ...une });
  assert.deepEqual(await compteur(), [['Léa', 1], ['Hugo', 1], ['Ana', 0]]);

  // Une arrivée tardive se met à la suite ; un départ emporte ses anecdotes.
  await reussi('ajouter', { id, cle, personnes: ['Zoé'] });
  await refuse(400, 'ajouter', { id, cle, personnes: ['léa'] });
  await refuse(400, 'ajouter', { id, cle, personnes: Array.from({ length: PERSONNES_MAX }, (_, i) => `P${i}`) });
  await reussi('enlever', { id, cle, personne: hugo });
  assert.deepEqual(await compteur(), [['Léa', 1], ['Ana', 0], ['Zoé', 0]]);
  const { anecdotes } = await reussi('gerer', { id, cle });
  assert.deepEqual(anecdotes.map((a) => a.sur), [lea]);
  await refuse(404, 'enlever', { id, cle, personne: hugo });
  await reussi('enlever', { id, cle, personne: ana });
});

test('le mot pour équilibrer désigne ceux qu’on oublie', async () => {
  const { pourEquilibrer } = await import('../web/site/quiz-perso/commun.js');
  const p = (nom, nombre) => ({ nom, nombre });
  assert.equal(pourEquilibrer([p('Léa', 2), p('Ana', 0), p('Zoé', 0)]), 'Encore rien sur Ana et Zoé !');
  assert.equal(pourEquilibrer([p('Léa', 2), p('Ana', 1)]), 'Un peu plus sur Ana ?');
  assert.equal(pourEquilibrer([p('Léa', 1), p('Ana', 1)]), '');
  assert.equal(pourEquilibrer([p('Léa', 4)]), '');
});

test('le nom du quiz : facultatif, modifiable, et pour l’organisateur seul', async () => {
  const demande = { personnes: ['Léa', 'Ana'], organisateur: 'Paul' };
  const { id, cle } = await reussi('creer', { ...demande, nom: '  Réveillon \n 2026 ' });
  assert.equal((await reussi('voir', { id })).nom, 'Réveillon 2026');
  assert.equal((await reussi('gerer', { id, cle })).nom, 'Réveillon 2026');
  await refuse(400, 'creer', { ...demande, nom: 'x'.repeat(NOM_MAX + 1) });

  // Renommer ne touche à rien d'autre, même pendant qu'on ferme la récolte.
  const { personnes } = await reussi('voir', { id });
  const { numero } = await reussi('deposer', { id, sur: personnes[0].id, texte: HISTOIRE });
  const avant = await reussi('gerer', { id, cle });
  await Promise.all([
    reussi('nommer', { id, cle, nom: '<b>Noël</b>' }), reussi('ouvrir', { id, cle, ouvert: false }),
  ]);
  const apres = await reussi('gerer', { id, cle });
  assert.deepEqual({ ...apres, nom: '', ouvert: true }, { ...avant, nom: '' });
  assert.equal(apres.nom, '<b>Noël</b>');
  assert.equal(apres.ouvert, false);
  assert.equal(apres.anecdotes[0].id, numero);

  await refuse(403, 'nommer', { id, nom: 'Volé' });
  await refuse(403, 'nommer', { id, cle: 'fausse', nom: 'Volé' });
  await refuse(400, 'nommer', { id, cle, nom: 'x'.repeat(NOM_MAX + 1) });
  assert.equal((await reussi('voir', { id })).nom, '<b>Noël</b>');

  // Vidé, ou jamais donné comme aux quiz d'avant : les prénoms reprennent leur place.
  assert.equal((await reussi('nommer', { id, cle, nom: ' ' })).nom, '');
  const sans = await reussi('gerer', { id, cle });
  assert.equal(sans.nom, '');
  assert.equal(versLeJeu(sans).nom, 'Quiz sur Léa et Ana');
  assert.equal((await reussi('nommer', { id, cle, nom: 'Nouvel An' })).nom, 'Nouvel An');

  // Dans le jeu, le titre change ; les prénoms à choisir et ce que Troy dit, non.
  const nomme = versLeJeu({ ...sans, nom: 'Nouvel An' });
  assert.equal(nomme.nom, 'Nouvel An');
  assert.deepEqual(nomme.prenoms, ['Léa', 'Ana']);
  const voix = (jeu) => clipsDuQuiz(jeu).map((c) => `${c.clip}|${c.dit}`);
  assert.deepEqual(voix(nomme), voix(versLeJeu(sans)));
  const { invitation } = await import('../web/site/quiz-perso/commun.js');
  assert.match(invitation(personnes, 'https://x.test', 'Nouvel An'), /un quiz, « Nouvel An », et/);
});

test('les idées : toutes vues avant de revenir, et sans deviner le genre', async () => {
  const { IDEES, pioche } = await import('../web/site/anecdote/idees.js');
  const tirer = pioche(4);
  const vues = Array.from({ length: IDEES.length / 4 }, tirer).flat();
  assert.equal(new Set(vues.map((i) => i.titre)).size, IDEES.length);
  assert.equal(tirer().length, 4);
  for (const { titre, aide } of IDEES) assert.doesNotMatch(`${titre} ${aide}`, /(^|[ ’])(il|elle|lui)([ ,.?]|$)/i);
});

test('un mot, une phrase ou un surnom : assez pour une question, sans dire de qui', async () => {
  const { IDEES, FORMES, mettreEnForme, questionToutePrete } = await import('../web/site/anecdote/idees.js');
  for (const { forme } of IDEES) assert.ok(forme in FORMES, forme);
  assert.equal(mettreEnForme('dit', ' « Du coup » '), 'Cette personne dit tout le temps : “Du coup”');
  assert.equal(mettreEnForme('surnom', 'Crevette', 'Léa'), 'Léa s’est longtemps fait appeler “Crevette”');
  assert.equal(mettreEnForme('histoire', ' « Oui » dit-il. '), '« Oui » dit-il.');
  assert.equal(mettreEnForme('dit', ' « … » '), '', 'rien à dire');

  // Le mot seul est trop court pour le serveur ; mis en forme, il fait une question.
  const { id, cle, personnes } = await creer('Léa', 'Ana', 'Hugo');
  await refuse(400, 'deposer', { id, sur: personnes[0].id, texte: 'Du coup' });
  for (const [forme, mots] of [['dit', 'Ok'], ['dit', 'Léa arrive !'], ['surnom', 'Bob']]) {
    await reussi('deposer', { id, sur: personnes[0].id, texte: mettreEnForme(forme, mots) });
  }
  const textes = versLeJeu(await reussi('gerer', { id, cle })).questions.map((q) => q.texte);
  assert.deepEqual(textes.sort(), [
    'De qui parle cette anecdote ? « Cette personne dit tout le temps : “cette personne arrive !” »',
    'De qui parle cette anecdote ? « Cette personne dit tout le temps : “Ok” »',
    'De qui parle cette anecdote ? « Cette personne s’est longtemps fait appeler “Bob” »',
  ].sort());

  assert.deepEqual(questionToutePrete(mettreEnForme('dit', 'Ok', 'Léa'), 'Léa'), { texte: 'Que dit Léa tout le temps ?', bonne: 'Ok' });
  assert.deepEqual(questionToutePrete(mettreEnForme('surnom', 'Bob', 'Léa'), 'Léa'), { texte: 'Quel surnom Léa a longtemps porté ?', bonne: 'Bob' });
  assert.equal(questionToutePrete(HISTOIRE, 'Léa'), null);

  // Seule en jeu, le prénom y est ; si d'autres la rejoignent, il s'efface.
  assert.equal(sansLePrenom(mettreEnForme('dit', 'Ok', 'Léa'), 'Léa'), 'Cette personne dit tout le temps : “Ok”');
});

test('l’invitation dit ce qu’on propose, et porte le lien', async () => {
  const { invitation } = await import('../web/site/quiz-perso/commun.js');
  const p = (...noms) => noms.map((nom) => ({ nom }));
  const lien = 'https://exemple.test/anecdote/#abc';
  const bande = invitation(p('Léa', 'Hugo', 'Ana'), lien);
  assert.match(bande, /quiz sur Léa, Hugo et Ana,/);
  assert.match(bande, /deviner de qui parle/);
  assert.ok(bande.endsWith(`\n${lien}`), 'rien ne se colle au lien');
  assert.match(invitation(p('Léa'), lien), /fausses réponses.*N’en parle pas à Léa/s);
  assert.match(invitation(p(...'abcdefg'), lien), /quiz sur chacun de nous,/);
});

test('chacun reprend son anecdote, et seulement la sienne', async () => {
  const { id, cle, sur } = await creer();
  const mien = await reussi('deposer', { id, sur, texte: HISTOIRE });
  const autre = await reussi('deposer', { id, sur, texte: 'Une autre histoire sur Léa.' });
  await refuse(403, 'retirer', { id, numero: autre.numero, retrait: mien.retrait });
  await reussi('retirer', { id, ...mien });
  await refuse(404, 'retirer', { id, ...mien });
  const { anecdotes } = await reussi('gerer', { id, cle });
  assert.deepEqual(anecdotes.map((a) => a.id), [autre.numero]);
});

test('l’organisateur qui lit le dit, et lui seul peut le dire', async () => {
  const { id, cle } = await creer('Léa', 'Ana');
  assert.ok(!(await reussi('gerer', { id, cle })).lu);
  await refuse(403, 'lire', { id });
  await reussi('lire', { id, cle });
  assert.equal((await reussi('gerer', { id, cle })).lu, true);
});

test('un quiz naît dans un compte, s’ouvre sans son lien, et pour ce compte seul', async () => {
  const session = async (email) => {
    let code;
    await demanderUnCode(email, (_, c) => { code = c; return {}; });
    return (await ouvrirParCode(email, code)).jeton;
  };
  const avec = async (jeton, action, donnees = {}) => handleAnecdotesRequest({
    method: 'POST', body: { action, ...donnees }, headers: jeton ? { authorization: `Bearer ${jeton}` } : {},
  });
  const [moi, telephone, autre] = [await session('a@example.com'), await session('a@example.com'), await session('b@example.com')];
  const demande = { personnes: ['Léa', 'Ana'], organisateur: 'Paul' };

  // Sans compte, pas de quiz. Une faute dans les prénoms se dit avant la connexion.
  assert.equal((await avec('', 'creer', demande)).status, 401);
  assert.equal((await avec('faux', 'creer', demande)).status, 401);
  assert.equal((await avec('', 'creer', { ...demande, session: moi })).status, 401);
  assert.equal((await avec('', 'creer', { ...demande, personnes: [] })).status, 400);
  assert.equal((await avec('', 'miens')).status, 401);
  const { id, cle } = (await avec(moi, 'creer', demande)).body;

  // La clé reste demandée pour ranger, et ranger deux fois ne change rien.
  assert.equal((await avec(moi, 'ranger', { id })).status, 403);
  assert.equal((await avec('', 'ranger', { id, cle })).status, 401);
  assert.equal((await avec(moi, 'ranger', { id, cle })).status, 200);

  // Un autre appareil du même compte, sans la clé.
  assert.deepEqual((await avec(telephone, 'miens')).body.quiz.map((q) => [q.id, q.personnes]), [[id, ['Léa', 'Ana']]]);
  await avec(telephone, 'nommer', { id, nom: 'Réveillon' });
  assert.equal((await avec(moi, 'miens')).body.quiz[0].nom, 'Réveillon');
  assert.equal((await avec(autre, 'nommer', { id, nom: 'Volé' })).status, 403);
  const vu = await avec(telephone, 'gerer', { id });
  assert.equal(vu.status, 200);
  assert.equal(vu.body.range, true);
  assert.ok(!('compte' in vu.body) && !('cle' in vu.body));
  await reussi('gerer', { id, cle });

  // Personne d'autre, et un jeton glissé dans le corps ne compte pas.
  assert.equal((await avec(autre, 'gerer', { id })).status, 403);
  assert.equal((await avec('faux', 'gerer', { id })).status, 403);
  await refuse(403, 'gerer', { id, session: moi, jeton: moi });
  assert.equal((await avec(autre, 'ranger', { id, cle })).status, 409);
  assert.deepEqual((await avec(autre, 'miens')).body.quiz, []);
  assert.ok(!('range' in await reussi('voir', { id })));

  // Fermer la récolte ne sort pas le quiz du compte ; l'effacer, si.
  assert.equal((await avec(telephone, 'ouvrir', { id, ouvert: false })).status, 200);
  assert.equal((await avec(telephone, 'miens')).body.quiz.length, 1);
  assert.equal((await avec(telephone, 'supprimer', { id })).status, 200);
  assert.deepEqual((await avec(moi, 'miens')).body.quiz, []);

  // Le compte parti, le lien privé marche encore, et peut rejoindre un compte neuf.
  // C'est aussi le cas des quiz créés avant que le compte soit obligatoire.
  const second = (await avec(moi, 'creer', demande)).body;
  await handleCompteRequest({ method: 'POST', query: { action: 'supprimer' }, headers: { authorization: `Bearer ${moi}` } });
  assert.equal((await avec(moi, 'gerer', { id: second.id })).status, 403);
  await reussi('gerer', { id: second.id, cle: second.cle });
  assert.equal((await avec(autre, 'ranger', { id: second.id, cle: second.cle })).status, 200);
});

test('la voix : pour les comptes permis seulement, d’un texte composé ici', async (t) => {
  let code;
  await demanderUnCode('voix@example.com', (_, c) => { code = c; return {}; });
  const { jeton } = await ouvrirParCode('voix@example.com', code);
  const avec = (action, donnees) => handleAnecdotesRequest({
    method: 'POST', body: { action, ...donnees }, headers: { authorization: `Bearer ${jeton}` },
  });
  const { id, cle, sur } = await creer('Léa', 'Ana');
  const { numero } = await reussi('deposer', { id, sur, texte: HISTOIRE, auteur: 'Hugo' });
  const demande = { id, cle, numero, quoi: 'question', texte: 'Dis autre chose' };

  const vraiFetch = globalThis.fetch;
  const vus = [];
  let reponse = () => new Response(nodeFs.readFileSync('web/quiz/audio/troy/emcee/clasheur/podium/0.mp3'));
  globalThis.fetch = async (url, options) => { vus.push({ url, ...options }); return reponse(); };
  t.after(() => {
    globalThis.fetch = vraiFetch;
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.QUIZROOM_VOIX_COMPTES;
  });

  // Ni clé, ni liste : personne, et rien ne part.
  assert.equal((await avec('gerer', { id, cle })).body.voix, false);
  assert.equal((await avec('parler', demande)).status, 403);
  process.env.ELEVENLABS_API_KEY = 'cle-d-essai';
  assert.equal((await avec('parler', demande)).status, 403);
  process.env.QUIZROOM_VOIX_COMPTES = 'autre@example.com, Voix@example.com';
  await refuse(401, 'parler', demande);
  assert.equal((await reussi('gerer', { id, cle })).voix, false);
  assert.equal(vus.length, 0);

  assert.equal((await avec('gerer', { id, cle })).body.voix, true);
  const { status, body } = await avec('parler', demande);
  assert.equal(status, 200, body.error);
  assert.ok(body.secondes > 1 && body.audio.length > 1000);
  const dit = JSON.parse(vus[0].body).text;
  assert.match(dit, /Cette personne a oublié son propre gâteau dans le train\. Alors, c’est qui \?$/);
  assert.ok(!/Léa|Hugo|autre chose/.test(dit), dit);
  await avec('parler', { ...demande, quoi: 'reponse' });
  assert.match(JSON.parse(vus[1].body).text, /Léa/);
  assert.equal((await avec('parler', { ...demande, quoi: 'tout' })).status, 400);
  await avec('parler', { ...demande, quoi: 'retard', numero: sur, rang: 1 });
  assert.equal(JSON.parse(vus[2].body).text, 'Léa, le bas du classement te va à ravir.');
  assert.equal((await avec('parler', { ...demande, quoi: 'retard', numero: sur, rang: 99 })).status, 400);
  assert.equal((await avec('parler', { ...demande, quoi: 'retard', numero: 'inconnu', rang: 0 })).status, 400);
  assert.equal(vus.length, 3);

  reponse = () => new Response('{"detail":{"code":"quota_exceeded"}}', { status: 401 });
  assert.equal((await avec('parler', demande)).status, 402);
});

test('les piques de Troy : assez variées, sans accord sur la personne', () => {
  for (const liste of [AVANT, APRES]) assert.ok(new Set(liste).size === liste.length && liste.length >= 30);
  assert.ok(APRES.every((r) => r.includes('{nom}')) && AVANT.every((r) => !r.includes('{')));
  const dits = Array.from({ length: 20 }, (_, rang) => texteDit('reponse', { recit: '', nom: 'Léa', rang }));
  assert.equal(new Set(dits).size, 20);
  assert.ok(dits.every((d) => !d.includes('{nom}')));
  // Une anecdote déjà ponctuée ne prend pas un second point, et les nombres s'écrivent.
  assert.match(texteDit('question', { recit: 'Avait 18 ans…', nom: 'Léa', rang: 0 }), /dix-huit ans… Alors/);
});

test('dans une partie, Troy ne présente pas deux anecdotes avec la même phrase', () => {
  assert.equal(AVANT.length % PHRASES, 0);
  assert.equal(APRES.length % PHRASES, 0);
  const jeu = versLeJeu({
    pack: 'perso-phrases000', expire: Date.now() + 1e6,
    personnes: [{ id: 'l', nom: 'Léa' }, { id: 'a', nom: 'Ana' }],
    anecdotes: Array.from({ length: 99 }, (_, i) => ({ id: `n${i}`, sur: 'l', texte: HISTOIRE, question: null })),
  });
  ajouterQuestions(jeu.questions);
  const vues = {};
  const rang = new Map(jeu.questions.map((q, i) => [q.id, i]));
  for (let partie = 0; partie < 4; partie += 1) {
    const tirees = tirerQuestions({ sources: [jeu.id], nombre: 20, vues });
    assert.equal(tirees.length, 20);
    assert.ok(tirees.every((q) => vues[q.id] == null), 'les anecdotes neuves restent devant');
    for (const liste of [32, AVANT.length]) {
      assert.equal(new Set(tirees.map((q) => rang.get(q.id) % liste)).size, 20, `partie ${partie + 1}`);
    }
    for (const q of tirees) vues[q.id] = partie;
  }
});

test('les clips restent sur l’appareil, se refont si le texte change, et partent avec le quiz', async () => {
  const boite = new Map();
  const sons = new Map();
  globalThis.localStorage = { getItem: (k) => boite.get(k) ?? null, setItem: (k, v) => boite.set(k, v) };
  globalThis.caches = { open: async () => ({ put: async (k, v) => sons.set(k, v), delete: async (k) => sons.delete(k) }) };
  try {
    const quiz = {
      pack: 'perso-aaaaaaaaaa', expire: Date.now() + 1e6,
      personnes: [{ id: 'l', nom: 'Léa' }, { id: 'a', nom: 'Ana' }],
      anecdotes: [{ id: 'abc', sur: 'l', texte: HISTOIRE, question: null }],
    };
    const jeu = versLeJeu(quiz);
    const aFaire = clipsAFaire(jeu);
    assert.equal(aFaire.length, 2 + 2 * 10, 'deux clips par anecdote, dix piques par joueur');
    assert.deepEqual(aFaire.slice(0, 2).map((c) => [c.clip, c.numero]), [['question/perso-aaaaaaaaaa-abc', 'abc'], ['reponse/perso-aaaaaaaaaa-abc', 'abc']]);
    await rangerUnClip(aFaire[0], { audio: 'AAAA', secondes: 4.2 });
    assert.deepEqual(clipsPerso().durees, {}, 'un quiz qui n’est pas installé ne dit rien');
    installerLePerso(jeu);
    assert.deepEqual(clipsPerso().durees, { 'question/perso-aaaaaaaaaa-abc': 4.2 });
    assert.equal(clipsAFaire(jeu).length, 21);
    const pique = clipsAFaire(jeu).at(-1);
    await rangerUnClip(pique, { audio: 'AAAA', secondes: 3 });
    assert.equal(clipsPerso().durees[pique.clip], 3);
    const prevues = piquesDeRetard(jeu.questions);
    assert.deepEqual(prevues.map((p) => p.nom), ['Léa', 'Ana']);
    assert.deepEqual(prevues.map((p) => p.piques.length), [10, 1], 'les piques enregistrées, s’il y en a');
    const corrige = versLeJeu({ ...quiz, anecdotes: [{ ...quiz.anecdotes[0], question: { texte: 'Cette personne a perdu un gâteau.' } }] });
    assert.equal(clipsAFaire(corrige).length, 2 + 19);
    oublierLePerso(jeu.id);
    await new Promise((ok) => setTimeout(ok, 10));
    assert.equal(sons.size, 0);
    assert.equal(boite.get('quizroom.perso.voix'), '{}');
  } finally {
    delete globalThis.localStorage;
    delete globalThis.caches;
  }
});

test('Troy chambre les derniers : pas trop souvent, ni toujours la même personne', () => {
  const noms = ['Ana', 'Bob', 'Cléo', 'Dan', 'Eva'];
  const joueurs = noms.map((name, i) => ({ id: String(i), name }));
  const retardataires = noms.map((nom) => ({
    nom, piques: Array.from({ length: 6 }, (_, n) => ({ id: `retard/perso-x-${nom}-${n}`, texte: `${nom}, pique ${n}.` })),
  }));
  const jouer = (options) => {
    oublierLesPacks();
    const questions = tirerQuestions({ nombre: 20, types: ['qcm'] });
    const regie = creerRegie({ questions, persona: 'clasheur', retardataires, ...options });
    let t = 1000;
    regie.lancer(t, joueurs);
    const dites = [];
    let vue = 0;
    for (let i = 0; i < 3000; i += 1) {
      const e = regie.etatPublic(joueurs);
      if (e.phase === 'podium') break;
      if (e.phase === 'manche' && e.manche !== vue) {
        vue = e.manche;
        const clip = e.annonceClips.find((c) => c.startsWith('retard/'));
        if (clip) {
          assert.ok(e.annonce.includes('pique') && e.annonceDite.includes('pique'));
          dites.push({ manche: vue, clip, nom: clip.split('-')[2] });
        }
      }
      // Ana, Bob et Cléo trouvent toujours ; Dan et Eva, jamais.
      t += 1000;
      if (e.phase === 'manche' && t > e.reponsesAt) {
        const { bonne } = questions[e.manche - 1];
        regie.encaisser(joueurs.map((j, k) => ({
          playerId: j.id, round: e.manche, reponse: k < 3 ? bonne : (bonne + 1) % 4, elapsedMs: 0,
        })));
      }
      regie.avancer(t, joueurs);
    }
    return dites;
  };
  const dites = jouer();
  assert.ok(dites.length >= 3 && dites.length <= 6, JSON.stringify(dites));
  assert.ok(dites.every((d, i) => d.manche >= 3 && d.manche < 20 && (!i || d.manche - dites[i - 1].manche >= 3)));
  assert.ok(dites.every((d) => ['Dan', 'Eva'].includes(d.nom)), JSON.stringify(dites));
  assert.ok(dites.every((d, i) => !i || d.nom !== dites[i - 1].nom), 'chacun son tour');
  assert.equal(new Set(dites.map((d) => d.clip)).size, dites.length);
  assert.deepEqual(jouer({ persona: 'classique' }), []);
  assert.deepEqual(jouer({ retardataires: [] }), []);
});

test('la récolte se ferme, se rouvre, et tout s’efface', async () => {
  const { id, cle, sur } = await creer();
  await reussi('ouvrir', { id, cle, ouvert: false });
  await refuse(409, 'deposer', { id, sur, texte: HISTOIRE });
  await reussi('ouvrir', { id, cle, ouvert: true });
  await reussi('deposer', { id, sur, texte: HISTOIRE });
  await reussi('supprimer', { id, cle });
  await refuse(404, 'voir', { id });
  await refuse(404, 'gerer', { id, cle });
  await refuse(404, 'deposer', { id, sur, texte: HISTOIRE });
});

test('l’heure de fin : facultative, elle ferme la récolte toute seule', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const MINUTE = 60 * 1000;
  const { id, cle, sur } = await creer();
  const raconter = { id, sur, texte: HISTOIRE };
  assert.equal((await reussi('voir', { id })).cloture, null);

  for (const fin of [Date.now(), Date.now() - 1, 'demain', NaN, 1.5, {}, Date.now() + DUREE_JOURS * 24 * 60 * MINUTE]) {
    await refuse(400, 'minuter', { id, cle, fin });
  }
  const fin = Date.now() + 30 * MINUTE;
  assert.deepEqual((await reussi('minuter', { id, cle, fin })).cloture, { fin, reste: 30 * MINUTE });
  t.mock.timers.tick(29 * MINUTE);
  assert.deepEqual((await reussi('voir', { id })).cloture, { fin, reste: MINUTE });
  await reussi('deposer', raconter);

  // Repoussée, puis passée : fermée pour tous, sans que personne n'ait rien touché.
  await reussi('minuter', { id, cle, fin: fin + 10 * MINUTE });
  t.mock.timers.tick(2 * MINUTE);
  await reussi('deposer', raconter);
  t.mock.timers.tick(9 * MINUTE);
  await refuse(409, 'deposer', raconter);
  for (const vu of [await reussi('voir', { id }), await reussi('gerer', { id, cle })]) {
    assert.equal(vu.ouvert, false);
    assert.equal(vu.cloture, null);
  }
  assert.equal((await reussi('gerer', { id, cle })).total, 2);
  await refuse(409, 'minuter', { id, cle, fin: Date.now() + MINUTE });

  // Rouverte, elle ne se referme pas aussitôt. L'heure s'enlève aussi.
  await reussi('ouvrir', { id, cle, ouvert: true });
  await reussi('deposer', raconter);
  await reussi('minuter', { id, cle, fin: Date.now() + MINUTE });
  assert.equal((await reussi('minuter', { id, cle, fin: null })).cloture, null);
  t.mock.timers.tick(2 * MINUTE);
  await reussi('deposer', raconter);

  const { enClair, invitation } = await import('../web/site/quiz-perso/commun.js');
  assert.deepEqual([51 * 60, 24 * 60, 125, 59.99, 4.15, 0.15].map((m) => enClair(Math.round(m * MINUTE))),
    ['2 jours 3 h', '1 jour', '2 h 05 min', '1 h 00 min', '4 min 09 s', '9 s']);
  assert.match(invitation([{ nom: 'Léa' }], 'x', '', new Date(2026, 11, 31, 18).getTime()), /délai pour raconter : jeudi 31 décembre à 18:00\./);
  assert.doesNotMatch(invitation([{ nom: 'Léa' }], 'x'), /délai/);
});

test('les textes sont bornés et nettoyés, jamais coupés en silence', async () => {
  const { id, cle, sur } = await creer();
  await refuse(400, 'creer', { personnes: ['  '], organisateur: 'Paul' });
  await refuse(400, 'deposer', { id, sur, texte: 'court' });
  await refuse(400, 'deposer', { id, sur, texte: { toString: () => HISTOIRE } });
  await refuse(400, 'deposer', { id, sur, texte: 'x'.repeat(ANECDOTE_MAX + 1) });
  await reussi('deposer', { id, sur, texte: 'x'.repeat(ANECDOTE_MAX) });
  await reussi('deposer', { id, sur, texte: '  Du\u0000 texte\n\nsur \u202Eplusieurs lignes ', auteur: 'z'.repeat(99) });
  const { anecdotes } = await reussi('gerer', { id, cle });
  assert.equal(anecdotes[1].texte, 'Du texte sur plusieurs lignes');
  assert.equal(anecdotes[1].auteur.length, 30);

  const numero = anecdotes[0].id;
  const question = { texte: 'Laquelle ?', bonne: 'A', fausses: ['B', 'C', 'D'] };
  const essai = (autre) => ({ id, cle, numero, question: { ...question, ...autre } });
  await refuse(400, 'preparer', essai({ fausses: ['B', 'C'] }));
  await refuse(400, 'preparer', essai({ fausses: ['B', 'C', ' '] }));
  await refuse(400, 'preparer', essai({ fausses: ['B', 'C', 'a'] }));
  await refuse(400, 'preparer', essai({ bonne: 'x'.repeat(REPONSE_MAX + 1) }));
  await refuse(404, 'preparer', { ...essai({}), numero: 'inconnu' });
  await refuse(404, 'preparer', { ...essai({}), numero: '__proto__' });
  await reussi('preparer', essai({}));
});

test('les abus : robots, rafales, quiz trop plein, demandes de travers', async () => {
  const { id, cle, sur } = await creer();
  await reussi('deposer', { id, sur, texte: HISTOIRE, site: 'http://spam' });
  assert.equal((await reussi('gerer', { id, cle })).anecdotes.length, 0);

  for (let i = 0; i < 40; i += 1) await reussi('deposer', { id, sur, texte: HISTOIRE }, '1.2.3.4');
  await refuse(429, 'deposer', { id, sur, texte: HISTOIRE }, '1.2.3.4');
  for (let i = 40; i < ANECDOTES_MAX; i += 1) await reussi('deposer', { id, sur, texte: HISTOIRE }, `5.6.7.${i % 2}`);
  await refuse(409, 'deposer', { id, sur, texte: HISTOIRE }, '9.9.9.9');

  await refuse(404, 'constructor');
  await refuse(404, 'voir', { id: '../../autre' });
  assert.equal((await handleAnecdotesRequest({ method: 'GET' })).status, 405);
  assert.equal((await handleAnecdotesRequest({ method: 'POST', body: null })).status, 404);
});

test('le quiz disparaît à sa date, sans qu’un dépôt la repousse', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { id, cle, sur } = await creer();
  t.mock.timers.tick((DUREE_JOURS - 1) * 24 * 3600 * 1000);
  await reussi('deposer', { id, sur, texte: HISTOIRE });
  t.mock.timers.tick(24 * 3600 * 1000 + 1);
  await refuse(404, 'gerer', { id, cle });
});

test('sur Redis : un champ par anecdote, la date de fin à chaque écriture, aucun secret en clair', async (t) => {
  const tables = new Map();
  const vues = [];
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    const [verbe, cle, ...reste] = JSON.parse(body);
    vues.push([verbe, cle, ...reste]);
    const table = tables.get(cle) ?? new Map();
    let result = 1;
    if (verbe === 'HSET') {
      for (let i = 0; i < reste.length; i += 2) table.set(reste[i], reste[i + 1]);
      tables.set(cle, table);
    }
    if (verbe === 'HGETALL') result = [...table].flat();
    if (verbe === 'HDEL') reste.forEach((c) => table.delete(c));
    if (verbe === 'DEL') tables.delete(cle);
    return { ok: true, json: async () => ({ result }) };
  });
  process.env.UPSTASH_REDIS_REST_URL = 'http://faux';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'x';
  t.after(() => { delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; });

  // Un module neuf : le premier a déjà choisi la mémoire.
  const { handleAnecdotesRequest: surRedis } = await import('../lib/anecdotes.js?redis');
  const faire = async (action, donnees) => {
    const { status, body } = await surRedis({
      method: 'POST',
      body: { action, ...donnees },
      headers: { 'x-forwarded-for': '1.2.3.4', authorization: `Bearer ${paul.jeton}` },
    });
    assert.equal(status, 200, body.error);
    return body;
  };
  const { id, cle, expire } = await faire('creer', { personnes: ['Léa', 'Ana'], organisateur: 'Paul' });
  const sur = (await faire('voir', { id })).personnes[0].id;
  const { numero, retrait } = await faire('deposer', { id, sur, texte: HISTOIRE });
  assert.equal((await faire('gerer', { id, cle })).anecdotes[0].texte, HISTOIRE);

  const ecritures = vues.filter(([v]) => v === 'HSET');
  const fins = vues.filter(([v]) => v === 'EXPIREAT');
  assert.equal(ecritures.length, fins.length);
  assert.ok(fins.every(([, , quand]) => quand === String(Math.floor(expire / 1000))));
  const brut = JSON.stringify(vues);
  assert.ok(!brut.includes(cle) && !brut.includes(retrait) && !brut.includes('1.2.3.4'));

  await faire('retirer', { id, numero, retrait });
  assert.deepEqual((await faire('gerer', { id, cle })).anecdotes, []);
  await faire('supprimer', { id, cle });
  assert.equal(tables.size, 0);
});

/* --- L'IA ------------------------------------------------------------------ */

const PROPOSEE = {
  question: 'Qu’a oublié Léa dans le train ?', bonne: 'Son propre gâteau',
  fausse1: 'Son chat', fausse2: 'Sa valise de déguisements', fausse3: 'Un trombone',
};

// Le client de l'IA garde l'adresse de son premier appel : un seul port pour tous.
let portIA = 0;

test('l’IA relit à la place de l’organisateur : elle corrige, il décide', async (t) => {
  const { id, cle, personnes } = await creer('Léa', 'Hugo');
  const [lea, hugo] = personnes;
  const deposer = (sur, texte) => reussi('deposer', { id, sur: sur.id, texte, auteur: 'Gaspard' });
  const envois = {
    bon: await deposer(lea, 'Cette personne a dormi dans une baignoire.'),
    corrige: await deposer(lea, 'Lea elle a perdu ses clef dans un volcan'),
    double: await deposer(lea, 'Cette personne a passé la nuit dans une baignoire.'),
    dur: await deposer(hugo, 'Une histoire délicate à raconter.'),
    main: await deposer(hugo, 'Un texte que Paul a repris lui-même.'),
    reprise: await deposer(hugo, 'Une histoire reprise par son auteur.'),
  };
  await reussi('preparer', { id, cle, numero: envois.main.numero, question: { texte: 'Le texte de Paul.' } });
  assert.equal((await reussi('gerer', { id, cle })).tri, false, 'sans clé, pas de bouton');
  await refuse(503, 'trier', { id, cle });

  const recues = [];
  let repondre = null;
  const serveur = createServer(async (req, res) => {
    let brut = '';
    for await (const bout of req) brut += bout;
    const contenu = JSON.parse(JSON.parse(brut).messages[0].content);
    recues.push(contenu);
    const { corps = {}, fin = 'end_turn' } = await repondre(contenu);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', stop_reason: fin, content: [{ type: 'text', text: JSON.stringify(corps) }], usage: {} }));
  });
  await new Promise((ok) => { serveur.listen(portIA, '127.0.0.1', ok); });
  portIA = serveur.address().port;
  process.env.ANTHROPIC_API_KEY = 'cle-de-test';
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${serveur.address().port}`;
  t.after(() => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_BASE_URL;
    serveur.closeAllConnections();
    serveur.close();
  });

  await refuse(403, 'trier', { id });
  await refuse(403, 'mettreDeCote', { id, numeros: [envois.bon.numero], hors: true });
  assert.equal(recues.length, 0);

  repondre = async ({ a_relire: liste }) => {
    // Pendant que l'IA lit, un proche reprend la sienne.
    await reussi('retirer', { id, ...envois.reprise });
    const n = (bout) => liste.find((a) => a.texte.includes(bout)).n;
    return { corps: { anecdotes: liste.map((a) => ({
      n: a.n,
      texte: a.texte.startsWith('Lea') ? 'Léa a perdu ses clés dans un volcan.' : `${a.texte}`,
      avis: a.texte.includes('délicate') ? 'sensible' : 'ok',
      // Les deux se désignent l'une l'autre : une seule doit partir.
      doublon_de: a.texte.includes('nuit') ? n('dormi') : a.texte.includes('dormi') ? n('nuit') : 0,
    })).map((l) => (l.n === n('repris lui') ? { ...l, texte: 'Réécrit par l’IA.' } : l)) } };
  };
  assert.deepEqual(await reussi('trier', { id, cle }), { relues: 5, reste: 1 });
  assert.doesNotMatch(JSON.stringify(recues), /Gaspard|"Paul"/);

  const etat = await reussi('gerer', { id, cle });
  assert.equal(etat.anecdotes.length, 5, 'une anecdote reprise ne revient pas');
  const de = (nom) => etat.anecdotes.find((a) => a.id === envois[nom].numero);
  assert.equal(de('corrige').question.texte, 'cette personne a perdu ses clés dans un volcan.'.replace(/^c/, 'C'));
  assert.equal(de('corrige').texte, 'Lea elle a perdu ses clef dans un volcan', 'l’original reste');
  assert.equal(de('main').question.texte, 'Le texte de Paul.');
  assert.equal(de('bon').question, null);
  assert.equal(de('dur').tri.avis, 'sensible');
  assert.equal([de('bon'), de('double')].filter((a) => a.tri.avis === 'doublon').length, 1);

  // Rien ne sort du jeu sans l'organisateur, et tout peut y revenir.
  assert.equal(versLeJeu(etat).questions.length, 5);
  await reussi('mettreDeCote', { id, cle, numeros: [envois.dur.numero], hors: true });
  assert.equal(versLeJeu(await reussi('gerer', { id, cle })).questions.length, 4);
  await reussi('mettreDeCote', { id, cle, numeros: [envois.dur.numero], hors: false });
  assert.equal(versLeJeu(await reussi('gerer', { id, cle })).questions.length, 5);
  await refuse(404, 'mettreDeCote', { id, cle, numeros: ['inconnu'], hors: true });

  // Quiz plein : ce qu'on retire du jeu rend sa place, et ne revient que s'il en reste.
  const libres = (await reussi('gerer', { id, cle })).places;
  assert.equal(libres, ANECDOTES_MAX - 5);
  const remplir = (i) => reussi('deposer', { id, sur: lea.id, texte: HISTOIRE }, `7.7.7.${i % 4}`);
  const ajoutees = [];
  for (let i = 0; i < libres; i += 1) ajoutees.push(await remplir(i));
  await refuse(409, 'deposer', { id, sur: lea.id, texte: HISTOIRE }, '7.7.8.1');
  await reussi('mettreDeCote', { id, cle, numeros: [envois.dur.numero], hors: true });
  assert.equal((await reussi('gerer', { id, cle })).places, 1);
  ajoutees.push(await remplir(0));
  await refuse(409, 'deposer', { id, sur: lea.id, texte: HISTOIRE }, '7.7.8.1');
  await refuse(409, 'mettreDeCote', { id, cle, numeros: [envois.dur.numero], hors: false });
  for (const a of ajoutees) await reussi('retirer', { id, ...a });
  await reussi('mettreDeCote', { id, cle, numeros: [envois.dur.numero], hors: false });

  // Tout est relu : plus d'appel payant. Une nouvelle arrive : elle seule part.
  const avant = recues.length;
  assert.deepEqual(await reussi('trier', { id, cle }), { relues: 0, reste: 0 });
  assert.equal(recues.length, avant);

  // Refusé en bloc, le lot est relu une par une, et rien n'est réécrit pour celle qui fâche.
  const fache = await deposer(lea, 'Celle que l’IA refuse de lire.');
  await deposer(lea, 'Celle que l’IA lit volontiers.');
  repondre = ({ a_relire: liste }) => (JSON.stringify(liste).includes('refuse') ? { fin: 'refusal' }
    : { corps: { anecdotes: liste.map((a) => ({ n: a.n, texte: a.texte, avis: 'ok', doublon_de: 0 })) } });
  assert.deepEqual(await reussi('trier', { id, cle }), { relues: 2, reste: 0 });
  assert.equal(recues.at(-1).deja_la.length, 3, 'les autres de la même personne, pour les doublons');
  const refusee = (await reussi('gerer', { id, cle })).anecdotes.find((a) => a.id === fache.numero);
  assert.equal(refusee.tri.avis, 'refus');
  assert.equal(refusee.question, null);

  // Effacer une anecdote emporte sa relecture ; une réponse vide ne marque rien.
  await reussi('ecarter', { id, cle, numero: fache.numero });
  const plein = await creer('Léa', 'Hugo');
  for (let i = 0; i < LOT + 1; i += 1) await reussi('deposer', { id: plein.id, sur: plein.sur, texte: `Histoire numéro ${i} de la série.` });
  repondre = () => ({ corps: { anecdotes: [] } });
  await refuse(503, 'trier', { id: plein.id, cle: plein.cle });
  repondre = ({ a_relire: liste }) => ({ corps: { anecdotes: liste.map((a) => ({ n: a.n, texte: a.texte, avis: 'ok', doublon_de: 99 })) } });
  assert.deepEqual(await reussi('trier', { id: plein.id, cle: plein.cle }), { relues: LOT, reste: 1 });

  // Un plafond par quiz, même si l'IA s'emmêle à chaque fois.
  repondre = () => ({ corps: { anecdotes: [] } });
  for (let i = 2; i < LOTS_PAR_QUIZ; i += 1) await refuse(503, 'trier', { id: plein.id, cle: plein.cle });
  await refuse(429, 'trier', { id: plein.id, cle: plein.cle });

  // Seule en jeu, c'est l'autre bouton.
  const seule = await creer('Léa');
  await refuse(409, 'trier', { id: seule.id, cle: seule.cle });
});

test('l’IA propose sans rien enregistrer, et n’apprend que le nécessaire', async (t) => {
  const { id, cle, sur } = await creer();
  const { numero } = await reussi('deposer', { id, sur, texte: HISTOIRE, auteur: 'Gaspard' });

  // Sans clé : ni bouton, ni appel.
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal((await reussi('voir', { id })).ia, false);
  await refuse(503, 'proposer', { id, cle, numero });

  const recues = [];
  let repondre = () => ({ corps: PROPOSEE });
  const serveur = createServer(async (req, res) => {
    let brut = '';
    for await (const bout of req) brut += bout;
    recues.push({ corps: JSON.parse(brut), beta: req.headers['anthropic-beta'], url: req.url });
    const { status = 200, corps, texte = JSON.stringify(corps), fin = 'end_turn' } = repondre();
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(status === 200
      ? { id: 'm', type: 'message', role: 'assistant', stop_reason: fin, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: texte }], usage: {} }
      : { type: 'error', error: { type: 'x', message: HISTOIRE } }));
  });
  await new Promise((ok) => { serveur.listen(portIA, '127.0.0.1', ok); });
  portIA = serveur.address().port;
  process.env.ANTHROPIC_API_KEY = 'cle-de-test';
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${serveur.address().port}`;
  const journal = t.mock.method(console, 'error', () => {});
  t.after(() => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_BASE_URL;
    serveur.closeAllConnections();
    serveur.close();
  });

  assert.equal((await reussi('voir', { id })).ia, true);
  await refuse(403, 'proposer', { id, numero });
  await refuse(404, 'proposer', { id, cle, numero: 'inconnu' });
  assert.equal(recues.length, 0, 'aucun appel payant pour une demande refusée');

  const { question } = await reussi('proposer', { id, cle, numero });
  assert.deepEqual(question, {
    texte: PROPOSEE.question, bonne: PROPOSEE.bonne, fausses: [PROPOSEE.fausse1, PROPOSEE.fausse2, PROPOSEE.fausse3],
  });
  assert.equal((await reussi('gerer', { id, cle })).anecdotes[0].question, null);

  const [{ corps, beta }] = recues;
  assert.deepEqual(JSON.parse(corps.messages[0].content), { prenom: 'Léa', anecdote: HISTOIRE });
  assert.doesNotMatch(JSON.stringify(corps), new RegExp(`Gaspard|Paul|${id}|${cle}`));
  assert.equal(corps.output_config.format.type, 'json_schema');
  assert.equal(corps.fallbacks, 'default');
  assert.match(beta, /server-side-fallback-2026-07-01/);

  // À plusieurs, rien à inventer : ni bouton, ni appel.
  const bande = await creer('Léa', 'Hugo');
  const sienne = await reussi('deposer', { id: bande.id, sur: bande.sur, texte: HISTOIRE });
  assert.equal((await reussi('gerer', { id: bande.id, cle: bande.cle })).ia, false);
  await refuse(409, 'proposer', { id: bande.id, cle: bande.cle, numero: sienne.numero });
  assert.equal(recues.length, 1);

  // Tout ce qui peut clocher donne un message clair, jamais une question bancale.
  const cas = [
    [422, { corps: {}, fin: 'refusal' }],
    [503, { corps: PROPOSEE, fin: 'max_tokens' }],
    [503, { corps: PROPOSEE, fin: 'schema_enforcement_failed' }],
    [503, { texte: '{"question": "cou' }],
    [503, { corps: { ...PROPOSEE, fausse1: 'x'.repeat(REPONSE_MAX + 1) } }],
    [503, { corps: { ...PROPOSEE, fausse2: PROPOSEE.bonne } }],
    [503, { status: 401 }],
  ];
  for (const [attendu, reponse] of cas) {
    repondre = () => reponse;
    await refuse(attendu, 'proposer', { id, cle, numero });
  }
  assert.ok(!JSON.stringify(journal.mock.calls.map((c) => c.arguments)).includes('gâteau'), 'pas d’anecdote dans les journaux');

  // Les trois plafonds, du plus étroit au plus large.
  repondre = () => ({ corps: PROPOSEE });
  for (let i = 0; i < PROPOSITIONS_PAR_HEURE; i += 1) await reussi('proposer', { id, cle, numero }, '2.2.2.2');
  await refuse(429, 'proposer', { id, cle, numero }, '2.2.2.2');
  let faits = recues.length;
  while (faits < PROPOSITIONS_PAR_QUIZ) { await reussi('proposer', { id, cle, numero }); faits += 1; }
  await refuse(429, 'proposer', { id, cle, numero });
  assert.equal(recues.length, PROPOSITIONS_PAR_QUIZ);

  // Deux autres quiz se partagent le reste du jour : aucun n'atteint son plafond à lui.
  const demandes = [];
  for (let i = 0; i < 2; i += 1) {
    const autre = await creer();
    const la = await reussi('deposer', { id: autre.id, sur: autre.sur, texte: HISTOIRE });
    demandes.push({ id: autre.id, cle: autre.cle, numero: la.numero });
  }
  while (faits < PROPOSITIONS_PAR_JOUR) { await reussi('proposer', demandes[faits % 2]); faits += 1; }
  assert.match(await refuse(429, 'proposer', demandes[0]), /demain/);
  assert.equal(recues.length, PROPOSITIONS_PAR_JOUR);
});

/* --- Dans le jeu ----------------------------------------------------------- */

const RECOLTE = {
  pack: 'perso-0123456789',
  personnes: [{ id: 'p1', nom: 'Léa' }],
  expire: Date.now() + 1e6,
  anecdotes: [1, 2, 3].map((n) => ({
    id: `a${n}`,
    texte: HISTOIRE,
    auteur: n === 1 ? 'Paul' : '',
    question: n < 3 ? { texte: `Question ${n} ?`, bonne: 'Vraie', fausses: FAUSSES } : null,
  })),
};

test('les questions prêtes se jouent, seules, et jamais dans une autre partie', () => {
  const jeu = versLeJeu(RECOLTE);
  assert.equal(jeu.questions.length, 2);
  oublierLesPacks();
  ajouterQuestions(jeu.questions);
  try {
    const tirage = tirerQuestions({ nombre: 12, sources: [jeu.id], fil: 'x' });
    assert.equal(tirage.length, 2);
    for (const q of tirage) {
      assert.equal(q.reponses.length, 4);
      assert.equal(q.reponses[q.bonne], 'Vraie');
    }
    const ordinaire = tirerQuestions({ nombre: 9999 });
    assert.ok(ordinaire.length > 100 && ordinaire.length <= QUESTIONS.length);
    assert.ok(!ordinaire.some((q) => estPerso(q.id)));
    assert.ok(!themesDisponibles().some((t) => t.id === 'perso'));
    assert.equal(nomDuTheme('perso'), 'Quiz perso');
  } finally {
    oublierLesPacks();
  }
});

test('à plusieurs, on devine de qui parle l’anecdote', async () => {
  const { id, cle, personnes } = await creer('Léa', 'Hugo', 'Ana', 'Zoé', 'Paul');
  const { numero } = await reussi('deposer', { id, sur: personnes[0].id, texte: HISTOIRE, auteur: 'Hugo' });
  const recit = sansLePrenom(HISTOIRE, 'Léa');
  await refuse(400, 'preparer', { id, cle, numero, question: { texte: 'court' } });
  await reussi('preparer', { id, cle, numero, question: { texte: recit } });

  const quiz = await reussi('gerer', { id, cle });
  const [q] = versLeJeu(quiz).questions;
  assert.ok(q.texte.includes(recit) && !q.texte.includes('Léa'));
  assert.equal(q.reponses[q.bonne], 'Léa');
  assert.equal(new Set(q.reponses).size, 4);
  assert.ok(q.reponses.every((r) => personnes.some((p) => p.nom === r)));
  assert.equal(q.note, 'Raconté par Hugo.');

  // Corrigée ou non, elle se joue : l'organisateur n'a rien à relire.
  assert.match(versLeJeu({ ...quiz, anecdotes: [{ ...quiz.anecdotes[0], question: null }] }).questions[0].texte, /« Cette personne a oublié/);
  // À deux, deux réponses. Seul, la question ne vaut plus rien.
  assert.equal(versLeJeu({ ...quiz, personnes: quiz.personnes.slice(0, 2) }).questions[0].reponses.length, 2);
  assert.deepEqual(versLeJeu({ ...quiz, personnes: quiz.personnes.slice(0, 1) }).questions, []);
  // Une question d'avant, avec ses fausses réponses, revient au récit.
  const ancienne = { ...quiz.anecdotes[0], question: { texte: 'Laquelle ?', bonne: 'a', fausses: FAUSSES } };
  assert.match(versLeJeu({ ...quiz, anecdotes: [ancienne] }).questions[0].texte, /« Cette personne a oublié/);
  assert.equal(estPrete({ question: null }, quiz.personnes.slice(0, 1)), false);

  const { id: seul, cle: cleSeul, sur } = await creer();
  const une = await reussi('deposer', { id: seul, sur, texte: HISTOIRE });
  await refuse(400, 'preparer', { id: seul, cle: cleSeul, numero: une.numero, question: { texte: recit } });
});

const JOUEURS = ['Léa', 'Hugo', 'Ana', 'Zoé'].map((name) => ({ id: name, name }));
const manchePerso = (inities) => ({
  id: 'perso-x-1', type: 'qcm', reponses: ['Léa', 'Hugo', 'Ana', 'Zoé'], bonne: 0, inities,
});
const jouer = (manche, reponses, joueurs = JOUEURS) => resoudreManche({
  manche, reponses, joueurs, scores: {}, dureeMs: 15000, finale: false, persona: 'classique',
});

test('qui connaît déjà l’histoire marque la moyenne des autres', () => {
  const bon = { valeur: 0, elapsedMs: 0 };
  const rate = { valeur: 1, elapsedMs: 0 };
  const { detail } = jouer(manchePerso(['lea ', 'Hugo']), {
    Léa: { ...bon, joker: 'double' }, Hugo: rate, Ana: bon, Zoé: rate,
  });
  assert.equal(detail.Ana.points, 1000);
  assert.equal(detail.Zoé.points, 0);
  // Juste ou faux, vite ou non : la moyenne d'Ana et de Zoé. Et le joker revient.
  assert.equal(detail.Léa.points, 500);
  assert.equal(detail.Hugo.points, 500);
  assert.ok(detail.Léa.connue && detail.Léa.jokerRendu && !detail.Léa.correct);

  // Un auteur sans prénom, reconnu par son appareil.
  assert.equal(jouer(manchePerso(), { Léa: { ...bon, connue: true }, Ana: bon, Zoé: rate }).detail.Léa.points, 500);
  // Absent, il ne marque rien. Tous au courant, personne non plus. Seul, on compte normalement.
  assert.equal(jouer(manchePerso(['Léa']), { Ana: bon }).detail.Léa.points, 0);
  assert.equal(jouer(manchePerso(['Léa']), { Léa: bon }).detail.Léa.points, 0);
  assert.equal(jouer(manchePerso(['Léa']), { Léa: bon }, [JOUEURS[0]]).detail.Léa.points, 1000);
  // Hors d'un quiz perso, un appareil qui se déclare au courant n'y gagne rien.
  assert.equal(jouer({ ...manchePerso(), id: 'q1' }, { Léa: { ...bon, connue: true }, Ana: rate }).detail.Léa.points, 1000);
});

test('raconter beaucoup d’histoires n’avantage ni ne pénalise', () => {
  // Quatre joueurs aussi doués, et Léa a écrit la moitié des anecdotes.
  let graine = 7;
  const hasard = () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647; };
  const totaux = { Léa: 0, Hugo: 0, Ana: 0, Zoé: 0 };
  const N = 20000;
  for (let i = 0; i < N; i += 1) {
    const reponses = Object.fromEntries(JOUEURS.map((j) => [j.id, {
      valeur: hasard() < 0.4 ? 0 : 1, elapsedMs: hasard() * 15000,
    }]));
    if (i % 2) reponses.Léa = { valeur: 0, elapsedMs: 0 };     // elle sait, et répond aussitôt
    const { detail } = jouer(manchePerso(i % 2 ? ['Léa'] : []), reponses);
    for (const j of JOUEURS) totaux[j.id] += detail[j.id].points / N;
  }
  const autres = (totaux.Hugo + totaux.Ana + totaux.Zoé) / 3;
  assert.ok(Math.abs(totaux.Léa - autres) / autres < 0.03, JSON.stringify(totaux));
});

test('ceux qui savent : le sujet, l’auteur, l’organisateur, et jamais annoncés avant', () => {
  const quiz = {
    pack: RECOLTE.pack, organisateur: 'Zoé', lu: true, expire: RECOLTE.expire,
    personnes: ['Léa', 'Hugo', 'Ana', 'Zoé'].map((nom) => ({ id: nom, nom })),
    anecdotes: [{ id: 'abc', sur: 'Léa', texte: HISTOIRE, auteur: 'Hugo', question: { texte: 'Un gâteau oublié.' } }],
  };
  const jeu = versLeJeu(quiz);
  assert.deepEqual(versLeJeu({ ...quiz, lu: undefined }).questions[0].inities, ['Léa', 'Hugo']);
  assert.deepEqual(jeu.questions[0].inities, ['Léa', 'Hugo', 'Zoé']);
  oublierLesPacks();
  ajouterQuestions(jeu.questions);
  const questions = tirerQuestions({ nombre: 1, sources: [quiz.pack] });
  oublierLesPacks();
  const regie = creerRegie({ questions });
  let t = 1000;
  regie.lancer(t, JOUEURS);
  const { bonne } = questions[0];
  let repondu = false;
  for (let i = 0; i < 200 && regie.etatPublic(JOUEURS).phase !== 'revelation'; i += 1) {
    t += 500;
    const etat = regie.etatPublic(JOUEURS);
    assert.ok(!JSON.stringify(etat).includes('inities'));
    const envoi = !repondu && etat.phase === 'manche' && t > etat.reponsesAt
      ? JOUEURS.map((j) => ({ playerId: j.id, round: etat.manche, reponse: j.id === 'Ana' ? bonne : (bonne + 1) % 4, elapsedMs: 0 })) : [];
    if (envoi.length) { repondu = true; regie.encaisser(envoi); }
    regie.avancer(t, JOUEURS);
  }
  const { detail } = regie.etatPublic(JOUEURS).resultat;
  assert.deepEqual(JOUEURS.map((j) => Boolean(detail[j.id].connue)), [true, true, false, true]);
  assert.ok(detail.Ana.points > 0 && JOUEURS.every((j) => detail[j.id].points === detail.Ana.points));

  const boite = new Map([['quizroom.anecdotes', JSON.stringify([{ numero: 'abc' }])]]);
  globalThis.localStorage = { getItem: (k) => boite.get(k) ?? null, setItem: (k, v) => boite.set(k, v) };
  try {
    assert.equal(dejaLue(jeu.questions[0].id), true);
    assert.equal(dejaLue(`${quiz.pack}-zzz`), false);
    assert.equal(dejaLue('geo-abc'), false);
    // Chacun se choisit dans la liste, et la régie la publie.
    installerLePerso(jeu);
    assert.deepEqual(prenomsDe(questions), ['Léa', 'Hugo', 'Ana', 'Zoé']);
    assert.deepEqual(prenomsDe([{ id: 'geo-1' }]), []);
    assert.deepEqual(creerRegie({ questions, prenoms: prenomsDe(questions) }).etatPublic([]).prenoms, ['Léa', 'Hugo', 'Ana', 'Zoé']);
    assert.ok(!('prenoms' in creerRegie({ questions }).etatPublic([])));
    assert.deepEqual(versLeJeu({ ...quiz, personnes: quiz.personnes.slice(0, 1), anecdotes: [] }).prenoms, []);
    // L'appareil de l'organisateur garde les questions : cela ne dit pas qu'il a lu.
    boite.set('quizroom.anecdotes', '[]');
    installerLePerso({ ...jeu, lu: false });
    assert.equal(dejaLue(jeu.questions[0].id), false);
    installerLePerso(jeu);
    assert.equal(dejaLue(jeu.questions[0].id), true);
  } finally {
    delete globalThis.localStorage;
  }
});

test('« cette personne » remplace le prénom, sans toucher aux autres mots', () => {
  const cas = [
    ['😀 Lea et LÉA, le chien de Léa !', 'Léa', '😀 cette personne et cette personne, le chien de cette personne !'],
    ['Ana a ri. Ana a dansé.', 'Ana', 'Cette personne a ri. Cette personne a dansé.'],
    ['L’anniversaire d’Ana, une banane, Anaïs', 'Ana', 'L’anniversaire de cette personne, une banane, Anaïs'],
    ["Je crois qu'Ana dort", 'Ana', 'Je crois que cette personne dort'],
    ['Léa M. dort. Léa aussi.', 'Léa M.', 'Cette personne dort. Cette personne aussi.'],
    ['Jean-Paul et Paul (rien) de +', 'Jean-Paul', 'Cette personne et Paul (rien) de +'],
    ['Il a perdu ses clés, puis il a ri', 'Tom', 'Cette personne a perdu ses clés, puis il a ri'],
    ['Ils ont ri', 'Tom', 'Ils ont ri'],
    ['A perdu un a', 'A', 'A perdu un a'],
  ];
  for (const [texte, nom, attendu] of cas) assert.equal(sansLePrenom(texte, nom), attendu);
});

test('à la révélation, l’animateur ne réclame pas des clips qui n’existent pas', () => {
  // Un seul clip absent, et tout le passage se tait ou change de voix.
  const [entree] = versLeJeu(RECOLTE).questions;
  oublierLesPacks();
  ajouterQuestions([entree]);
  const questions = tirerQuestions({ nombre: 1, sources: [RECOLTE.pack] });
  oublierLesPacks();
  const joueurs = [{ id: 'a', name: 'Ana' }];
  const regie = creerRegie({ questions });
  let maintenant = 1000;
  regie.lancer(maintenant, joueurs);
  for (let i = 0; i < 200 && regie.etatPublic(joueurs).phase !== 'revelation'; i += 1) {
    maintenant += 1000;
    regie.avancer(maintenant, joueurs, []);
  }
  const etat = regie.etatPublic(joueurs);
  assert.equal(etat.phase, 'revelation');
  assert.match(etat.question.note, /raconté par Paul/);
  assert.ok(!etat.resultat.clips.some((c) => c.startsWith('note/')));
  // La réponse est proposée ; pas enregistrée ici, elle s'efface, et elle seule.
  assert.equal(etat.resultat.clips.at(-1), `reponse/${questions[0].id}`);
  assert.deepEqual(clipsDicibles(etat.resultat.clips), etat.resultat.clips.slice(0, -1));
  assert.ok(clipsDicibles(etat.resultat.clips).length > 0);
});

test('le jeu oublie un quiz effacé ou arrivé à sa date', () => {
  const boite = new Map();
  globalThis.localStorage = { getItem: (k) => boite.get(k) ?? null, setItem: (k, v) => boite.set(k, v) };
  try {
    installerLePerso(versLeJeu(RECOLTE));
    installerLePerso({ ...versLeJeu(RECOLTE), id: 'perso-vieux', expire: Date.now() - 1 });
    assert.deepEqual(persoInstalles().map((q) => [q.nom, q.nombre]), [['Quiz sur Léa', 2]]);
    assert.equal(questionsPerso().length, 2);
    assert.ok(![...boite.values()].join().includes('perso-vieux'), 'effacé, pas seulement caché');
    oublierLePerso(RECOLTE.pack);
    assert.deepEqual(persoInstalles(), []);
  } finally {
    delete globalThis.localStorage;
  }
});

/** Une reconnaissance vocale de théâtre : le test souffle ce qu'elle entend. */
function micro(plus = {}) {
  const ecoutes = [];
  class Reconnaissance {
    constructor() { ecoutes.push(this); }

    start() { this.partie = true; }

    stop() { this.stoppee = true; }

    abort() { this.coupee = true; }

    entendre(...morceaux) { this.onresult({ results: morceaux.map((transcript) => [{ transcript }]) }); }
  }
  const vu = { texte: '', etats: [], fins: [] };
  const dictee = creerLaDictee({
    Reconnaissance, max: 300,
    lire: () => vu.texte,
    ecrire: (t) => { vu.texte = t; },
    changer: (e) => vu.etats.push(e),
    finir: (...f) => vu.fins.push(f),
    ...plus,
  });
  return { dictee, ecoutes, vu };
}

test('la dictée : phrase après phrase, à la suite de ce qui est écrit', () => {
  assert.equal(creerLaDictee({ Reconnaissance: undefined }), null);
  assert.equal(ajouterLeDit('', ' léa  dort '), 'Léa dort');
  assert.equal(ajouterLeDit('Un soir.', 'elle dort'), 'Un soir. Elle dort');
  assert.equal(ajouterLeDit('Un soir', 'elle dort'), 'Un soir elle dort');

  const { dictee, ecoutes, vu } = micro();
  vu.texte = 'Un soir';
  dictee.commencer();
  dictee.commencer();                      // deux touches ne font pas deux micros
  assert.equal(ecoutes.length, 1);
  assert.equal(ecoutes[0].lang, 'fr-FR');
  ecoutes[0].entendre('elle a');           // provisoire, puis corrigé : jamais en double
  ecoutes[0].entendre('elle a dormi');
  assert.equal(vu.texte, 'Un soir elle a dormi');
  ecoutes[0].onend();
  ecoutes[1].entendre('dans la baignoire');
  assert.equal(vu.texte, 'Un soir elle a dormi dans la baignoire');
  ecoutes[0].entendre('fantôme');          // une écoute finie n'a plus la parole
  assert.equal(vu.texte, 'Un soir elle a dormi dans la baignoire');

  dictee.arreter();
  assert.ok(ecoutes[1].stoppee);
  ecoutes[1].entendre('dans la baignoire du haut');    // les derniers mots arrivent après
  ecoutes[1].onend();
  assert.equal(vu.texte, 'Un soir elle a dormi dans la baignoire du haut');
  assert.deepEqual(vu.etats, [true, false]);
  assert.deepEqual(vu.fins, [['', true]]);
  assert.equal(dictee.enCours, false);
});

test('la dictée : silence, micro refusé, texte trop long, page quittée', async () => {
  const silence = micro();
  silence.dictee.commencer();
  silence.ecoutes[0].onerror({ error: 'no-speech' });
  silence.ecoutes[0].onend();
  assert.match(silence.vu.fins[0][0], /rien entendu/);
  assert.equal(silence.ecoutes.length, 1);

  const refus = micro();
  refus.dictee.commencer();
  refus.ecoutes[0].onerror({ error: 'not-allowed' });
  refus.ecoutes[0].onend();
  assert.match(refus.vu.fins[0][0], /micro est bloqué/);
  assert.deepEqual(refus.vu.etats, [true, false]);

  // Trop long : on arrête d'écouter, sans rien couper.
  const long = micro();
  long.dictee.commencer();
  long.ecoutes[0].entendre('a'.repeat(320));
  assert.ok(long.ecoutes[0].stoppee);
  long.ecoutes[0].onend();
  assert.equal(long.vu.texte.length, 320);
  assert.equal(long.ecoutes.length, 1);

  // Coupée net : ce qui arrive ensuite ne revient pas dans un champ déjà envoyé.
  const quittee = micro();
  quittee.dictee.commencer();
  quittee.ecoutes[0].entendre('bonjour');
  quittee.dictee.couper();
  quittee.vu.texte = '';
  quittee.ecoutes[0].entendre('bonjour à tous');
  quittee.ecoutes[0].onend();
  assert.equal(quittee.vu.texte, '');
  assert.equal(quittee.vu.fins.length, 1);

  // Un navigateur qui n'annonce jamais la fin ne laisse pas le champ figé.
  const sourd = micro();
  sourd.dictee.commencer();
  sourd.dictee.arreter();
  await new Promise((ok) => setTimeout(ok, 1700));
  assert.deepEqual(sourd.vu.etats, [true, false]);
});

test('les pages : hors des moteurs, et aucun texte d’anecdote interprété comme du HTML', () => {
  for (const page of ['anecdote', 'quiz-perso']) {
    const html = nodeFs.readFileSync(`web/site/${page}/index.html`, 'utf8');
    assert.match(html, /name="robots" content="noindex"/);
    assert.match(html, /name="referrer" content="no-referrer"/);
    const js = nodeFs.readFileSync(`web/site/${page}/${page}.js`, 'utf8');
    assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|\bhtml:/);
    // Chaque élément cherché par le script existe dans la page.
    for (const [, id] of js.matchAll(/\$\('#([\w-]+)/g)) assert.ok(html.includes(`id="${id}"`), `${page} : #${id}`);
  }
});
