// Vérifie le tableau de bord : qui entre, ce qui est compté, et ce qui ne doit
// jamais en sortir.
//
//   npm run check:admin
//
// Aucun réseau : la base et Stripe sont des doublures.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { fauxUpstash } from './faux-upstash.mjs';

process.env.UPSTASH_REDIS_REST_URL = 'https://base.example';
process.env.UPSTASH_REDIS_REST_TOKEN = 'x';
process.env.QUIZROOM_ADMINS = 'Patron@example.com';

const base = fauxUpstash();
let stripe = () => Response.json({ data: [], has_more: false });
let panneDeBase = false;
globalThis.fetch = async (url, options = {}) => {
  if (String(url).startsWith('https://base.example')) {
    return panneDeBase && String(url).endsWith('/pipeline') ? new Response('', { status: 500 }) : base.repondre(url, options);
  }
  if (String(url).startsWith('https://api.stripe.com/v1/checkout/sessions?')) return stripe(new URL(url));
  throw new Error(`appel imprévu : ${url}`);
};

const { handleAdminRequest } = await import('../lib/admin.js');
const { demanderUnCode, ouvrirParCode, enregistrerUnePartie, compteDuJeton } = await import('../lib/comptes.js');
const { handleRoomRequest } = await import('../lib/rooms.js');
const { handleAnecdotesRequest } = await import('../lib/anecdotes.js');
const { jourDe, lireLesMesures, noter, noterUnAchat } = await import('../lib/mesures.js');
const { PRODUIT, PRODUIT_PACK } = await import('../lib/stripe.js');

async function entrer(email) {
  let recu;
  await demanderUnCode(email, async (_, code) => { recu = code; return {}; });
  return (await ouvrirParCode(email, recu)).jeton;
}
const ouvrir = (jeton) => handleAdminRequest({ method: 'POST', headers: jeton ? { authorization: `Bearer ${jeton}` } : {} });
const aujourdhui = async () => (await lireLesMesures())[jourDe(Date.now())] ?? {};

const patron = await entrer('patron@example.com');
const joueur = await entrer('joueur@example.com');

test('seul le propriétaire entre', async (t) => {
  assert.equal((await ouvrir('')).status, 401);
  assert.equal((await ouvrir('nimporte')).status, 401);
  assert.equal((await ouvrir(joueur)).status, 403);
  assert.equal((await ouvrir(patron)).status, 200);
  assert.equal((await handleAdminRequest({ method: 'GET', headers: {} })).status, 405);

  // Une adresse transmise par Apple ou Google, sans code reçu, ne suffit pas.
  const compte = await compteDuJeton(joueur);
  const cle = `quizroom:compte:${compte.id}`;
  const vrai = base.cles.get(cle);
  base.cles.set(cle, JSON.stringify({ ...compte, email: 'patron@example.com', sujets: { apple: 'x' } }));
  assert.equal((await ouvrir(joueur)).status, 403);
  base.cles.set(cle, vrai);

  // Sans liste, la porte est fermée à tous : jamais ouverte par oubli.
  const liste = process.env.QUIZROOM_ADMINS;
  t.after(() => { process.env.QUIZROOM_ADMINS = liste; });
  for (const vide of ['', ' , ']) {
    process.env.QUIZROOM_ADMINS = vide;
    const { status, body } = await ouvrir(patron);
    assert.equal(status, 403);
    assert.match(body.error, /QUIZROOM_ADMINS/);
  }
});

test('une partie se compte au lancement, une seule fois, et se termine au podium', async () => {
  const avant = await aujourdhui();
  const headers = { origin: 'capacitor://localhost' };
  const { body: { code, hostToken } } = await handleRoomRequest({ method: 'POST', query: {}, body: {} });
  for (const name of ['Zoé', 'Max', 'Léa']) {
    await handleRoomRequest({ method: 'POST', query: { code, action: 'join' }, body: { name } });
  }
  const publier = (state) => handleRoomRequest({ method: 'POST', query: { code }, body: { hostToken, state }, headers });
  await publier({ phase: 'lobby' });
  for (const phase of ['intro', 'manche', 'revelation', 'manche', 'podium', 'podium']) await publier({ phase });
  await publier(undefined);
  // La revanche, dans le même salon.
  for (const phase of ['lobby', 'manche']) await publier({ phase, prenoms: ['Zoé'] });
  const apres = await aujourdhui();
  const plus = (nom) => (apres[nom] ?? 0) - (avant[nom] ?? 0);
  assert.deepEqual(
    ['salon', 'partie', 'partie-iphone', 'partie-site', 'joueurs', 'finie', 'partie-perso'].map(plus),
    [1, 2, 2, 0, 6, 1, 1],
  );
});

test('une réponse arrivée pendant la relève n’est pas effacée avec les autres', async (t) => {
  const { body: { code, hostToken } } = await handleRoomRequest({ method: 'POST', query: {}, body: {} });
  const repondre = (playerId) => handleRoomRequest({ method: 'POST', query: { code, action: 'answer' }, body: { playerId, round: 1, reponse: 0 } });
  for (const accuse of [false, true]) {
    await repondre('a');
    // Une seconde réponse se glisse juste après la lecture de la file.
    const vrai = globalThis.fetch;
    t.after(() => { globalThis.fetch = vrai; });
    globalThis.fetch = async (url, options) => {
      const reponse = await vrai(url, options);
      if (String(options?.body).startsWith('["LRANGE"')) { globalThis.fetch = vrai; await repondre('b'); }
      return reponse;
    };
    const vus = [];
    let recus = accuse ? [] : undefined;
    for (let i = 0; i < 3; i += 1) {
      const { body } = await handleRoomRequest({ method: 'POST', query: { code }, body: { hostToken, recus } });
      vus.push(...body.answers.map((r) => r.playerId));
      if (accuse) recus = body.answers.map((r) => r.cle);
    }
    assert.deepEqual(vus, ['a', 'b'], accuse ? 'régie d’aujourd’hui' : 'appli iPhone 1.0');
  }
});

test('un compteur en panne n’arrête pas le jeu, et la préversion ne compte rien', async (t) => {
  t.mock.method(console, 'error', () => {});
  panneDeBase = true;
  const { status } = await handleRoomRequest({ method: 'POST', query: {}, body: {} });
  panneDeBase = false;
  assert.equal(status, 201);

  const avant = await aujourdhui();
  process.env.VERCEL_ENV = 'preview';
  await noter({ partie: 1 });
  await noterUnAchat('recu-preversion', 'vente-iphone:x');
  delete process.env.VERCEL_ENV;
  assert.deepEqual(await aujourdhui(), avant);
});

test('un achat dans l’appli ne se compte qu’une fois, même restauré', async () => {
  for (let i = 0; i < 3; i += 1) await noterUnAchat('apple:123', 'vente-iphone:fr.quizentreamis.pack.noel');
  await noterUnAchat('apple:124', 'vente-iphone:fr.quizentreamis.pack.noel');
  assert.equal((await aujourdhui())['vente-iphone:fr.quizentreamis.pack.noel'], 2);
  assert.equal((await ouvrir(patron)).body.noms['fr.quizentreamis.pack.noel'], (await ouvrir(patron)).body.noms.noel);
});

test('le jour est celui de Paris', () => {
  assert.equal(jourDe(Date.UTC(2026, 11, 31, 23, 30)), '2027-01-01');
  assert.equal(jourDe(Date.UTC(2026, 6, 14, 21, 59)), '2026-07-14');
});

test('les ventes : payées, remboursées, abandonnées, et rien des autres sites', async (t) => {
  t.mock.method(console, 'error', () => {});
  Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' });
  t.after(() => { delete process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE_WEBHOOK_SECRET; stripe = () => Response.json({ data: [], has_more: false }); });
  const quand = Math.floor(Date.now() / 1000);
  const caisse = (id, metadata, { rendu = 0, paye = true, status = 'complete', prix = 399 } = {}) => ({
    id, created: quand, metadata, status, payment_status: paye ? 'paid' : 'unpaid', amount_total: prix,
    customer_details: { email: 'acheteur@example.com', name: 'Camille Durand' },
    payment_intent: paye ? {
      latest_charge: {
        created: quand, amount: prix, amount_refunded: rendu, refunded: rendu === prix,
        balance_transaction: { amount: prix, fee: 31 },
      },
    } : null,
  });
  const pack = { produit: PRODUIT_PACK, compte: 'secret-du-compte', article: 'noel' };
  const pages = [
    [caisse('a', pack), caisse('b', pack, { rendu: 399 }), caisse('c', pack, { paye: false, status: 'expired' })],
    [caisse('d', { produit: PRODUIT, quiz: 'secret-du-quiz' }, { prix: 999 }), caisse('e', { produit: 'autre-site' }),
      // Un code à 100 % : rien d'encaissé, mais pas un abandon.
      { ...caisse('f', { produit: PRODUIT, quiz: 'secret-du-quiz' }, { paye: false, prix: 0 }), payment_status: 'no_payment_required' }],
  ];
  const demandes = [];
  stripe = (url) => {
    demandes.push(url.searchParams);
    const suite = url.searchParams.get('starting_after') === 'c';
    return Response.json({ data: pages[Number(suite)], has_more: !suite });
  };
  const { boutique } = (await ouvrir(patron)).body;
  assert.equal(demandes.length, 2);
  assert.equal(boutique.incomplet, false);
  assert.deepEqual(boutique.liste.map((v) => [v.etat, v.centimes, v.net]), [
    ['payee', 399, 368], ['remboursee', 399, -31], ['abandonnee', 0, 0], ['payee', 999, 968], ['payee', 0, 0],
  ]);
  assert.equal(boutique.liste.at(-1).nom, 'Quiz personnalisé');

  // Une clé trop limitée le dit, et le reste s'affiche quand même.
  stripe = () => Response.json({ error: { type: 'invalid_request_error' } }, { status: 403 });
  const { status, body } = await ouvrir(patron);
  assert.equal(status, 200);
  assert.match(body.boutique.erreur, /pas le droit de lire/);
  assert.equal(body.base.comptes.total, 2);
});

test('rien ne sort qui désigne quelqu’un, ni un quiz personnalisé', async () => {
  const perso = (action, donnees) => handleAnecdotesRequest({
    method: 'POST', body: { action, ...donnees }, headers: { authorization: `Bearer ${joueur}` },
  });
  const { body: quiz } = await perso('creer', { personnes: ['Barnabé'], organisateur: 'Clotilde' });
  const { body: lu } = await perso('voir', { id: quiz.id });
  const depot = await perso('deposer', { id: quiz.id, sur: lu.personnes[0].id, texte: 'A mangé une bougie au réveillon.', auteur: 'Hippolyte' });
  assert.equal(depot.status, 200);
  await enregistrerUnePartie((await compteDuJeton(joueur)).id, {
    code: 'ABCD', points: 10, place: 1, joueurs: 4, manches: 3, bonnes: 2,
    themes: { culture: { manches: 2, bonnes: 1 }, 'perso-0a1b2c': { manches: 1, bonnes: 1 }, '<b>Barnabé</b>': { manches: 1 } },
  });

  const { body } = await ouvrir(patron);
  assert.deepEqual(body.base.persos, { total: 1, payes: 0 });
  assert.deepEqual(body.base.themes, { culture: { manches: 2, bonnes: 1 } });
  assert.equal(body.base.comptes.parJour[body.aujourdhui], 2);
  assert.equal(body.base.comptes.ontJoue, 1);
  assert.equal(body.jours[body.aujourdhui].perso, 1);
  assert.equal(body.jours[body.aujourdhui].anecdote, 1);

  const tout = JSON.stringify(body);
  for (const secret of ['Barnabé', 'Clotilde', 'bougie', 'Hippolyte', quiz.id, 'example.com', 'Zoé', 'ABCD', 'secret-du']) {
    assert.ok(!tout.includes(secret), `« ${secret} » ne doit pas sortir`);
  }
  // Ni dans les compteurs eux-mêmes, qui restent dans la base.
  for (const [cle, valeur] of base.cles) {
    if (cle.startsWith('quizroom:mesures:2')) assert.match([...valeur.keys()].join(' '), /^[\d: a-z._-]+$/);
  }
});

test('la page reste hors des moteurs de recherche, et hors des applications', () => {
  const lire = (chemin) => readFileSync(chemin, 'utf8');
  assert.match(lire('web/site/admin/index.html'), /name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(lire('scripts/site-seo.mjs'), /\/admin/);
  assert.doesNotMatch(lire('web/site/admin/admin.js'), /innerHTML/);
  // La fonction doit emporter le catalogue, sinon elle ne connaît aucun pack.
  assert.equal(JSON.parse(lire('vercel.json')).functions['api/admin.mjs'].includeFiles, 'packs/*.json');
});
