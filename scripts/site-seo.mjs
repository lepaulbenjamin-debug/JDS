// Ce que le site publie pour être trouvé : une page par thème, le sitemap, et
// les chiffres de la page d'accueil.
//
// Tout est tiré de la banque de questions au moment du build, et c'est le
// point. La page d'accueil annonçait « 409 questions, 19 thèmes » trois mois
// après que la banque en comptait 448 sur 20 : un chiffre écrit à la main est
// faux dès la mise à jour suivante, et personne ne pense à le corriger.
//
// Les pages de thème répondent à ce que les gens cherchent vraiment — « quiz
// Harry Potter », « quiz Disney », « quiz télé-réalité » — et qu'une page
// d'accueil unique ne peut pas viser toute seule. Chacune montre trois vraies
// questions, réponse cachée sous un clic : assez pour donner envie et pour que
// la page ait un contenu propre, pas assez pour éventer le thème.

import { lesArticles } from '../lib/packs.js';
import { VENDEUR } from '../lib/vendeur.js';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { QUESTIONS, THEMES } from '../web/quiz/js/questions.js';
import { entierEnLettres } from './nombres.mjs';
import { QUESTIONS_DU_SITE, compterDuSite } from './questions-du-site.mjs';

export const SITE_URL = 'https://www.quizentreamis.fr';

/**
 * Le visage de chaque thème dans les recherches : son adresse, le nom sous
 * lequel on le cherche, et deux phrases pour le présenter.
 *
 * L'adresse suit la recherche, pas l'identifiant interne : on tape « quiz
 * cuisine », pas « quiz bouffe ». Une fois publiée, une adresse ne change plus
 * — Google aurait à tout réapprendre.
 */
export const PAGES_DE_THEMES = {
  noel: {
    adresse: 'quiz-noel', titre: 'Noël',
    intro: 'Des balais cachés, une carpe dans la baignoire et un chat géant qui juge vos vêtements : un quiz de Noël drôle et facile, à jouer en famille entre le fromage et la bûche.',
  },
  // Une page écrite à la main, jouable sur place, avec ses sources : elle est
  // dans `web/site/quiz-cosmique/`, et le build ne doit pas l'écraser.
  cosmique: { adresse: 'quiz-cosmique', titre: 'Sylvain Durif', surMesure: true },
  culture: {
    adresse: 'quiz-culture-generale', titre: 'culture générale',
    intro: 'Le thème fourre-tout, et le plus disputé de la soirée : un peu de tout, juste assez difficile pour que chacun ait sa chance.',
  },
  musique: {
    adresse: 'quiz-musique', titre: 'musique',
    intro: 'Des tubes, des artistes, des anecdotes de studio. De quoi départager ceux qui chantent tout et ceux qui ne retiennent que les refrains.',
  },
  cinema: {
    adresse: 'quiz-cinema-series', titre: 'cinéma et séries',
    intro: 'Répliques cultes, acteurs, coulisses de tournage et séries qu’on a toutes vues d’une traite.',
  },
  annees2000: {
    adresse: 'quiz-annees-2000', titre: 'années 2000',
    intro: 'Téléphones à clapet, émissions cultes et tubes de l’été : un retour dans la décennie qui a vu naître tout ce qu’on utilise aujourd’hui.',
  },
  bouffe: {
    adresse: 'quiz-cuisine', titre: 'cuisine et gastronomie',
    intro: 'Plats régionaux, origines des recettes et produits du quotidien. Le thème qui donne faim et qui fait débattre.',
  },
  insolite: {
    adresse: 'quiz-insolite', titre: 'insolite',
    intro: 'Des faits vrais qui ont l’air faux. On y apprend les choses qu’on raconte ensuite pendant des semaines.',
  },
  sport: {
    adresse: 'quiz-sport', titre: 'sport',
    intro: 'Records, grandes compétitions et règles qu’on croit connaître. Pour les sportifs et pour ceux qui regardent depuis le canapé.',
  },
  monde: {
    adresse: 'quiz-geographie', titre: 'géographie',
    intro: 'Capitales, frontières, fleuves et curiosités du globe : un tour du monde sans quitter la table.',
  },
  marques: {
    adresse: 'quiz-marques-pubs', titre: 'marques et pubs',
    intro: 'Slogans, logos et histoires de marques qu’on connaît sans le savoir. Toutes ces années de publicité vont enfin servir.',
  },
  mots: {
    adresse: 'quiz-expressions-francaises', titre: 'mots et expressions',
    intro: 'D’où viennent nos expressions, que veulent vraiment dire certains mots : un quiz pour les amoureux de la langue française.',
  },
  disney: {
    adresse: 'quiz-disney', titre: 'Disney et Pixar',
    intro: 'Les personnages, les objets et les détails des dessins animés qu’on a vus cent fois. Les fans d’enfance comme les parents s’y retrouvent.',
  },
  regions: {
    adresse: 'quiz-regions-de-france', titre: 'régions de France',
    intro: 'Spécialités, villes, patrimoine et accents : la France région par région, avec son lot de chauvinisme assumé.',
  },
  nature: {
    adresse: 'quiz-nature', titre: 'nature et animaux',
    intro: 'Animaux étonnants, plantes et phénomènes naturels. Le thème où l’on découvre que la réalité dépasse souvent la fiction.',
  },
  histoire: {
    adresse: 'quiz-histoire', titre: 'histoire',
    intro: 'Grands événements, personnages et dates qui ont compté. Un quiz d’histoire qui se joue comme une soirée, pas comme un contrôle.',
  },
  fake: {
    adresse: 'quiz-vrai-ou-faux', titre: 'vrai ou faux',
    intro: 'Fake news ou pas ? Des affirmations surprenantes, à démêler avant les autres. Plus difficile qu’il n’y paraît.',
  },
  potter: {
    adresse: 'quiz-harry-potter', titre: 'Harry Potter',
    intro: 'Sortilèges, personnages, Poudlard et ses secrets : un quiz pour les sorciers, et une épreuve pour les Moldus.',
  },
  pokemon: {
    adresse: 'quiz-pokemon', titre: 'Pokémon',
    intro: 'Types, évolutions, jeux et dessin animé : de quoi départager les dresseurs de la première génération et ceux d’aujourd’hui.',
  },
  crimes: {
    adresse: 'quiz-serial-killers', titre: 'serial killers et affaires criminelles',
    intro: 'Les grandes affaires criminelles qui ont marqué l’histoire et les documentaires. Pour les amateurs de true crime.',
  },
  geopolitique: {
    adresse: 'quiz-geopolitique', titre: 'géopolitique',
    intro: 'Pays, institutions, alliances et conflits : un quiz pour ceux qui lisent les pages internationales.',
  },
  telerealite: {
    adresse: 'quiz-tele-realite', titre: 'télé-réalité',
    intro: 'Les émissions, les candidats et les moments cultes de la télé-réalité. Personne ne regarde, et pourtant tout le monde sait.',
  },
};

const echapper = (texte) => String(texte ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const majuscule = (texte) => texte[0].toUpperCase() + texte.slice(1);

/** Les questions du jeu de base — jamais celles des packs, qui sont payantes. */
const questionsDeBase = () => QUESTIONS.filter((q) => !q.pack);

/** Le nombre de questions du jeu de base, et celui de ses thèmes. */
export function chiffres() {
  const base = questionsDeBase();
  const themes = THEMES.filter((t) => base.some((q) => q.theme === t.id));
  return { questions: base.length, themes: themes.length };
}

/**
 * Les trois questions montrées sur la page d'un thème. Toujours les mêmes d'un
 * build à l'autre — une page qui change de contenu à chaque déploiement se fait
 * mal indexer — et prises parmi les plus accessibles : une vitrine doit donner
 * envie, pas décourager.
 */
export function exemplesDuTheme(theme, combien = 3) {
  return questionsDeBase()
    .filter((q) => q.theme === theme && (q.type ?? 'qcm') === 'qcm' && Array.isArray(q.reponses))
    .sort((a, b) => (a.niveau ?? 2) - (b.niveau ?? 2) || a.id.localeCompare(b.id))
    .slice(0, combien);
}

/* --- Le gabarit ------------------------------------------------------------ */

const ENTETE = `<header class="entete">
  <div class="enveloppe">
    <a class="marque" href="/"><img src="/jouer/logo.svg" alt="Quiz entre amis" width="129" height="64"></a>
    <nav>
      <a class="lien-menu" href="/#comment">Comment ça marche</a>
      <a class="lien-menu" href="/#themes">Les thèmes</a>
      <a class="lien-compte" href="/jouer/?compte" title="Mon compte"><img src="/compte.svg" alt="Mon compte" width="28" height="28"></a>
      <a class="bouton bouton-primaire bouton-petit" href="/jouer/">Jouer</a>
    </nav>
  </div>
</header>`;

const PIED = `<footer>
  <div class="enveloppe">
    <span>© Quiz entre amis</span>
    <a href="/jouer/">Jouer</a>
    <a href="/assistance">Assistance</a>
    <a href="/confidentialite">Confidentialité</a>
    <a href="/conditions-de-vente">Conditions de vente</a>
    <a href="/mentions-legales">Mentions légales</a>
    <a href="/contact">Nous écrire</a>
    <span class="droite">Fait en France, pour les soirées qui s’éternisent.</span>
  </div>
</footer>`;

/** Les questions écrites pour la page, réponse sous le doigt. */
function questionsAPoser(contenu, nombre) {
  let rang = 0;
  const parties = contenu.parties.map(([titre, liste]) => `
      <h3 class="partie">${echapper(titre)}</h3>${liste.map(([question, reponse, note]) => `
      <details class="question">
        <summary>${rang += 1}. ${echapper(question)}</summary>
        <p><b>${echapper(reponse)}.</b> ${echapper(note)}</p>
      </details>`).join('')}`).join('');
  return `
  <section>
    <div class="enveloppe">
      <h2>${nombre} questions avec réponses, à poser tout de suite</h2>
      <p class="chapo">Touchez une question pour voir la réponse. Aucune n’est dans le jeu : vous pourrez y jouer ensuite sans rien connaître d’avance.</p>
      <p>${echapper(contenu.conseil)}</p>
${parties}
    </div>
  </section>
`;
}

function pageDuTheme(theme, page, autres) {
  const nombre = questionsDeBase().filter((q) => q.theme === theme.id).length;
  const url = `${SITE_URL}/${page.adresse}/`;
  const titreCourt = `Quiz ${page.titre}`;
  // Google coupe un titre vers 60 caractères et une description vers 155 : le
  // nom du site n'est donc pas répété au bout, et ce qui décide à cliquer passe
  // avant la présentation du thème.
  const contenu = QUESTIONS_DU_SITE[theme.id];
  const aPoser = contenu ? compterDuSite(contenu) : 0;
  const titre = contenu ? contenu.titre.replace('{n}', aPoser)
    : `${majuscule(titreCourt)} : ${nombre} questions à jouer entre amis`;
  const description = contenu
    ? `${contenu.accroche.replace('{n}', aPoser)} À lire, ou à jouer à plusieurs sur vos téléphones, gratuitement.`
    : `${nombre} questions à jouer à plusieurs, chacun sur son téléphone. Gratuit, sans inscription. ${page.intro}`;

  const exemples = exemplesDuTheme(theme.id).map((q, rang) => `
      <details class="question">
        <summary>${rang + 1}. ${echapper(q.texte)}</summary>
        <ul class="reponses-exemple">
          ${q.reponses.map((r) => `<li>${echapper(r)}</li>`).join('\n          ')}
        </ul>
        <p><b>Réponse : ${echapper(q.reponses[q.bonne])}.</b> ${echapper(q.note ?? '')}</p>
      </details>`).join('');

  const liens = autres
    .map(([t, p]) => `<li><a href="/${p.adresse}/">${echapper(majuscule(p.titre))}</a></li>`)
    .join('\n        ');

  const donnees = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Quiz entre amis', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: majuscule(titreCourt), item: url },
    ],
  };

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#8f0f36">

<title>${echapper(titre)}</title>
<meta name="description" content="${echapper(description)}">
<link rel="canonical" href="${url}">

<meta property="og:type" content="website">
<meta property="og:site_name" content="Quiz entre amis">
<meta property="og:locale" content="fr_FR">
<meta property="og:title" content="${echapper(titre)}">
<meta property="og:description" content="${echapper(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE_URL}/og.png">
<meta name="twitter:card" content="summary_large_image">

<link rel="icon" href="/jouer/icons/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/jouer/icons/favicon-96.png" type="image/png" sizes="96x96">
<link rel="apple-touch-icon" href="/jouer/icons/apple-touch-icon.png">
<link rel="preload" href="/jouer/polices/shrikhand.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/jouer/polices/outfit.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">

<script type="application/ld+json">
${JSON.stringify(donnees, null, 2)}
</script>
</head>

<body>

${ENTETE}

<main>
  <div class="hero hero-theme">
    <div class="enveloppe">
      <h1>${echapper(majuscule(titreCourt))}</h1>
      <p class="hero-sous">${echapper(page.intro)} ${nombre} questions, à jouer à plusieurs : chaque téléphone devient un pupitre, et l’appli pose les questions à voix haute.</p>
      <div class="hero-actions">
        <a class="bouton bouton-primaire" href="/jouer/?theme=${theme.id}">Jouer ce thème</a>
        <a class="bouton" href="/#comment">Comment ça marche</a>
      </div>
      <p class="hero-note">Gratuit, sans inscription et sans publicité.</p>
    </div>
    <div class="decor"><img src="/jouer/plateau.svg" alt="Quatre joueurs derrière leurs pupitres, chacun avec son buzzer et son score" width="1246" height="442"></div>
  </div>
  <div class="rampe"></div>

${contenu ? questionsAPoser(contenu, aPoser) : ''}
  <section>
    <div class="enveloppe">
      <h2>${contenu ? 'Trois questions tirées du jeu' : 'Trois questions pour s’échauffer'}</h2>
      <p class="chapo">Un avant-goût du thème. Touchez une question pour voir les propositions, la réponse et son explication.</p>
${exemples}
    </div>
  </section>

  <section class="sol-prune">
    <div class="enveloppe">
      <h2>Un ${echapper(`quiz ${page.titre}`)} qui se joue en soirée</h2>
      <div class="grille">
        <article class="carte">
          <h3>Chacun sur son téléphone</h3>
          <p>Une personne crée la partie, les autres tapent un code à quatre lettres. Jusqu’à seize joueurs, sans rien installer.</p>
        </article>
        <article class="carte">
          <h3>L’appli anime</h3>
          <p>Elle lit les questions à voix haute, compte les points à la seconde près et explique chaque réponse.</p>
        </article>
        <article class="carte">
          <h3>Des manches qui changent</h3>
          <p>QCM, estimations, classements, rafales de vrai ou faux et jokers pour renverser la partie.</p>
        </article>
      </div>
    </div>
  </section>

  <section class="sol-soleil">
    <div class="enveloppe">
      <h2>Les autres thèmes</h2>
      <p class="chapo">Mélangez-les dans la même partie, ou consacrez une soirée entière à un seul.</p>
      <ul class="themes">
        ${liens}
      </ul>
    </div>
  </section>

  <div class="fin">
   <div class="enveloppe">
    <div class="rappel">
      <h2>On joue ?</h2>
      <p style="color:var(--muted);max-width:46ch;margin:0 auto 22px">La partie s’ouvre réglée sur ce thème. Il ne reste qu’à faire tourner le code autour de la table.</p>
      <a class="bouton bouton-primaire" href="/jouer/?theme=${theme.id}">Lancer un ${echapper(`quiz ${page.titre}`)}</a>
      <div class="boutiques">
        <a href="https://apps.apple.com/fr/app/quiz-entre-amis/id6807132852" rel="noopener"><img src="/app-store.svg" alt="Télécharger dans l’App Store" width="152" height="48"></a>
        <a href="https://play.google.com/store/apps/details?id=fr.quizentreamis.app" rel="noopener"><img class="play" src="/google-play.png" alt="Disponible sur Google Play" width="162" height="63"></a>
      </div>
    </div>
   </div>
  </div>
</main>

${PIED}

</body>
</html>
`;
}

/** Le bouton reste caché tant que le serveur n'a pas dit que la vente est ouverte. */
const carteDuPack = ({ id, nom, emoji, resume, prix, offre, nombre, packs }) => `
        <article data-article="${echapper(id)}"${offre ? ' class="en-avant"' : ''}>
          <h2>${emoji} ${echapper(nom)}</h2>
          <p class="detail">${offre ? `${packs.length} packs, ` : ''}${nombre} questions, ${echapper(prix)}</p>
          <p class="resume-pack">${echapper(resume)}</p>
          <button class="bouton bouton-primaire" type="button" data-acheter="${echapper(id)}" hidden>Acheter ${echapper(prix)}</button>
          <p class="possede" hidden>✔ Dans ton compte</p>
        </article>`;

/* --- Ce que le build appelle ------------------------------------------------ */

/** Les thèmes qui ont une page, dans l'ordre du jeu. */
export function themesPublies() {
  const base = questionsDeBase();
  return THEMES
    .filter((t) => PAGES_DE_THEMES[t.id] && base.some((q) => q.theme === t.id))
    .map((t) => [t, PAGES_DE_THEMES[t.id]]);
}

/** Les adresses du site, pour le sitemap. */
export function adressesDuSite() {
  return [
    '/', '/jouer/',
    ...themesPublies().map(([, p]) => `/${p.adresse}/`),
    '/quiz-personnalise/', '/packs-de-questions/',
    '/assistance', '/contact', '/confidentialite', '/conditions-de-vente', '/mentions-legales',
  ];
}

export async function publierLeReferencement(sortie) {
  const publies = themesPublies();

  for (const [theme, page] of publies) {
    if (page.surMesure) continue;
    const autres = publies.filter(([t]) => t.id !== theme.id);
    await mkdir(join(sortie, page.adresse), { recursive: true });
    await writeFile(join(sortie, page.adresse, 'index.html'), pageDuTheme(theme, page, autres), 'utf8');
  }

  // La page d'accueil : ses chiffres, et la liste des thèmes devenue des liens.
  // Les valeurs écrites dans le fichier source ne servent qu'en développement.
  const { questions, themes } = chiffres();
  const valeurs = {
    questions: String(questions),
    'questions-lettres': entierEnLettres(questions),
    themes: String(themes),
    'themes-lettres': entierEnLettres(themes),
  };
  const remplir = (html) => html
    .replace(/(<([a-z]+)[^>]*\bdata-compte="([a-z-]+)"[^>]*>)[^<]*(<\/\2>)/g,
      (tout, ouverture, _balise, cle, fermeture) => (cle in valeurs ? `${ouverture}${valeurs[cle]}${fermeture}` : tout))
    // Les textes des données structurées et des balises meta ne peuvent pas
    // porter de balise : on y remplace des jetons simples.
    .replaceAll('{{questions}}', valeurs.questions).replaceAll('{{themes}}', valeurs.themes);

  // Les mentions du vendeur. Une valeur pas encore donnée reste « à compléter »,
  // bien visible : la vente, elle, ne s'ouvre pas tant qu'il en manque.
  for (const fichier of ['mentions-legales.html', 'conditions-de-vente.html']) {
    const chemin = join(sortie, fichier);
    const html = await readFile(chemin, 'utf8');
    await writeFile(chemin, html.replace(/<span data-vendeur="([a-z]+)">([^<]*)<\/span>/g,
      (_, champ, attente) => echapper(VENDEUR[champ] ?? attente)
        .replace(/\bwww\.[a-z.-]+[a-z]/g, (site) => `<a href="https://${site}" rel="noopener">${site}</a>`)), 'utf8');
  }

  // La page des packs : le catalogue, au prix que le serveur encaissera.
  const vitrine = join(sortie, 'packs-de-questions', 'index.html');
  const cartes = (await lesArticles()).map(carteDuPack).join('');
  await writeFile(vitrine, (await readFile(vitrine, 'utf8'))
    .replace(/(data-liste="packs">)[\s\S]*?(<\/div>)/, (_, debut, fin) => `${debut}${cartes}\n      ${fin}`), 'utf8');

  // Les autres pages qui citent les chiffres.
  for (const fichier of ['assistance.html']) {
    const chemin = join(sortie, fichier);
    await writeFile(chemin, remplir(await readFile(chemin, 'utf8')), 'utf8');
  }

  const accueil = join(sortie, 'index.html');
  let html = remplir(await readFile(accueil, 'utf8'));
  html = html.replace(/(<ul class="themes" data-liste="themes">)[\s\S]*?(<\/ul>)/,
    (_, ouverture, fermeture) => `${ouverture}\n        ${publies
      .map(([t, p]) => `<li><a href="/${p.adresse}/">${echapper(t.nom)}</a></li>`)
      .join('\n        ')}\n      ${fermeture}`);
  await writeFile(accueil, html, 'utf8');

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${adressesDuSite().map((a) => `  <url><loc>${SITE_URL}${a}</loc></url>`).join('\n')}
</urlset>
`;
  await writeFile(join(sortie, 'sitemap.xml'), sitemap, 'utf8');

  return { pages: publies.length, questions, themes };
}
