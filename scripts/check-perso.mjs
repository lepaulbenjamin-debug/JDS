// Vérifie les quiz personnalisés : la récolte des anecdotes, qui voit quoi, et
// le passage dans le jeu.
//
//   npm run check:perso
//
// Aucun réseau : le stockage est en mémoire, et le faux Redis tient en une table.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs';

import {
  handleAnecdotesRequest, ANECDOTES_MAX, ANECDOTE_MAX, PERSONNES_MAX, DUREE_JOURS, REPONSE_MAX,
} from '../lib/anecdotes.js';
import {
  versLeJeu, installerLePerso, oublierLePerso, persoInstalles, questionsPerso, estPerso,
  sansLePrenom, estPrete,
} from '../web/quiz/js/perso.js';
import {
  ajouterQuestions, oublierLesPacks, tirerQuestions, themesDisponibles, nomDuTheme, QUESTIONS,
} from '../web/quiz/js/questions.js';
import { creerRegie } from '../web/quiz/js/engine.js';

const appel = (action, donnees = {}, ip = '') => handleAnecdotesRequest({
  method: 'POST', body: { action, ...donnees }, headers: ip ? { 'x-forwarded-for': ip } : {},
});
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
  assert.deepEqual(Object.keys(vu).sort(), ['expire', 'organisateur', 'ouvert', 'personnes']);

  for (const action of ['gerer', 'preparer', 'ecarter', 'ajouter', 'enlever', 'ouvrir', 'supprimer']) {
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

test('les idées : toutes vues avant de revenir, et sans deviner le genre', async () => {
  const { IDEES, pioche } = await import('../web/site/anecdote/idees.js');
  const tirer = pioche(4);
  const vues = Array.from({ length: IDEES.length / 4 }, tirer).flat();
  assert.equal(new Set(vues.map((i) => i.titre)).size, IDEES.length);
  assert.equal(tirer().length, 4);
  for (const { titre, aide } of IDEES) assert.doesNotMatch(`${titre} ${aide}`, /(^|[ ’])(il|elle|lui)([ ,.?]|$)/i);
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
      method: 'POST', body: { action, ...donnees }, headers: { 'x-forwarded-for': '1.2.3.4' },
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

  // Réécrite, l'histoire d'origine revient à la révélation.
  quiz.anecdotes[0].question = { texte: 'Un gâteau perdu dans un train.' };
  assert.ok(versLeJeu(quiz).questions[0].note.startsWith(HISTOIRE));
  // À deux, deux réponses. Seul, la question ne vaut plus rien.
  assert.equal(versLeJeu({ ...quiz, personnes: quiz.personnes.slice(0, 2) }).questions[0].reponses.length, 2);
  assert.deepEqual(versLeJeu({ ...quiz, personnes: quiz.personnes.slice(0, 1) }).questions, []);
  // Une question d'avant, avec ses fausses réponses, est à revalider.
  assert.equal(estPrete({ texte: 'x', bonne: 'a', fausses: FAUSSES }, quiz.personnes), false);

  const { id: seul, cle: cleSeul, sur } = await creer();
  const une = await reussi('deposer', { id: seul, sur, texte: HISTOIRE });
  await refuse(400, 'preparer', { id: seul, cle: cleSeul, numero: une.numero, question: { texte: recit } });
});

test('le prénom à deviner est caché, sans toucher aux autres mots', () => {
  assert.equal(sansLePrenom('😀 Lea et LÉA, le chien de Léa !', 'Léa'), '😀 ••• et •••, le chien de ••• !');
  assert.equal(sansLePrenom('L’anniversaire d’Ana, une banane, Anaïs', 'Ana'), 'L’anniversaire d’•••, une banane, Anaïs');
  assert.equal(sansLePrenom('Léa M. dort. Léa aussi.', 'Léa M.'), '••• dort. ••• aussi.');
  assert.equal(sansLePrenom('Jean-Paul et Paul (rien) de +', 'Jean-Paul'), '••• et Paul (rien) de +');
  assert.equal(sansLePrenom('A perdu un a', 'A'), 'A perdu un a');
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
  assert.ok(!etat.resultat.clips.some((c) => /^(reponse|note)\//.test(c)));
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
