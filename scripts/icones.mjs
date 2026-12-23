// Toutes les icônes du produit, tirées d'un seul dessin : `assets/icon.svg`.
//
//   node scripts/icones.mjs
//
// Le dessin sert à dix endroits — l'appli iPhone, son écran de démarrage, le
// site, le raccourci sur l'écran d'accueil — et chacun veut sa taille et sa
// marge. Refaites à la main, il en restait toujours une de l'ancienne version.
//
// Playwright n'est pas une dépendance du projet (voir `repetition.mjs`).

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const { chromium } = await import('playwright').catch(() => {
  console.error('\nPlaywright manque : npm i -D playwright && npx playwright install chromium\n');
  process.exit(2);
});

const source = await readFile(`${RACINE}assets/icon.svg`, 'utf8');
const enseigne = source.match(/<g id="enseigne">[\s\S]*<\/g>/)[0];
const dessin = (dedans) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${dedans}</svg>`;
const centre = (echelle, contenu) => `<g transform="translate(512 512) scale(${echelle}) translate(-512 -512)">${contenu}</g>`;

// Android rogne jusqu'à un cercle de 80 % : l'enseigne doit y tenir entière.
const rognable = dessin(`<rect width="1024" height="1024" fill="#d0282f"/>${centre(0.76, enseigne)}`);
// Le démarrage : le fond du jeu, pour que l'un se fonde dans l'autre.
const demarrage = dessin(`<rect width="1024" height="1024" fill="#8f0f36"/>
  <circle cx="512" cy="512" r="330" fill="#a5113b"/>
  ${centre(0.3, `<rect width="1024" height="1024" rx="300" fill="#d0282f"/>${enseigne}`)}`);

// L'onglet du navigateur : seize pixels, où les ampoules ne sont plus que du
// bruit. Il n'en reste que le Q, aussi grand que possible, sur le rouge.
const lettre = source.match(/<path fill="#ffd23c"[^>]*\/>/)[0];
const onglet = dessin(`<rect width="1024" height="1024" rx="230" fill="#d0282f"/>${centre(1.85, lettre)}`);

const IOS = 'ios/App/App/Assets.xcassets';
const sorties = [
  [source, 1024, ['assets/icon.png', `${IOS}/AppIcon.appiconset/AppIcon-512@2x.png`]],
  [source, 512, ['web/quiz/icons/icon-512.png']],
  [source, 192, ['web/quiz/icons/icon-192.png']],
  [source, 180, ['web/quiz/icons/apple-touch-icon.png']],
  [rognable, 512, ['web/quiz/icons/icon-maskable-512.png']],
  [demarrage, 2732, ['assets/splash.png', 'assets/splash-dark.png',
    ...['', '-1', '-2'].map((n) => `${IOS}/Splash.imageset/splash-2732x2732${n}.png`)]],
];

const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const page = await navigateur.newPage();
for (const [svg, taille, fichiers] of sorties) {
  await page.setViewportSize({ width: taille, height: taille });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  const image = await page.screenshot();
  // Octet 25 d'un PNG : 2 pour RVB, 6 avec transparence. App Store Connect
  // refuse la seconde, et seulement après le téléversement.
  if (image[25] !== 2) throw new Error(`${fichiers[0]} aurait une couche de transparence.`);
  for (const fichier of fichiers) await writeFile(`${RACINE}${fichier}`, image);
  console.log(`${taille} px  ${fichiers.join(', ')}`);
}

// Les coins de l'onglet sont transparents : seul endroit où c'est voulu.
const enPng = async (taille) => {
  await page.setViewportSize({ width: taille, height: taille });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${onglet}`);
  return page.screenshot({ omitBackground: true });
};
await writeFile(`${RACINE}web/quiz/icons/favicon.svg`, `${onglet}\n`);
await writeFile(`${RACINE}web/quiz/icons/favicon-96.png`, await enPng(96));

// `favicon.ico`, demandé à la racine sans que la page en parle : une image PNG
// dans un en-tête de 22 octets, forme que tous les navigateurs lisent.
const ico = await enPng(48);
const entete = Buffer.alloc(22);
entete.writeUInt16LE(1, 2);                  // type : icône
entete.writeUInt16LE(1, 4);                  // une seule image
entete.writeUInt8(48, 6);
entete.writeUInt8(48, 7);
entete.writeUInt16LE(1, 10);
entete.writeUInt16LE(32, 12);
entete.writeUInt32LE(ico.length, 14);
entete.writeUInt32LE(22, 18);
await writeFile(`${RACINE}web/site/favicon.ico`, Buffer.concat([entete, ico]));
console.log('onglet  favicon.svg, favicon-96.png, favicon.ico');

await navigateur.close();
