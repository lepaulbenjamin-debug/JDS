// Les tests de la version Android : la caisse de Google Play, côté serveur et
// côté appli, le paquet, et les fichiers du projet qu'on ne relit jamais.
//
// Google est remplacé par un faux `fetch` : aucun appel ne sort d'ici.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

import { decouperAchat, oublierLAcces, verifierAchat } from '../lib/google.js';
import { handlePackRequest } from '../lib/packs.js';

const PAQUET = { paquet: 'fr.quizentreamis.app' };
const NOEL = 'fr.quizentreamis.pack.noel';
const JETON = 'abcdefghij.AO-J1Oz_jeton';
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const COMPTE = Buffer.from(JSON.stringify({
  client_email: 'relais@essai.iam.gserviceaccount.com', private_key: privateKey,
})).toString('base64');

let numero = 0;
const nouvelleLicence = () => `essai-android-${process.pid}-${numero += 1}`;

/** Un faux Google : `achats` associe « produit:jeton » à ce que Google répond. */
async function avecGoogle(achats, essai, { oauth = 200, accuse = 200, compte = COMPTE } = {}) {
  const avant = { fetch: globalThis.fetch, compte: process.env.GOOGLE_PLAY_COMPTE_SERVICE };
  const appels = [];
  if (compte) process.env.GOOGLE_PLAY_COMPTE_SERVICE = compte;
  else delete process.env.GOOGLE_PLAY_COMPTE_SERVICE;
  oublierLAcces();
  globalThis.fetch = async (url, options = {}) => {
    const adresse = String(url);
    appels.push({ adresse, options });
    const rendre = (status, corps) => ({ ok: status < 300, status, json: async () => corps });
    if (adresse.startsWith('https://oauth2.googleapis.com/')) {
      return rendre(oauth, { access_token: 'acces', expires_in: 3600 });
    }
    if (adresse.endsWith(':acknowledge')) return rendre(accuse, {});
    const [, produit, jeton] = /products\/([^/]+)\/tokens\/([^/]+)$/.exec(adresse);
    const lu = achats[`${decodeURIComponent(produit)}:${decodeURIComponent(jeton)}`];
    if (lu instanceof Error) throw lu;
    if (typeof lu === 'number') return rendre(lu, {});
    return lu ? rendre(200, lu) : rendre(404, {});
  };
  try {
    return await essai(appels);
  } finally {
    globalThis.fetch = avant.fetch;
    if (avant.compte === undefined) delete process.env.GOOGLE_PLAY_COMPTE_SERVICE;
    else process.env.GOOGLE_PLAY_COMPTE_SERVICE = avant.compte;
    oublierLAcces();
  }
}

const envoyer = (transactions, licence = nouvelleLicence()) => handlePackRequest({
  method: 'POST', query: {}, body: { licence, transactions, boutique: 'google' },
});
const accuses = (appels) => appels.filter((a) => a.adresse.endsWith(':acknowledge'));
const PAYE = { purchaseState: 0, acknowledgementState: 0 };

/* --- Le serveur ------------------------------------------------------------ */

test('un achat payé ouvre le pack, puis est accusé auprès de Google', async () => {
  await avecGoogle({ [`${NOEL}:${JETON}`]: PAYE }, async (appels) => {
    const licence = nouvelleLicence();
    const { status, body } = await envoyer([`${NOEL}:${JETON}`], licence);
    assert.equal(status, 200);
    assert.deepEqual(body.accordes, ['noel']);
    assert.equal(accuses(appels).length, 1, 'sans accusé, Google rembourse sous trois jours');
    assert.equal(accuses(appels)[0].options.method, 'POST');

    const ouvert = await handlePackRequest({ method: 'GET', query: { id: 'noel', licence } });
    assert.equal(ouvert.status, 200);
  });
});

test('la demande d’accès est signée comme Google l’attend', async () => {
  await avecGoogle({ [`${NOEL}:${JETON}`]: PAYE }, async (appels) => {
    await verifierAchat(`${NOEL}:${JETON}`, PAQUET);
    await verifierAchat(`${NOEL}:${JETON}`, PAQUET);
    const demandes = appels.filter((a) => a.adresse.includes('oauth2'));
    assert.equal(demandes.length, 1, 'le jeton d’accès doit resservir');
    const [tete, corps, signature] = demandes[0].options.body.get('assertion').split('.');
    assert.ok(createVerify('RSA-SHA256').update(`${tete}.${corps}`).verify(publicKey, signature, 'base64url'));
    const lu = JSON.parse(Buffer.from(corps, 'base64url'));
    assert.equal(lu.scope, 'https://www.googleapis.com/auth/androidpublisher');
    assert.equal(lu.aud, 'https://oauth2.googleapis.com/token');
    assert.ok(appels[1].adresse.includes('/applications/fr.quizentreamis.app/purchases/products/'));
    assert.equal(appels[1].options.headers.authorization, 'Bearer acces');
  });
});

test('ni un achat en attente, ni un achat remboursé, ni une réponse vide n’ouvrent rien', async () => {
  for (const etat of [{ purchaseState: 2 }, { purchaseState: 1 }, {}, { purchaseState: '0' }]) {
    await avecGoogle({ [`${NOEL}:${JETON}`]: etat }, async (appels) => {
      const { status, body } = await envoyer([`${NOEL}:${JETON}`]);
      assert.equal(status, 200);
      assert.deepEqual(body.accordes, [], JSON.stringify(etat));
      assert.equal(body.refuses.length, 1);
      assert.equal(accuses(appels).length, 0, 'on n’accuse jamais ce qu’on n’a pas livré');
    });
  }
});

test('un faux jeton est refusé sans faire perdre l’achat d’à côté', async () => {
  await avecGoogle({ [`${NOEL}:${JETON}`]: PAYE }, async () => {
    const { body } = await envoyer([
      'fr.quizentreamis.pack.geek:jeton-invente-de-toutes-pieces', 'n’importe quoi', `${NOEL}:${JETON}`,
    ]);
    assert.deepEqual(body.accordes, ['noel']);
    assert.equal(body.refuses.length, 2);
  });
});

test('un produit payé mais inconnu du catalogue n’est ni ouvert ni accusé', async () => {
  // Google le remboursera : c'est ce qu'on veut pour un pack qu'on ne livre pas.
  await avecGoogle({ [`fr.quizentreamis.pack.inexistant:${JETON}`]: PAYE }, async (appels) => {
    const { body } = await envoyer([`fr.quizentreamis.pack.inexistant:${JETON}`]);
    assert.deepEqual(body.accordes, []);
    assert.equal(accuses(appels).length, 0);
  });
});

test('le lot ouvre les sept packs d’un coup', async () => {
  await avecGoogle({ [`fr.quizentreamis.pack.tout:${JETON}`]: PAYE }, async () => {
    const { body } = await envoyer([`fr.quizentreamis.pack.tout:${JETON}`]);
    assert.equal(body.accordes.length, 7);
  });
});

test('un achat déjà accusé se restaure sans second accusé', async () => {
  await avecGoogle({ [`${NOEL}:${JETON}`]: { ...PAYE, acknowledgementState: 1 } }, async (appels) => {
    const { body } = await envoyer([`${NOEL}:${JETON}`]);
    assert.deepEqual(body.accordes, ['noel']);
    assert.equal(accuses(appels).length, 0);
  });
});

test('un accusé raté ne retire pas le pack payé', async () => {
  const { error } = console;
  console.error = () => {};
  try {
    await avecGoogle({ [`${NOEL}:${JETON}`]: PAYE }, async () => {
      const { status, body } = await envoyer([`${NOEL}:${JETON}`]);
      assert.equal(status, 200);
      assert.deepEqual(body.accordes, ['noel']);
    }, { accuse: 500 });
  } finally {
    console.error = error;
  }
});

test('Google injoignable ou mal configuré est une panne, jamais un pack ouvert', async () => {
  const { error } = console;
  const journal = [];
  console.error = (...mots) => journal.push(mots.map((m) => m?.message ?? m).join(' '));
  try {
    const achat = `${NOEL}:${JETON}`;
    for (const [achats, options] of [
      [{ [achat]: new Error('réseau') }, {}],
      [{ [achat]: 401 }, {}],
      [{ [achat]: 500 }, {}],
      [{ [achat]: PAYE }, { oauth: 401 }],
      [{ [achat]: PAYE }, { compte: null }],
      [{ [achat]: PAYE }, { compte: 'SECRET-ILLISIBLE' }],
    ]) {
      await avecGoogle(achats, async () => {
        const licence = nouvelleLicence();
        assert.equal((await envoyer([achat], licence)).status, 503);
        const ferme = await handlePackRequest({ method: 'GET', query: { id: 'noel', licence } });
        assert.equal(ferme.status, 402);
      }, options);
    }
  } finally {
    console.error = error;
  }
  assert.doesNotMatch(journal.join('\n'), /SECRET-ILLISIBLE|PRIVATE KEY/, 'un secret a fui dans le journal');
});

test('un jeton ne peut pas détourner l’adresse appelée chez Google', () => {
  for (const mauvais of [
    `${NOEL}:../../autre/produit`, `${NOEL}:jeton?x=12345678`, `../x:${JETON}`, NOEL, '', null, `${NOEL}:court`,
  ]) assert.throws(() => decouperAchat(mauvais), /illisible/, String(mauvais));
  assert.deepEqual(decouperAchat(`${NOEL}:${JETON}`), { productId: NOEL, jeton: JETON });
});

test('sans « boutique », les transactions restent vérifiées par Apple', async () => {
  // Les iPhone déjà installés n'envoient pas ce champ.
  await avecGoogle({ [`${NOEL}:${JETON}`]: PAYE }, async (appels) => {
    const { body } = await handlePackRequest({
      method: 'POST', query: {}, body: { licence: nouvelleLicence(), transactions: [`${NOEL}:${JETON}`] },
    });
    assert.deepEqual(body.accordes, []);
    assert.equal(appels.length, 0, 'Google n’a pas à être appelé');
  });
});

test('les identifiants de produit passent aussi les règles de Google', async () => {
  const { body } = await handlePackRequest({ method: 'GET', query: {} });
  const ids = [...body.packs, ...body.offres].map((p) => p.produitApple);
  assert.equal(ids.length, 8);
  for (const id of ids) assert.match(id, /^[a-z0-9][a-z0-9_.]*$/, id);
});

/* --- L'appli --------------------------------------------------------------- */

async function dansLAppli(plateforme, plugin, reponse, essai) {
  const achats = await import('../web/quiz/js/achats.js');
  const avant = { Capacitor: globalThis.Capacitor, fetch: globalThis.fetch, location: globalThis.location };
  const envois = [];
  globalThis.Capacitor = { getPlatform: () => plateforme, Plugins: { Achats: plugin } };
  globalThis.location = { href: 'https://localhost/' };
  globalThis.fetch = async (url, options) => {
    envois.push(JSON.parse(options.body));
    return { ok: true, json: async () => reponse };
  };
  try {
    await essai(achats, envois);
  } finally {
    Object.assign(globalThis, avant);
  }
}

test('seul Android annonce Google Play au relais ; l’envoi de l’iPhone ne change pas', async () => {
  const plugin = { purchase: async () => ({ transaction: 'x' }) };
  const accord = { packs: ['noel'], accordes: ['noel'], refuses: [] };
  await dansLAppli('android', plugin, accord, async (achats, envois) => {
    await achats.acheter(NOEL, 'lic');
    assert.deepEqual(envois, [{ licence: 'lic', transactions: ['x'], boutique: 'google' }]);
    assert.equal(achats.nomBoutique(), 'Google Play');
  });
  await dansLAppli('ios', plugin, accord, async (achats, envois) => {
    await achats.acheter(NOEL, 'lic');
    assert.deepEqual(envois, [{ licence: 'lic', transactions: ['x'] }]);
    assert.equal(achats.nomBoutique(), 'l’App Store');
  });
});

test('sur Android, un achat refusé par le relais n’est pas annoncé débloqué', async () => {
  await dansLAppli('android', { purchase: async () => ({ transaction: 'x' }) },
    { packs: [], accordes: [], refuses: [{ raison: 'Achat annulé ou remboursé.' }] },
    (achats) => assert.rejects(achats.acheter(NOEL, 'lic'), /annulé ou remboursé/));
});

test('les achats sans accusé sont repris seuls, sur Android seulement', async () => {
  const accord = { packs: ['noel'], accordes: ['noel'], refuses: [] };
  await dansLAppli('android', { unacknowledgedPurchases: async () => ({ transactions: ['x'] }) }, accord,
    async (achats, envois) => {
      assert.deepEqual(await achats.rattraper('lic'), ['noel']);
      assert.equal(envois.length, 1);
    });
  await dansLAppli('android', { unacknowledgedPurchases: async () => ({ transactions: [] }) }, accord,
    async (achats, envois) => {
      assert.deepEqual(await achats.rattraper('lic'), []);
      assert.equal(envois.length, 0, 'rien à dire, rien à envoyer');
    });
  // Le plugin d'iOS n'a pas cette méthode : l'appeler planterait.
  await dansLAppli('ios', {}, accord, async (achats) => assert.deepEqual(await achats.rattraper('lic'), []));
});

test('un Google Play muet ne retient pas la page des packs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await dansLAppli('android', { getProducts: () => new Promise(() => {}) }, {}, async (achats) => {
    const prix = achats.prixDuStore([NOEL]);
    t.mock.timers.tick(4000);
    assert.equal((await prix).size, 0);
  });
});

/* --- Le paquet ------------------------------------------------------------- */

test('retirer un thème emporte toutes ses questions, et rien d’autre', async () => {
  const { retirerLeTheme, THEMES_RETIRES } = await import('./build-android.mjs');
  const { THEMES, QUESTIONS } = await import('../web/quiz/js/questions.js');
  const source = readFileSync('web/quiz/js/questions.js', 'utf8');
  const [theme] = THEMES_RETIRES;
  const { source: propre, retirees } = retirerLeTheme(source, theme);
  // Relu comme un vrai module, imports compris : c'est ce que fera le téléphone.
  const relatifs = propre.replace(/from '\.\//g, `from '${new URL('../web/quiz/js/', import.meta.url)}`);
  const module = await import(`data:text/javascript,${encodeURIComponent(relatifs)}`);
  assert.equal(retirees, QUESTIONS.filter((q) => q.theme === theme.id).length);
  assert.equal(module.THEMES.length, THEMES.length - 1);
  assert.deepEqual(module.QUESTIONS.map((q) => q.id),
    QUESTIONS.filter((q) => q.theme !== theme.id).map((q) => q.id));
  assert.throws(() => retirerLeTheme(source, { id: 'absent', prefixe: 'abs-' }), /introuvable/);
});

test('le paquet Android ne porte ni le thème retiré, ni code, ni service worker', () => {
  // Seulement s'il a été bâti : `npm run build:android`.
  const racine = 'dist/android';
  if (!existsSync(`${racine}/index.html`)) return;
  const page = readFileSync(`${racine}/index.html`, 'utf8');
  assert.match(page, /QUIZ_PAQUET = "android"/);
  assert.match(page, /QUIZ_RELAIS = "https:\/\//);
  assert.doesNotMatch(page, /code-cadeau|id="relay-url"/);
  assert.equal(existsSync(`${racine}/sw.js`), false);
  for (const fichier of ['js/questions.js', 'js/emcee.js', 'audio/troy/manifeste.json']) {
    assert.doesNotMatch(readFileSync(`${racine}/${fichier}`, 'utf8'), /Durif|cosmique|\/cos-\d/i, fichier);
  }
  assert.deepEqual(readdirSync(`${racine}/audio/troy/question`).filter((f) => f.startsWith('cos-')), []);
});

/* --- Le projet ------------------------------------------------------------- */

const lire = (chemin) => readFileSync(`android/${chemin}`, 'utf8');

test('le projet Android garde ce qui se perdrait en silence', () => {
  const activite = lire('app/src/main/java/fr/quizentreamis/app/MainActivity.kt');
  assert.match(activite, /fun onStop\(\)[^}]*pauseTimers\(\)/, 'l’animateur parlerait dans la poche');
  assert.match(activite, /fun onStart\(\)[^}]*resumeTimers\(\)/, 'la page resterait endormie au retour');
  assert.match(activite, /registerPlugin\(AchatsPlugin/);
  assert.ok(activite.indexOf('registerPlugin(AchatsPlugin') < activite.indexOf('super.onCreate('),
    'un plugin déclaré après super.onCreate n’existe pas pour la page');
  assert.match(lire('app/src/main/java/fr/quizentreamis/app/AchatsPlugin.kt'), /name = "Achats"/);
  assert.match(lire('app/src/main/java/fr/quizentreamis/app/CompteGooglePlugin.kt'), /name = "CompteGoogle"/);
  assert.ok(Number(/targetSdkVersion = (\d+)/.exec(lire('variables.gradle'))[1]) >= 36,
    'Google Play refuse les niveaux d’API plus anciens');
  assert.match(lire('app/build.gradle'), /applicationId "fr\.quizentreamis\.app"/);
  assert.match(lire('app/src/main/AndroidManifest.xml'), /allowBackup="false"/);
});

test('aucun secret de signature n’est écrit dans le projet', () => {
  assert.doesNotMatch(lire('app/build.gradle'), /(storePassword|keyPassword)\s+['"]/);
  assert.match(readFileSync('.gitignore', 'utf8'), /^\*\.jks$/m);
});

test('l’image vectorielle Android suit le dessin de l’icône', async () => {
  const { versVectoriel } = await import('./icones-android.mjs');
  assert.equal(lire('app/src/main/res/drawable/ic_enseigne.xml'),
    versVectoriel(readFileSync('assets/icon.svg', 'utf8')),
    'relancer node scripts/icones-android.mjs');
});

test('l’appli mène à la page de confidentialité, comme Google l’exige', () => {
  // Une adresse relative tomberait dans le paquet, où cette page n'existe pas.
  assert.match(readFileSync('web/quiz/index.html', 'utf8'),
    /<a id="lien-confidentialite" href="https:\/\/www\.quizentreamis\.fr\/confidentialite"/);
});

test('la fiche Google Play tient dans les limites et dit les vrais chiffres', async () => {
  const { THEMES_RETIRES } = await import('./build-android.mjs');
  const { THEMES, QUESTIONS } = await import('../web/quiz/js/questions.js');
  const retires = THEMES_RETIRES.map((t) => t.id);
  const questions = QUESTIONS.filter((q) => !retires.includes(q.theme)).length;
  const themes = THEMES.filter((t) => !retires.includes(t.id)).length;

  const fiche = readFileSync('docs/fiche-google-play.md', 'utf8');
  const bloc = (titre) => new RegExp(`## ${titre}\\n\\n\`\`\`\\n([\\s\\S]*?)\\n\`\`\``).exec(fiche)[1];
  assert.ok(bloc('Description courte').length <= 80);
  const longue = bloc('Description complète');
  assert.ok(longue.length <= 4000, `${longue.length} caractères`);
  assert.ok(longue.includes(`${themes} THÈMES, ${questions} QUESTIONS`), `il y a ${questions} questions, ${themes} thèmes`);
  assert.doesNotMatch(longue, /cosmique|iPhone|App Store/i);
});
