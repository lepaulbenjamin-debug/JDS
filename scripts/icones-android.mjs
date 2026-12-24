// Les icônes Android, tirées du même dessin que les autres : `assets/icon.svg`.
//
//   node scripts/icones-android.mjs        (sur un Mac : `sips` réduit les PNG)
//
// Android découpe l'icône lui-même, en rond ou en carré selon le téléphone. Il
// lui faut donc un fond uni et un dessin séparé, qui tienne dans le cercle
// central (66 des 108 points). Le dessin est converti en image vectorielle :
// net partout, et réutilisé tel quel par l'écran de démarrage.
//
// Les PNG ne servent qu'à Android 7, qui ne connaît pas ce découpage.

import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { RACINE } from './paquet-quiz.mjs';

const RES = join(RACINE, 'android/app/src/main/res');
const ECHELLE = 0.58;

const attribut = (balise, nom) => new RegExp(`\\s${nom}="([^"]*)"`).exec(balise)?.[1];

/** Un rectangle arrondi, écrit comme un tracé : Android n'a que des tracés. */
function rectangle(b) {
  const [x, y, l, h, r] = ['x', 'y', 'width', 'height', 'rx'].map((n) => Number(attribut(b, n) ?? 0));
  return `M${x + r},${y}h${l - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 ${-r},${r}`
    + `h${2 * r - l}a${r},${r} 0 0 1 ${-r},${-r}v${2 * r - h}a${r},${r} 0 0 1 ${r},${-r}z`;
}

/** Les ampoules : des points de longueur nulle dans le SVG, des disques ici. */
function disques(d, rayon) {
  return [...d.matchAll(/M([\d.]+) ([\d.]+)h0/g)].map(([, x, y]) =>
    `M${(x - rayon).toFixed(1)},${y}a${rayon},${rayon} 0 1 0 ${2 * rayon},0a${rayon},${rayon} 0 1 0 ${-2 * rayon},0z`).join('');
}

export function versVectoriel(svg) {
  const enseigne = svg.match(/<g id="enseigne">([\s\S]*)<\/g>/)[1];
  const traces = [...enseigne.matchAll(/<(rect|path)\b[^>]*\/>/g)].map(([balise, type]) => {
    const fond = attribut(balise, 'fill');
    const trait = attribut(balise, 'stroke');
    const epaisseur = Number(attribut(balise, 'stroke-width') ?? 0);
    if (type === 'path' && !fond) {
      return { fillColor: trait, pathData: disques(attribut(balise, 'd'), epaisseur / 2) };
    }
    return {
      fillColor: fond,
      ...(trait ? { strokeColor: trait, strokeWidth: epaisseur } : {}),
      pathData: type === 'rect' ? rectangle(balise) : attribut(balise, 'd'),
    };
  });
  const xml = traces.map((t) => `        <path${Object.entries(t)
    .map(([nom, v]) => `\n            android:${nom}="${v}"`).join('')} />`).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Écrit par scripts/icones-android.mjs depuis assets/icon.svg. Ne pas modifier ici. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="1024"
    android:viewportHeight="1024">
    <group
        android:pivotX="512"
        android:pivotY="512"
        android:scaleX="${ECHELLE}"
        android:scaleY="${ECHELLE}">
${xml}
    </group>
</vector>
`;
}

if (process.argv[1]?.endsWith('icones-android.mjs')) {
  const svg = await readFile(join(RACINE, 'assets/icon.svg'), 'utf8');
  const fond = /<rect id="fond"[^>]*fill="([^"]+)"/.exec(svg)[1];
  await writeFile(join(RES, 'drawable/ic_enseigne.xml'), versVectoriel(svg));
  await writeFile(join(RES, 'values/icone.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="icone_fond">${fond}</color>\n</resources>\n`);
  for (const [densite, taille] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
    const dossier = join(RES, `mipmap-${densite}`);
    await mkdir(dossier, { recursive: true });
    execFileSync('sips', ['-z', taille, taille, join(RACINE, 'assets/icon.png'), '--out', join(dossier, 'ic_launcher.png')].map(String), { stdio: 'ignore' });
  }
  console.log('Icônes Android écrites dans android/app/src/main/res/');
}
