// Assemble ce que l'application native embarque.
//
//   node scripts/build-ios.mjs [--relais=https://…]
//
// Capacitor sert un dossier depuis le paquet de l'application : sa racine doit
// être le quiz, et rien d'autre. `web/` porte aussi la page d'accueil du site,
// qui n'a aucune raison de voyager dans le paquet.
//
// Quatre différences assumées avec la version web :
//
//  - le relais est nommé en dur. Sur le web, l'appli et l'API viennent du même
//    serveur ; dans l'application, la page vit sur `capacitor://localhost`, où
//    il n'y a aucune API.
//  - pas de service worker. Tout est déjà dans le paquet, et un cache qui
//    doublerait le paquet ne pourrait que servir une version périmée.
//  - pas de réglage « adresse du relais ». Utile en développement, c'est dans
//    une application publiée un bouton pour tout casser.
//  - pas de « J'ai un code ». Apple interdit qu'une application débloque du
//    contenu payant autrement que par l'achat intégré (règle 3.1.1). Un code
//    se saisit sur le site, et le compte apporte le pack dans l'application.

import { join } from 'node:path';

import { RACINE, poids } from './paquet-quiz.mjs';
import { assemblerLePaquetNatif, relais } from './paquet-natif.mjs';
import { poserLIconeIOS } from './icones-ios.mjs';

const SORTIE = join(RACINE, 'dist', 'ios');

async function batir() {
  const voixEmbarquees = await assemblerLePaquetNatif(SORTIE);

  const { octets, fichiers } = await poids(SORTIE);
  const audio = await poids(join(SORTIE, 'audio'));

  // L'icône, reposée à chaque build : `cap sync` ne la touche pas, et le
  // catalogue d'Xcode retomberait sur le carré gris du gabarit de Capacitor.
  const icone = await poserLIconeIOS(RACINE);

  console.log(`\nPaquet prêt dans dist/ios/`);
  console.log(`  ${fichiers} fichiers, ${(octets / 1e6).toFixed(1)} Mo`);
  console.log(`  dont audio : ${audio.fichiers} clips, ${(audio.octets / 1e6).toFixed(1)} Mo`);
  console.log(`  voix       : ${voixEmbarquees?.join(', ') ?? 'aucune'}  (--voix=toutes pour toutes les embarquer)`);
  console.log(`  relais     : ${relais}`);
  console.log(`  icône      : ${icone.message}`);
  console.log('\nEnsuite, sur un Mac :  npm run ios:sync && npm run ios:open\n');
}

batir().catch((erreur) => {
  console.error(`\nÉchec : ${erreur.message}\n`);
  process.exit(1);
});
