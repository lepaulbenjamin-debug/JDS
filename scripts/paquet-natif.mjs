// Ce que les deux applications natives ont en commun.
//
// `build-ios.mjs` et `build-android.mjs` partent du même quiz et lui retirent
// les mêmes choses : le service worker, le réglage du relais, les codes cadeau,
// les voix en trop. Une seule fabrique, pour la même raison que dans
// `paquet-quiz.mjs` : une divergence entre les deux serait silencieuse.

import { readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { assemblerLeQuiz, remplacer } from './paquet-quiz.mjs';

// L'adresse est GRAVÉE dans le paquet : une application déjà installée
// continuera de l'appeler, et le jour où elle ne répondrait plus, ces
// installations-là s'arrêteraient de fonctionner sans mise à jour. C'est donc un
// choix définitif, à faire avant la première soumission — d'où le domaine
// propre plutôt que le sous-domaine `.vercel.app`, qui dépend d'un hébergeur.
//
// `www` et non l'apex : `quizentreamis.fr` répond 308 vers `www`, et chaque
// battement de la partie — toutes les 450 ms sur la régie — passerait par cette
// redirection. Doublement de la latence sur le chemin le plus chaud du jeu, et
// un en-tête `Authorization` qui n'a aucune raison de survivre à un saut
// d'hôte. On vise donc l'hôte canonique, celui qui répond pour de bon.
const RELAIS_DEFAUT = 'https://www.quizentreamis.fr';
export const relais = (process.argv.find((a) => a.startsWith('--relais=')) ?? '')
  .split('=').slice(1).join('=') || RELAIS_DEFAUT;

/**
 * Une seule banque de voix dans le paquet, sauf demande contraire.
 *
 *   --voix=toutes        les embarquer toutes
 *   --voix=coral,cedar   celles-là
 *
 * Chaque voix pèse une soixantaine de mégaoctets. Les embarquer toutes double
 * le poids de l'application pour un réglage que personne n'ouvrira — et le
 * poids d'une application se paie deux fois : à la revue, et dans la décision
 * d'installer. Sur le web la question ne se pose pas, rien n'est téléchargé
 * avant d'être joué : c'est là que le choix reste entier.
 *
 * L'index est réécrit en conséquence : proposer une voix absente du paquet
 * rendrait l'animateur muet, sans rien signaler.
 */
async function taillerLesVoix(sortie) {
  const dossier = join(sortie, 'audio');
  let index;
  try {
    index = JSON.parse(await readFile(join(dossier, 'voix.json'), 'utf8'));
  } catch {
    return;                                   // pas de banque : rien à tailler
  }

  const demande = (process.argv.find((a) => a.startsWith('--voix=')) ?? '').split('=')[1];
  const garder = demande === 'toutes'
    ? index.voix.map((v) => v.id)
    : demande ? demande.split(',').map((v) => v.trim()).filter(Boolean)
      : [index.defaut].filter(Boolean);

  // Tous les dossiers, et pas seulement ceux de l'index : une banque en cours de
  // fabrication n'y figure pas, et finirait sinon dans le paquet sans servir.
  for (const entree of await readdir(dossier, { withFileTypes: true })) {
    if (entree.isDirectory() && !garder.includes(entree.name)) {
      await rm(join(dossier, entree.name), { recursive: true, force: true });
    }
  }

  const restantes = index.voix.filter((v) => garder.includes(v.id));
  await writeFile(join(dossier, 'voix.json'), `${JSON.stringify({
    defaut: garder.includes(index.defaut) ? index.defaut : restantes[0]?.id ?? null,
    voix: restantes,
  }, null, 2)}\n`, 'utf8');

  return restantes.map((v) => v.id);
}

/** Assemble le quiz pour une application. Rend les voix embarquées. */
export async function assemblerLePaquetNatif(sortie) {
  // Le quiz seul, à la racine, avec ses modules communs : la même fabrique que
  // pour le site.
  await assemblerLeQuiz(sortie);

  // Le service worker n'a plus lieu d'être : tout est dans le paquet.
  await rm(join(sortie, 'sw.js'), { force: true });

  const voixEmbarquees = await taillerLesVoix(sortie);

  let page = await readFile(join(sortie, 'index.html'), 'utf8');

  // Le relais, inscrit avant le premier script qui pourrait l'interroger.
  page = page.replace(
    '<script type="module" src="js/app.js"></script>',
    `<script>window.QUIZ_RELAIS = ${JSON.stringify(relais)};</script>\n`
    + '  <script type="module" src="js/app.js"></script>',
  );

  // Le réglage « adresse du relais » : le bloc entier, pas seulement le champ.
  const debut = page.indexOf('<details class="reglage-avance">\n      <summary>Le relais');
  if (debut !== -1) {
    const fin = page.indexOf('</details>', debut) + '</details>'.length;
    page = page.slice(0, debut) + page.slice(fin);
  }

  // Le champ des codes cadeau. Absent, le build s'arrête : un bloc renommé qui
  // repasserait dans le paquet ne se verrait qu'au refus d'Apple.
  const code = page.indexOf('<details id="bloc-code"');
  if (code === -1) throw new Error('le bloc « J’ai un code » est introuvable dans index.html');
  page = page.slice(0, code) + page.slice(page.indexOf('</details>', code) + '</details>'.length);

  // Le lien vers la boutique du site, pour la même raison : Apple et Google
  // refusent qu'une application envoie payer ailleurs.
  const lien = page.indexOf('<p id="lien-boutique"');
  if (lien === -1) throw new Error('le lien vers la boutique est introuvable dans index.html');
  page = page.slice(0, lien) + page.slice(page.indexOf('</p>', lien) + '</p>'.length);

  await writeFile(join(sortie, 'index.html'), page, 'utf8');

  // Le service worker est référencé depuis l'appli : sans ce retrait, elle
  // tenterait d'enregistrer un fichier absent à chaque lancement.
  await remplacer(join(sortie, 'js', 'app.js'), [
    ["if ('serviceWorker' in navigator) {", 'if (false) {'],
  ]);

  return voixEmbarquees;
}
