// Assemble ce que l'application Android embarque, et le pose dans le projet.
//
//   node scripts/build-android.mjs [--relais=https://…] [--voix=…]
//
// Le même paquet que pour l'iPhone (`paquet-natif.mjs`), avec une différence :
// le thème « Quiz cosmique » n'y est pas. Il plaisante sur une personne réelle
// et nommée, ce que Google peut lire comme du harcèlement (règle « Bullying and
// Harassment »). Décision du propriétaire, le 23/12/2026.
//
// On ne passe PAS par `cap sync android` : `capacitor.config.json` désigne
// `dist/ios`, et Capacitor n'accepte qu'un seul dossier web. Il poserait donc
// le paquet iPhone dans l'appli Android, thème retiré compris, sans rien dire.
// Ce script pose lui-même le paquet et sa configuration ; `cap update android`
// s'occupe du reste, c'est-à-dire des plugins.

import { cp, mkdir, readFile, writeFile, rm, readdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { RACINE, poids } from './paquet-quiz.mjs';
import { assemblerLePaquetNatif, relais } from './paquet-natif.mjs';

const SORTIE = join(RACINE, 'dist', 'android');
const ASSETS = join(RACINE, 'android', 'app', 'src', 'main', 'assets');

/** Les thèmes absents d'Android, et le préfixe de leurs questions. */
export const THEMES_RETIRES = [{ id: 'cosmique', prefixe: 'cos-' }];

export const CONFIG = {
  appId: 'fr.quizentreamis.app',
  appName: 'Quiz entre amis',
  webDir: 'public',
  android: { backgroundColor: '#8f0f36' },
  // « DARK » veut dire fond sombre : l'heure et la batterie s'écrivent en clair.
  plugins: { SystemBars: { style: 'DARK' } },
};

/**
 * Retire un thème des sources : sa ligne dans THEMES, puis chaque question.
 * S'arrête si le compte n'y est pas : un thème retiré à moitié se verrait à
 * l'écran, ou pire, chez Google.
 */
export function retirerLeTheme(source, { id, prefixe }) {
  const ligne = new RegExp(`^  \\{ id: '${id}', nom: .*\\},\\n`, 'm');
  if (!ligne.test(source)) throw new Error(`le thème « ${id} » est introuvable dans THEMES`);
  // Une question va de `  {` à `  },` en début de ligne, jamais imbriqués.
  const question = new RegExp(`^  \\{\\n    id: '${prefixe}[^']*',[\\s\\S]*?^  \\},\\n`, 'gm');
  const retirees = source.match(question)?.length ?? 0;
  const propre = source.replace(ligne, '').replace(question, '')
    .replace(/^ {2}\/\* --- Quiz cosmique[\s\S]*?\*\/\n/m, '');
  if (!retirees || propre.includes(`'${prefixe}`) || propre.includes(`theme: '${id}'`)) {
    throw new Error(`le thème « ${id} » n’a pas été retiré en entier`);
  }
  return { source: propre, retirees };
}

async function retirerLesThemes() {
  let total = 0;
  for (const theme of THEMES_RETIRES) {
    const questions = join(SORTIE, 'js', 'questions.js');
    const { source, retirees } = retirerLeTheme(await readFile(questions, 'utf8'), theme);
    await writeFile(questions, source, 'utf8');
    total += retirees;

    // Les annonces de l'animateur.
    const cle = `theme${theme.id[0].toUpperCase()}${theme.id.slice(1)}`;
    const emcee = join(SORTIE, 'js', 'emcee.js');
    const texte = await readFile(emcee, 'utf8');
    await writeFile(emcee, texte.replace(new RegExp(`^ *${cle}: .*\\n`, 'gm'), ''), 'utf8');

    // Et les enregistrements : l'énoncé lu à voix haute, c'est aussi le contenu.
    const concerne = (clip) => clip.split('/').some((m) => m === cle || m.startsWith(theme.prefixe));
    const audio = join(SORTIE, 'audio');
    for (const voix of await readdir(audio, { withFileTypes: true })) {
      if (!voix.isDirectory()) continue;
      const fichier = join(audio, voix.name, 'manifeste.json');
      const manifeste = JSON.parse(await readFile(fichier, 'utf8'));
      for (const clip of Object.keys(manifeste.clips).filter(concerne)) {
        await rm(join(audio, voix.name, `${clip}.${manifeste.format ?? 'mp3'}`), { force: true });
      }
      for (const [nom, table] of Object.entries(manifeste)) {
        if (!table || typeof table !== 'object' || Array.isArray(table)) continue;
        manifeste[nom] = Object.fromEntries(Object.entries(table).filter(([c]) => !concerne(c)));
      }
      await writeFile(fichier, `${JSON.stringify(manifeste, null, 2)}\n`, 'utf8');
    }
  }
  return total;
}

async function batir() {
  const voix = await assemblerLePaquetNatif(SORTIE);
  const retirees = await retirerLesThemes();

  // La marque que `aab-android.mjs` cherche avant de signer : le paquet iPhone,
  // posé là par un `cap sync` malheureux, ne l'a pas.
  const page = join(SORTIE, 'index.html');
  await writeFile(page, (await readFile(page, 'utf8'))
    .replace('<script>window.QUIZ_RELAIS', '<script>window.QUIZ_PAQUET = "android"; window.QUIZ_RELAIS'), 'utf8');

  const { octets, fichiers } = await poids(SORTIE);
  const pose = await access(join(RACINE, 'android', 'app')).then(() => true, () => false);
  if (pose) {
    await rm(join(ASSETS, 'public'), { recursive: true, force: true });
    await mkdir(ASSETS, { recursive: true });
    await cp(SORTIE, join(ASSETS, 'public'), { recursive: true });
    await writeFile(join(ASSETS, 'capacitor.config.json'), `${JSON.stringify(CONFIG, null, 2)}\n`, 'utf8');
  }

  console.log('\nPaquet prêt dans dist/android/');
  console.log(`  ${fichiers} fichiers, ${(octets / 1e6).toFixed(1)} Mo`);
  console.log(`  voix       : ${voix?.join(', ') ?? 'aucune'}`);
  console.log(`  relais     : ${relais}`);
  console.log(`  retiré     : ${THEMES_RETIRES.map((t) => t.id).join(', ')} (${retirees} questions)`);
  console.log(`  projet     : ${pose ? 'paquet posé dans android/' : 'android/ est absent'}\n`);
}

// Importable par les tests sans lancer de build.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  batir().catch((erreur) => {
    console.error(`\nÉchec : ${erreur.message}\n`);
    process.exit(1);
  });
}
