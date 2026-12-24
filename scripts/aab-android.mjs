// Compile l'application Android.
//
//   npm run android:essai     un APK de test, à installer sur un téléphone
//   npm run android:aab       l'AAB signé, celui qu'on dépose sur Google Play
//
// Tout ce que ce script vérifie avant de compiler échouerait sinon en silence :
// un paquet iPhone à la place du nôtre, une clé absente, un Java trop ancien.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { RACINE } from './paquet-quiz.mjs';

const essai = process.argv.includes('--essai');
const ANDROID = join(RACINE, 'android');
const OUTILS = join(homedir(), 'Library', 'Android');
const CLE = process.env.QUIZ_CLE_FICHIER
  ?? join(homedir(), 'Cles-Android', 'quizentreamis-televersement.jks');
const ALIAS = 'televersement';
const TROUSSEAU = 'quizentreamis-cle-android';

function arreter(message) {
  console.error(`\nÉchec : ${message}\n`);
  process.exit(1);
}

const page = join(ANDROID, 'app/src/main/assets/public/index.html');
if (!existsSync(page)) arreter('le paquet web n’est pas posé. Lance « npm run android:sync ».');
if (!readFileSync(page, 'utf8').includes('QUIZ_PAQUET = "android"')) {
  arreter('android/ contient le paquet iPhone (un « cap sync » ?). Lance « npm run android:sync ».');
}

const env = { ...process.env };
const jdk = join(OUTILS, 'jdk-21/Contents/Home');
if (existsSync(jdk)) env.JAVA_HOME = jdk;
if (!env.ANDROID_HOME && existsSync(join(OUTILS, 'sdk'))) env.ANDROID_HOME = join(OUTILS, 'sdk');

if (!essai) {
  if (!existsSync(CLE)) arreter(`la clé de signature est absente (${CLE}).\nLance d’abord « npm run android:cle ».`);
  env.QUIZ_CLE_FICHIER = CLE;
  env.QUIZ_CLE_ALIAS ??= ALIAS;
  if (!env.QUIZ_CLE_MOTDEPASSE) {
    try {
      env.QUIZ_CLE_MOTDEPASSE = execFileSync('security',
        ['find-generic-password', '-s', TROUSSEAU, '-w'], { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString().trim();
    } catch {
      arreter('le mot de passe de la clé n’est pas dans le trousseau du Mac.');
    }
  }
}

const tache = essai ? ':app:assembleDebug' : ':app:bundleRelease';
const fait = spawnSync('./gradlew', [tache, '--console=plain', '-q'], { cwd: ANDROID, env, stdio: 'inherit' });
if (fait.status !== 0) arreter('la compilation Android a échoué (voir ci-dessus).');

const sortie = join(ANDROID, essai
  ? 'app/build/outputs/apk/debug/app-debug.apk'
  : 'app/build/outputs/bundle/release/app-release.aab');

if (!essai) {
  const jarsigner = join(env.JAVA_HOME ?? '', 'bin/jarsigner');
  const lu = spawnSync(existsSync(jarsigner) ? jarsigner : 'jarsigner', ['-verify', sortie]);
  if (!String(lu.stdout).includes('jar verified')) arreter('l’AAB n’est pas signé.');
}
console.log(`\n${essai ? 'APK de test' : 'AAB signé'} : ${sortie}  (${(statSync(sortie).size / 1e6).toFixed(1)} Mo)\n`);
