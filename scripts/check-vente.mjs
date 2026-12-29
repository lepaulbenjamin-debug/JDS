// Vérifie la vente des quiz personnalisés : ce qui est verrouillé, ce qu'un
// paiement ouvre, et ce qu'une fausse notification n'ouvre pas.
//
//   npm run check:perso
//
// Aucun réseau : Stripe, ElevenLabs et Resend sont des doublures, mais les
// notifications sont signées pour de bon, et passent par la vraie fonction Vercel.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs';
import { createHmac } from 'node:crypto';

import { handleAnecdotesRequest, GRATUITES, CLIPS_PAR_QUIZ, DUREE_JOURS } from '../lib/anecdotes.js';
import { demanderUnCode, ouvrirParCode } from '../lib/comptes.js';
import { handlePackRequest, lesArticles, packsDeLaLicence, verserLesPacks, accorder } from '../lib/packs.js';
import { modeDeVente, PRIX_CENTIMES, PRODUIT, PRODUIT_PACK } from '../lib/stripe.js';
import { handleBoutiqueRequest } from '../lib/vente-packs.js';
import { prixAffiche } from '../lib/paiement.js';
import { VENDEUR } from '../lib/vendeur.js';
import { POST } from '../api/stripe.mjs';
import { versLeJeu } from '../web/quiz/js/perso.js';

const SECRET = 'whsec_essai';
const JOUR = 24 * 3600 * 1000;
const TROY = nodeFs.readFileSync('web/quiz/audio/troy/emcee/clasheur/podium/0.mp3');

// Créer un quiz demande un compte. Le reste, ici, se fait la clé en main.
let codeDePaul;
await demanderUnCode('paul@example.com', (_, c) => { codeDePaul = c; return {}; });
const paul = { authorization: `Bearer ${(await ouvrirParCode('paul@example.com', codeDePaul)).jeton}` };

const appel = (action, donnees = {}, headers = {}) => handleAnecdotesRequest({
  method: 'POST',
  body: { action, ...donnees },
  headers: { host: 'www.quizentreamis.fr', ...(action === 'creer' ? paul : {}), ...headers },
});
const reussi = async (...args) => {
  const { status, body } = await appel(...args);
  assert.equal(status, 200, body.error);
  return body;
};

/** Ouvre la vente le temps d'un test, et note ce qui part vers l'extérieur. */
function ouvrirLaVente(t, { cle = 'sk_test_x' } = {}) {
  const partis = [];
  const env = {
    STRIPE_SECRET_KEY: cle, STRIPE_WEBHOOK_SECRET: SECRET, ELEVENLABS_API_KEY: 'x',
    QUIZROOM_MAIL_CLE: 'x', QUIZROOM_MAIL_DE: 'jeu@example.com',
  };
  Object.assign(process.env, env);
  const vraiFetch = globalThis.fetch;
  const reponses = { courriel: () => new Response('{}'), voix: () => new Response(TROY) };
  globalThis.fetch = async (url, options) => {
    partis.push({ url: String(url), ...options });
    if (url.includes('checkout/sessions')) return Response.json({ url: `https://checkout.stripe.com/c/${partis.length}` });
    if (url.includes('/refunds')) return Response.json({ id: 're_1' });
    if (url.includes('elevenlabs')) return reponses.voix();
    if (url.includes('resend')) return reponses.courriel();
    throw new Error(`appel imprévu : ${url}`);
  };
  t.after(() => {
    globalThis.fetch = vraiFetch;
    for (const nom of Object.keys(env)) delete process.env[nom];
    delete process.env.QUIZROOM_VOIX_COMPTES;
  });
  const vers = (morceau) => partis.filter((p) => p.url.includes(morceau));
  return { partis, vers, reponses };
}

async function notifier(evenement, { secret = SECRET, quand = Math.floor(Date.now() / 1000), brut } = {}) {
  const corps = brut ?? JSON.stringify(evenement, null, 2);    // Stripe envoie un JSON aéré
  const v1 = createHmac('sha256', secret).update(`${quand}.${corps}`).digest('hex');
  const res = await POST(new Request('https://www.quizentreamis.fr/api/stripe', {
    method: 'POST', body: corps, headers: { 'stripe-signature': `t=${quand},v0=00,v1=${v1}` },
  }));
  return res.status;
}

const paye = (quiz, paiement = 'pi_1', plus = {}) => ({
  id: 'evt_1', type: 'checkout.session.completed', created: Math.floor(Date.now() / 1000),
  data: {
    object: {
      payment_status: 'paid', payment_intent: paiement, livemode: false,
      customer_details: { email: 'client@example.com' }, metadata: { produit: PRODUIT, quiz }, ...plus,
    },
  },
});
const rembourse = (quiz, paiement = 'pi_1', plus = {}) => ({
  id: 'evt_2', type: 'charge.refunded', created: Math.floor(Date.now() / 1000),
  data: { object: { refunded: true, payment_intent: paiement, metadata: { produit: PRODUIT, quiz }, ...plus } },
});

/** Un quiz à deux personnes et `nombre` anecdotes. */
async function creer(nombre) {
  const neuf = await reussi('creer', { personnes: ['Léa', 'Ana'], organisateur: 'Paul' });
  const { personnes } = await reussi('voir', { id: neuf.id });
  for (let n = 0; n < nombre; n += 1) {
    await reussi('deposer', { id: neuf.id, sur: personnes[n % 2].id, texte: `Histoire secrète numéro ${n}.` });
  }
  return { id: neuf.id, cle: neuf.cle, personnes };
}
const cles = ({ id, cle }) => ({ id, cle });

test('sans Stripe, rien ne change : tout est ouvert, et le reste quand la vente ouvre', async (t) => {
  const ancien = await creer(8);
  assert.equal((await reussi('tarif')).offre, null);
  assert.equal((await reussi('gerer', cles(ancien))).anecdotes.length, 8);
  ouvrirLaVente(t);
  const vu = await reussi('gerer', cles(ancien));
  assert.equal(vu.anecdotes.length, 8);
  assert.equal(vu.complet, true);
  assert.equal(vu.offre, null);
  assert.equal((await appel('acheter', { ...cles(ancien), accord: true })).status, 409);
});

test('la vente ne s’ouvre pas à moitié', (t) => {
  ouvrirLaVente(t);
  assert.equal(modeDeVente(), 'test');
  delete process.env.STRIPE_WEBHOOK_SECRET;
  assert.equal(modeDeVente(), null);
  process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  // En vrai, seulement quand on sait qui vend.
  process.env.STRIPE_SECRET_KEY = 'sk_live_x';
  assert.equal(modeDeVente({ ...VENDEUR, siret: null }), null);
  assert.equal(modeDeVente(Object.fromEntries(Object.keys(VENDEUR).map((c) => [c, 'x']))), 'reel');
  process.env.STRIPE_SECRET_KEY = 'autre chose';
  assert.equal(modeDeVente(), null);
});

test('non payé : cinq anecdotes, le compte des autres, et pas de voix', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const quiz = await creer(9);
  const { status, body } = await appel('gerer', cles(quiz));
  assert.equal(status, 200);
  assert.equal(body.anecdotes.length, GRATUITES);
  assert.equal(body.total, 9);
  assert.equal(body.complet, false);
  assert.equal(body.voix, false);
  assert.equal(body.offre.centimes, PRIX_CENTIMES);
  // Rien ne trahit les quatre autres, nulle part dans la réponse.
  for (let n = GRATUITES; n < 9; n += 1) assert.ok(!JSON.stringify(body).includes(`numéro ${n}.`));
  // Sans le quiz complet, pas de piques non plus.
  const jeu = versLeJeu(body);
  assert.equal(jeu.questions.length, GRATUITES);
  assert.deepEqual(jeu.joueurs, []);
  assert.deepEqual(jeu.prenoms, ['Léa', 'Ana']);

  assert.notEqual((await appel('parler', { ...cles(quiz), numero: body.anecdotes[0].id, quoi: 'question' })).status, 200);
  assert.equal(vers('elevenlabs').length, 0);
});

test('non payé : l’IA ne raconte pas les anecdotes verrouillées', async (t) => {
  const { partis } = ouvrirLaVente(t);
  process.env.ANTHROPIC_API_KEY = 'x';
  t.after(() => { delete process.env.ANTHROPIC_API_KEY; });
  const neuf = await reussi('creer', { personnes: ['Léa'], organisateur: 'Paul' });
  const [{ id: sur }] = (await reussi('voir', { id: neuf.id })).personnes;
  const numeros = [];
  for (let n = 0; n < 7; n += 1) {
    numeros.push((await reussi('deposer', { id: neuf.id, sur, texte: `Histoire secrète numéro ${n}.` })).numero);
  }
  const vues = (await reussi('gerer', cles(neuf))).anecdotes.map((a) => a.id);
  const cachee = numeros.find((n) => !vues.includes(n));
  const { status, body } = await appel('proposer', { ...cles(neuf), numero: cachee });
  assert.equal(status, 403);
  assert.match(body.error, /quiz complet/);
  assert.equal(partis.length, 0);
});

test('jeter des anecdotes n’en découvre pas d’autres', async (t) => {
  ouvrirLaVente(t);
  const quiz = await creer(9);
  const avant = await reussi('gerer', cles(quiz));
  for (const a of avant.anecdotes.slice(0, 3)) await reussi('ecarter', { ...cles(quiz), numero: a.id });
  const apres = await reussi('gerer', cles(quiz));
  assert.deepEqual(apres.anecdotes.map((a) => a.id), avant.anecdotes.slice(3).map((a) => a.id));
  assert.equal(apres.total, 6);

  // Les places encore libres se remplissent, elles, au fil des dépôts.
  const petit = await creer(2);
  assert.equal((await reussi('gerer', cles(petit))).anecdotes.length, 2);
  for (let n = 0; n < 6; n += 1) await reussi('deposer', { id: petit.id, sur: petit.personnes[0].id, texte: `Plus tard, histoire ${n}.` });
  assert.equal((await reussi('gerer', cles(petit))).anecdotes.length, GRATUITES);
});

test('la caisse : le prix d’ici, le bon quiz, et rien de privé chez Stripe', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const quiz = await creer(9);
  assert.equal((await appel('acheter', { id: quiz.id, cle: 'fausse', accord: true })).status, 403);
  assert.equal((await appel('acheter', cles(quiz))).status, 400);
  assert.equal(vers('stripe').length, 0);

  const { url } = await reussi('acheter', { ...cles(quiz), accord: true, prix: 1, unit_amount: 1 });
  assert.match(url, /^https:\/\/checkout\.stripe\.com\//);
  const [caisse] = vers('checkout/sessions');
  const envoye = new URLSearchParams(caisse.body);
  assert.equal(envoye.get('line_items[0][price_data][unit_amount]'), '999');
  assert.equal(envoye.get('metadata[quiz]'), quiz.id);
  assert.equal(envoye.get('payment_intent_data[metadata][quiz]'), quiz.id);
  assert.equal(envoye.get('success_url'), `https://www.quizentreamis.fr/quiz-perso/?retour=paye#${quiz.id}`);
  assert.ok(!caisse.body.includes(quiz.cle) && !/L%C3%A9a|Ana|Histoire/.test(caisse.body));

  // Un second onglet retrouve la même page, qui ne se paie qu'une fois.
  assert.equal((await reussi('acheter', { ...cles(quiz), accord: true })).url, url);
  assert.equal(vers('checkout/sessions').length, 1);

  // Et payer n'est pas revenir : la page de retour n'ouvre rien.
  assert.equal((await reussi('gerer', cles(quiz))).complet, false);
});

test('un code de réduction : saisi chez Stripe, et le vrai montant dans la confirmation', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const quiz = await creer(9);
  await reussi('acheter', { ...cles(quiz), accord: true });
  const envoye = new URLSearchParams(vers('checkout/sessions')[0].body);
  assert.equal(envoye.get('allow_promotion_codes'), 'true');
  assert.equal(await notifier(paye(quiz.id, 'pi_code', { amount_total: 499, currency: 'eur' })), 200);
  assert.equal((await reussi('gerer', cles(quiz))).complet, true);
  const lettre = JSON.parse(vers('resend')[0].body).text;
  assert.match(lettre, /4,99 €/);
  assert.doesNotMatch(lettre, /9,99/);
});

test('la réduction affichée : un compte juste, et elle s’efface à l’heure dite', async () => {
  const { promoEnCours } = await import('../web/site/promo.js');
  const promo = promoEnCours(0);
  if (!promo) return;                      // rien d'annoncé en ce moment
  const centimes = (texte) => Math.round(Number.parseFloat(texte.replace(',', '.')) * 100);
  assert.equal(centimes(promo.prix), PRIX_CENTIMES - centimes(promo.remise));
  assert.ok(promoEnCours(promo.fin - 1));
  assert.equal(promoEnCours(promo.fin), null);
});

test('renommer un quiz payé ne change ni l’achat ni sa date', async (t) => {
  ouvrirLaVente(t);
  const quiz = await creer(9);
  await notifier(paye(quiz.id, 'pi_nom'));
  const avant = await reussi('gerer', cles(quiz));
  assert.equal(avant.paye, true);
  await reussi('nommer', { ...cles(quiz), nom: 'Réveillon' });
  assert.deepEqual(await reussi('gerer', cles(quiz)), { ...avant, nom: 'Réveillon' });
  await reussi('nommer', { ...cles(quiz), nom: '' });
  assert.deepEqual(await reussi('gerer', cles(quiz)), avant);
});

test('un code à 100 % ouvre le quiz sans paiement, et ne rembourse rien', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const quiz = await creer(9);
  const offert = (id) => paye(quiz.id, null, { id, payment_status: 'no_payment_required', amount_total: 0, currency: 'eur' });
  assert.equal(await notifier(offert('cs_1')), 200);
  assert.equal((await reussi('gerer', cles(quiz))).complet, true);
  assert.match(JSON.parse(vers('resend')[0].body).text, /0,00 €[^]*cs_1/);
  // Répétée, ou en double depuis un autre onglet : ni second message, ni remboursement.
  assert.equal(await notifier(offert('cs_1')), 200);
  assert.equal(await notifier(offert('cs_2')), 200);
  assert.equal(vers('resend').length, 1);
  assert.equal(vers('refunds').length, 0);
});

test('payé : ce quiz s’ouvre, lui seul, avec la voix, pour six mois', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const quiz = await creer(9);
  const voisin = await creer(9);
  await reussi('acheter', { ...cles(quiz), accord: true });
  assert.equal(await notifier(paye(quiz.id)), 200);

  const vu = await reussi('gerer', cles(quiz));
  assert.equal(vu.anecdotes.length, 9);
  assert.equal(vu.paye, true);
  assert.equal(vu.offre, null);
  assert.equal(versLeJeu(vu).joueurs.length, 2);
  const jours = (vu.expire - Date.now()) / JOUR;
  assert.ok(jours > 180 && jours < 186, `${jours} jours`);
  assert.equal((await reussi('voir', { id: quiz.id })).expire, vu.expire);

  // La voix, sans compte : la clé de l'organisateur suffit.
  const { audio } = await reussi('parler', { ...cles(quiz), numero: vu.anecdotes[8].id, quoi: 'question' });
  assert.ok(audio.length > 1000);
  await reussi('parler', { ...cles(quiz), numero: vu.personnes[0].id, quoi: 'retard', rang: 0 });

  const autre = await reussi('gerer', cles(voisin));
  assert.equal(autre.complet, false);
  assert.equal(autre.anecdotes.length, GRATUITES);
  assert.equal((await appel('acheter', { ...cles(quiz), accord: true })).status, 409);

  // La confirmation que la loi demande, sans rien du quiz.
  const [courriel] = vers('resend');
  assert.match(courriel.body, /client@example\.com/);
  assert.match(courriel.body, /L221-28/);
  assert.ok(!/Léa|Ana|Histoire/.test(courriel.body) && !courriel.body.includes(quiz.cle));
});

test('une notification falsifiée, abîmée ou rejouée plus tard n’ouvre rien', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const quiz = await creer(9);
  const evenement = paye(quiz.id);
  assert.equal(await notifier(evenement, { secret: 'whsec_autre' }), 400);
  assert.equal(await notifier(evenement, { quand: Math.floor(Date.now() / 1000) - 3600 }), 400);
  const envoyer = (signature) => POST(new Request('https://x.fr/api/stripe', {
    method: 'POST', body: JSON.stringify(evenement), headers: signature ? { 'stripe-signature': signature } : {},
  })).then((r) => r.status);
  for (const s of [null, '', 't=1', 'v1=00', `t=${Math.floor(Date.now() / 1000)},v1=`, `t=${Math.floor(Date.now() / 1000)},v1=zz`]) {
    assert.equal(await envoyer(s), 400, s);
  }
  // Le même contenu, réécrit : ce ne sont plus les octets signés.
  const quand = Math.floor(Date.now() / 1000);
  const signe = createHmac('sha256', SECRET).update(`${quand}.${JSON.stringify(evenement, null, 2)}`).digest('hex');
  assert.equal(await envoyer(`t=${quand},v1=${signe}`), 400);
  assert.equal((await reussi('gerer', cles(quiz))).complet, false);
  assert.equal(vers('resend').length + vers('refunds').length, 0);
});

test('la même notification reçue plusieurs fois ne compte qu’une fois', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const quiz = await creer(9);
  const evenement = paye(quiz.id);
  assert.equal(await notifier(evenement), 200);
  const { expire } = await reussi('gerer', cles(quiz));
  assert.deepEqual(await Promise.all([1, 2, 3].map(() => notifier(evenement))), [200, 200, 200]);
  assert.equal((await reussi('gerer', cles(quiz))).expire, expire);
  assert.equal(vers('resend').length, 1);
  assert.equal(vers('refunds').length, 0);

  // Quiz supprimé ensuite : la répétition ne rembourse pas un achat honoré.
  await reussi('supprimer', cles(quiz));
  assert.equal(await notifier(evenement), 200);
  assert.equal(vers('refunds').length, 0);
});

test('un paiement qui n’ouvre rien est rendu : en double, ou quiz disparu', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const quiz = await creer(9);
  await notifier(paye(quiz.id, 'pi_a'));
  await notifier(paye(quiz.id, 'pi_b'));
  assert.deepEqual(vers('refunds').map((r) => r.body), ['payment_intent=pi_b']);
  // Et l'annonce de CE remboursement ne referme pas le quiz payé par l'autre.
  await notifier(rembourse(quiz.id, 'pi_b'));
  assert.equal((await reussi('gerer', cles(quiz))).paye, true);

  const parti = await creer(1);
  await reussi('supprimer', cles(parti));
  await notifier(paye(parti.id, 'pi_c'));
  assert.equal(vers('refunds').at(-1).body, 'payment_intent=pi_c');
});

test('les autres ventes du même compte Stripe ne sont ni ouvertes ni remboursées', async (t) => {
  const { partis } = ouvrirLaVente(t);
  assert.equal(await notifier(paye('x', 'pi_autre', { metadata: {} })), 200);
  assert.equal(await notifier(paye('x', 'pi_autre', { metadata: { produit: 'autre', quiz: 'x' } })), 200);
  assert.equal(await notifier(rembourse('x', 'pi_autre', { metadata: {} })), 200);
  assert.equal(partis.length, 0);
});

test('un paiement qui n’est pas encore passé attend', async (t) => {
  ouvrirLaVente(t);
  const quiz = await creer(9);
  await notifier(paye(quiz.id, 'pi_1', { payment_status: 'unpaid' }));
  assert.equal((await reussi('gerer', cles(quiz))).complet, false);
  await notifier({ ...paye(quiz.id), type: 'checkout.session.async_payment_succeeded' });
  assert.equal((await reussi('gerer', cles(quiz))).complet, true);
});

test('remboursé : le quiz se referme, et peut se racheter', async (t) => {
  ouvrirLaVente(t);
  const quiz = await creer(9);
  await notifier(paye(quiz.id, 'pi_1'));
  await notifier(rembourse(quiz.id, 'pi_1', { refunded: false }));      // un geste partiel
  assert.equal((await reussi('gerer', cles(quiz))).paye, true);

  await notifier(rembourse(quiz.id, 'pi_1'));
  let vu = await reussi('gerer', cles(quiz));
  assert.equal(vu.paye, false);
  assert.equal(vu.anecdotes.length, GRATUITES);
  assert.equal(vu.voix, false);
  assert.ok(vu.offre);
  assert.ok(Math.abs((vu.expire - Date.now()) / JOUR - DUREE_JOURS) < 1);
  // L'annonce du paiement, répétée après coup, ne le rouvre pas.
  await notifier(paye(quiz.id, 'pi_1'));
  assert.equal((await reussi('gerer', cles(quiz))).paye, false);

  await notifier(paye(quiz.id, 'pi_2'));
  vu = await reussi('gerer', cles(quiz));
  assert.equal(vu.paye, true);
  assert.equal(vu.anecdotes.length, 9);

  // Les deux annonces dans le désordre.
  const vite = await creer(9);
  await notifier(rembourse(vite.id, 'pi_9'));
  await notifier(paye(vite.id, 'pi_9'));
  assert.equal((await reussi('gerer', cles(vite))).paye, false);
});

test('un achat tient ses six mois, même réécrit par les gestes de l’organisateur', async (t) => {
  ouvrirLaVente(t);
  const quiz = await creer(9);
  await notifier(paye(quiz.id));
  await reussi('ouvrir', { ...cles(quiz), ouvert: false });
  await reussi('lire', cles(quiz));
  await reussi('ouvrir', { ...cles(quiz), ouvert: true });
  await reussi('deposer', { id: quiz.id, sur: quiz.personnes[0].id, texte: 'Une histoire arrivée après.' });
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 100 * JOUR });
  const vu = await reussi('gerer', cles(quiz));
  assert.equal(vu.paye, true);
  assert.equal(vu.anecdotes.length, 10);
  t.mock.timers.tick(100 * JOUR);
  assert.equal((await appel('gerer', cles(quiz))).status, 404);
});

test('la voix d’un quiz payé a un plafond, et une panne de crédits le dit bien', async (t) => {
  const { vers, reponses } = ouvrirLaVente(t);
  const quiz = await creer(6);
  await notifier(paye(quiz.id));
  const { anecdotes } = await reussi('gerer', cles(quiz));
  const demande = { ...cles(quiz), numero: anecdotes[0].id, quoi: 'reponse' };

  reponses.voix = () => new Response('{"detail":{"code":"quota_exceeded"}}', { status: 401 });
  const panne = await appel('parler', demande);
  assert.equal(panne.status, 503);
  assert.match(panne.body.error, /achat reste valable/);
  reponses.voix = () => new Response(TROY);

  let dernier;
  for (let n = 1; n <= CLIPS_PAR_QUIZ; n += 1) dernier = await appel('parler', demande);
  assert.equal(dernier.status, 429);
  assert.ok(vers('elevenlabs').length <= CLIPS_PAR_QUIZ);
  // Pour ce quiz-là : le suivant n'y est pour rien, sauf le plafond commun des essais.
  assert.equal((await reussi('gerer', cles(quiz))).anecdotes.length, 6);
});

test('le compte à qui la voix est offerte garde tout, sans payer', async (t) => {
  ouvrirLaVente(t);
  const quiz = await creer(9);
  let code;
  await demanderUnCode('proprio@example.com', (_, c) => { code = c; return {}; });
  const { jeton } = await ouvrirParCode('proprio@example.com', code);
  const connecte = { authorization: `Bearer ${jeton}` };
  assert.equal((await reussi('gerer', cles(quiz), connecte)).complet, false);
  process.env.QUIZROOM_VOIX_COMPTES = 'proprio@example.com';
  const vu = await reussi('gerer', cles(quiz), connecte);
  assert.equal(vu.anecdotes.length, 9);
  assert.equal(vu.voix, true);
  await reussi('parler', { ...cles(quiz), numero: vu.anecdotes[8].id, quoi: 'question' }, connecte);
  // Et seulement pour lui.
  assert.equal((await reussi('gerer', cles(quiz))).complet, false);
});

test('en vrai, un courriel de confirmation raté fait rappeler Stripe, sans refermer le quiz', async (t) => {
  // Le vendeur n'est pas encore connu : on le complète pour ouvrir la vente réelle.
  const avant = { ...VENDEUR };
  for (const champ of Object.keys(VENDEUR)) VENDEUR[champ] ??= 'x';
  t.after(() => Object.assign(VENDEUR, avant));
  const { vers, reponses } = ouvrirLaVente(t, { cle: 'sk_live_x' });
  const quiz = await creer(9);
  // Un paiement d'essai ne doit pas ouvrir un quiz vendu pour de vrai.
  await notifier(paye(quiz.id, 'pi_faux'));
  assert.equal((await reussi('gerer', cles(quiz))).paye, false);

  reponses.courriel = () => new Response('{}', { status: 500 });
  const evenement = paye(quiz.id, 'pi_vrai', { livemode: true });
  assert.equal(await notifier(evenement), 500);
  assert.equal((await reussi('gerer', cles(quiz))).paye, true);
  reponses.courriel = () => new Response('{}');
  assert.equal(await notifier(evenement), 200);
  assert.equal(await notifier(evenement), 200);
  assert.equal(vers('resend').length, 2);

  // Clés retirées : un quiz vendu reste payé, un quiz verrouillé le reste.
  const verrouille = await creer(9);
  delete process.env.STRIPE_SECRET_KEY;
  assert.equal((await reussi('gerer', cles(quiz))).anecdotes.length, 9);
  const ferme = await reussi('gerer', cles(verrouille));
  assert.equal(ferme.anecdotes.length, GRATUITES);
  assert.equal(ferme.offre, null);
});

test('les pages : le bon prix partout, les bonnes à Google, et rien dans les applis', () => {
  const lire = (chemin) => nodeFs.readFileSync(chemin, 'utf8');
  const prix = ['index.html', 'assistance.html', 'conditions-de-vente.html', 'quiz-personnalise/index.html']
    .flatMap((page) => [...lire(`web/site/${page}`).matchAll(/data-prix="perso">([^<]*)</g)].map((m) => [page, m[1]]));
  assert.equal(new Set(prix.map(([page]) => page)).size, 4);
  for (const [page, montant] of prix) assert.equal(montant, prixAffiche, page);
  const presentation = lire('web/site/quiz-personnalise/index.html');
  assert.doesNotMatch(presentation, /noindex/);
  const fiche = JSON.parse(presentation.match(/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(fiche['@graph'][0].offers.price, String(PRIX_CENTIMES / 100));

  // Apple et Google Play : ni prix, ni lien vers la vente dans le jeu embarqué.
  // Le seul lien, « Acheter un pack », est retiré à l'assemblage : `paquet-natif.mjs`.
  const page = lire('web/quiz/index.html');
  assert.equal(page.match(/packs-de-questions/g).length, 1);
  assert.match(page, /<p id="lien-boutique"><a [^>]*href="\/packs-de-questions\/">/);
  assert.doesNotMatch(lire('web/quiz/js/app.js'), /packs-de-questions/);
  for (const fichier of nodeFs.readdirSync('web/quiz', { recursive: true })) {
    if (!/\.(js|html|css)$/.test(fichier)) continue;
    assert.doesNotMatch(lire(`web/quiz/${fichier}`), /stripe|quiz-personnalise|conditions-de-vente/i, fichier);
  }
});

/* --- Les packs de questions ------------------------------------------------- */

let clients = 0;
async function client() {
  const email = `pack${clients += 1}@example.com`;
  let code;
  await demanderUnCode(email, async (_, chiffres) => { code = chiffres; });
  const { jeton, compte } = await ouvrirParCode(email, code);
  return { id: compte.id, entetes: { host: 'www.quizentreamis.fr', authorization: `Bearer ${jeton}` } };
}
const boutique = (action, donnees = {}, headers = { host: 'www.quizentreamis.fr' }) =>
  handleBoutiqueRequest({ method: 'POST', body: { action, ...donnees }, headers });
const packPaye = (compte, article, paiement, plus = {}) => paye('', paiement, {
  metadata: { produit: PRODUIT_PACK, compte, article }, ...plus,
});
const packRembourse = (compte, article, paiement) => rembourse('', paiement, {
  metadata: { produit: PRODUIT_PACK, compte, article },
});

test('un pack payé s’ouvre sur ce compte, dans le jeu, et nulle part ailleurs', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const [lea, ana] = [await client(), await client()];

  assert.equal((await boutique('acheter', { article: 'geek', accord: true })).status, 401);
  assert.equal((await boutique('acheter', { article: 'geek' }, lea.entetes)).status, 400);
  assert.equal((await boutique('acheter', { article: '__proto__', accord: true }, lea.entetes)).status, 404);
  assert.equal(vers('checkout').length, 0);

  // Un prix glissé dans la demande ne compte pas.
  const { status, body } = await boutique('acheter', { article: 'geek', accord: true, centimes: 1 }, lea.entetes);
  assert.equal(status, 200, body.error);
  const caisse = new URLSearchParams(vers('checkout')[0].body);
  assert.equal(caisse.get('line_items[0][price_data][unit_amount]'), '399');
  assert.equal(caisse.get('payment_intent_data[metadata][compte]'), lea.id);
  assert.match(caisse.get('success_url'), /^https:\/\/www\.quizentreamis\.fr\/packs-de-questions\/\?retour=paye&article=geek$/);
  assert.deepEqual(await packsDeLaLicence(lea.id), []);

  // Une fausse notification n'ouvre rien, la vraie ouvre, et sa répétition ne change rien.
  assert.equal(await notifier(packPaye(lea.id, 'geek', 'pi_p1'), { secret: 'whsec_faux' }), 400);
  assert.deepEqual(await packsDeLaLicence(lea.id), []);
  assert.equal(await notifier(packPaye(lea.id, 'geek', 'pi_p1')), 200);
  assert.equal(await notifier(packPaye(lea.id, 'geek', 'pi_p1')), 200);
  assert.deepEqual(await packsDeLaLicence(lea.id), ['geek']);
  assert.deepEqual(await packsDeLaLicence(ana.id), []);
  assert.equal(vers('resend').length, 1);
  assert.match(vers('resend')[0].body, /Geek.*3,99 €.*L221-28/s);
  assert.equal(vers('refunds').length, 0);

  const contenu = (licence, id) => handlePackRequest({ method: 'GET', query: { id, licence } });
  assert.equal((await contenu(lea.id, 'geek')).status, 200);
  assert.equal((await contenu(lea.id, 'manga')).status, 402);
  assert.equal((await contenu(ana.id, 'geek')).status, 402);
  const vu = (await boutique('voir', {}, lea.entetes)).body.articles;
  assert.equal(vu.find((a) => a.id === 'geek').possede, true);
  assert.equal(vu.find((a) => a.id === 'tout').deja, 1);
  assert.equal((await boutique('acheter', { article: 'geek', accord: true }, lea.entetes)).status, 409);
});

test('un remboursement reprend ce paiement, pas l’achat fait dans l’appli', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const { id } = await client();
  await accorder(id, 'manga');                       // acheté sur l'App Store
  assert.equal(await notifier(packPaye(id, 'tout', 'pi_t1')), 200);
  assert.equal((await packsDeLaLicence(id)).length, 7);
  assert.equal(vers('refunds').length, 0);
  // Un compte ne passe pas ses achats par carte à un autre.
  const autre = await client();
  assert.deepEqual(await verserLesPacks(id, autre.id), ['manga']);
  assert.deepEqual(await packsDeLaLicence(autre.id), ['manga']);

  assert.equal(await notifier(packRembourse(id, 'tout', 'pi_t1')), 200);
  assert.deepEqual(await packsDeLaLicence(id), ['manga']);
  assert.equal(await notifier(packPaye(id, 'tout', 'pi_t1')), 200);
  assert.deepEqual(await packsDeLaLicence(id), ['manga'], 'un paiement rendu ne se rejoue pas');
  // Le remboursement annoncé avant le paiement.
  assert.equal(await notifier(packRembourse(id, 'geek', 'pi_t2')), 200);
  assert.equal(await notifier(packPaye(id, 'geek', 'pi_t2')), 200);
  assert.deepEqual(await packsDeLaLicence(id), ['manga']);
});

test('un pack payé deux fois, ou pour personne, est rendu', async (t) => {
  const { vers } = ouvrirLaVente(t);
  const { id } = await client();
  assert.equal(await notifier(packPaye(id, 'geek', 'pi_d1')), 200);
  assert.equal(await notifier(packPaye(id, 'geek', 'pi_d2')), 200);
  assert.equal(await notifier(packPaye('compte-parti', 'geek', 'pi_d3')), 200);
  assert.equal(await notifier(packPaye(id, 'inconnu', 'pi_d4')), 200);
  assert.deepEqual(vers('refunds').map((p) => new URLSearchParams(p.body).get('payment_intent')), ['pi_d2', 'pi_d3', 'pi_d4']);
  // Rendre le doublon ne reprend pas le premier.
  assert.equal(await notifier(packRembourse(id, 'geek', 'pi_d2')), 200);
  assert.deepEqual(await packsDeLaLicence(id), ['geek']);
});

test('un achat d’essai n’ouvre rien sur le vrai site', async (t) => {
  ouvrirLaVente(t);
  const { id, entetes } = await client();
  assert.equal(await notifier(packPaye(id, 'geek', 'pi_e1')), 200);
  assert.deepEqual(await packsDeLaLicence(id), ['geek']);
  delete process.env.STRIPE_SECRET_KEY;
  assert.deepEqual(await packsDeLaLicence(id), []);
  assert.equal((await boutique('voir', {}, entetes)).body.mode, null);
  assert.equal((await boutique('acheter', { article: 'geek', accord: true }, entetes)).status, 409);
});

test('le catalogue du site : tout y est, aux prix annoncés', async () => {
  const articles = await lesArticles();
  const fichiers = nodeFs.readdirSync('packs').filter((f) => f.endsWith('.json') && f !== 'offres.json');
  assert.equal(articles.length, fichiers.length + 1);
  assert.deepEqual([...new Set(articles.map((a) => a.prix))], ['9,99 €', '3,99 €']);
  assert.equal(articles[0].centimes, 999);
  assert.equal(articles[1].centimes, 399);
  // Sans ces fichiers, le webhook ne reconnaîtrait aucun pack une fois en ligne.
  const { functions } = JSON.parse(nodeFs.readFileSync('vercel.json', 'utf8'));
  for (const f of ['stripe', 'boutique']) assert.equal(functions[`api/${f}.mjs`].includeFiles, 'packs/*.json');
});
