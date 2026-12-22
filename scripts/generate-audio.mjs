// Fabrique les enregistrements de l'animateur.
//
//   node scripts/generate-audio.mjs --blanc            # clips muets, pour tester la chaîne
//   OPENAI_API_KEY=sk-... node scripts/generate-audio.mjs --voix=onyx
//   ELEVENLABS_API_KEY=... node scripts/generate-audio.mjs --voix=troy
//   node scripts/generate-audio.mjs --mesurer          # remesure les durées des clips déjà là
//
// Pourquoi pré-générer plutôt que lire en direct : `speechSynthesis` ne donne
// accès qu'aux voix installées sur l'appareil, et un Mac, un iPhone et un
// Android n'ont pas le même catalogue. Aucun réglage ne permet de garantir la
// même voix à toute la table. La banque de questions étant connue à l'avance,
// on fabrique les fichiers une fois : même voix partout, aucune latence,
// hors-ligne, et rien à payer à chaque partie.
//
// Trois clips par question — l'énoncé, la bonne réponse, l'explication — plus
// les répliques de l'animateur, qui ne contiennent jamais de prénom : un
// fichier pré-généré ne peut pas dire « Ana ». Les prénoms restent à l'écran.
//
// Le résultat va dans `web/quiz/audio/`, avec un manifeste que l'appli lit au
// démarrage. Sans ce dossier, l'appli retombe sur la synthèse du navigateur.

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { QUESTIONS, nomDuTheme } from '../web/quiz/js/questions.js';
import { dureeMp3 } from './duree-mp3.mjs';
import { typeDeManche } from '../web/quiz/js/manches/index.js';
import { inventaireDesParoles } from '../web/quiz/js/emcee.js';
import { direLesNombres } from './nombres.mjs';
// Le dossier `packs/` ne contient pas que des packs : l'exclusion vient de là,
// pour qu'on ne tente pas de faire lire une offre groupée à l'animateur.
import { estUnFichierDePack } from '../lib/packs.js';

const BANQUES = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'quiz', 'audio');

// Une banque par voix, et un index qui les liste.
//
// Tout vivait à plat sous `audio/`, ce qui allait tant qu'il n'y avait qu'une
// voix : générer la suivante écrasait la précédente. Or une banque déjà payée
// et déjà écoutée est ce qui permet d'offrir le choix — la jeter pour en
// fabriquer une autre revient à décider qu'il n'y aura jamais de choix.
//
// Le dossier porte l'identifiant court de la voix (`coral`, `cedar`) et non son
// nom d'affichage : c'est lui qui se retrouve dans des URL.
const dossierDe = (voix) => join(BANQUES, voix);
// Les packs vivent hors de `web/` : leur audio aussi.
const PACKS = join(dirname(fileURLToPath(import.meta.url)), '..', 'packs');
const INDEX = join(BANQUES, 'voix.json');

/* --- Ce qu'il y a à dire -------------------------------------------------- */

/**
 * L'inventaire complet. Un identifiant stable par clip : c'est lui que l'appli
 * demande, et il ne doit jamais changer une fois les fichiers distribués.
 */
/**
 * Les trois clips d'une question : l'énoncé, la bonne réponse, l'explication.
 *
 * La même fabrique sert la banque de base et les packs. Elle DOIT être la même :
 * une question achetée qui sonnerait autrement qu'une question gratuite ferait
 * entendre la couture au milieu de la soirée.
 */
function clipsDeQuestion(entree) {
  const type = typeDeManche(entree.type);
  // On prépare sans mélanger : la solution ne dépend pas de l'ordre dans
  // lequel une partie donnée affichera les réponses.
  const manche = type.preparer(entree, (liste) => liste);
  const clips = [{ id: `question/${entree.id}`, texte: entree.texte }];

  // Un TTMC n'a pas de réponse commune : dix corrections différentes tournent
  // en même temps, et chacune s'affiche sur son propre écran. L'animateur
  // annonce la carte, puis se tait.
  if (!type.solutionTexte(manche)) return clips;

  clips.push({
    id: `reponse/${entree.id}`,
    texte: {
      rafale: () => type.solutionTexte(manche),
      // Vingt titres valables : « la bonne réponse » n'a pas de sens ici.
      mix: () => `Il y avait par exemple : ${type.solutionTexte(manche)}.`,
    }[type.id]?.() ?? `La bonne réponse était : ${type.solutionTexte(manche)}.`,
    // Une liste de titres, pas une phrase : 99 Luftballons, 9 to 5, 19-2000.
    // Ces chiffres-là font partie du nom et se disent tels quels.
    titres: type.id === 'mix',
  });
  if (entree.note) clips.push({ id: `note/${entree.id}`, texte: entree.note });
  return clips;
}

/**
 * Les chiffres partent en lettres au modèle, jamais à l'écran : c'est la seule
 * façon qu'il lise « 1665 marches » comme une quantité et non comme une année.
 * La banque, elle, continue d'écrire 1665.
 */
function pourLeModele(clips) {
  return clips.map((clip) => {
    if (clip.titres) return clip;
    // Une phrase qui commence par un nombre repart en minuscule une fois le
    // nombre écrit en lettres (« 7ᵉ question » → « septième question »). Sans
    // effet sur la prononciation, mais l'inventaire est ce qu'on relit pour
    // vérifier ce qui part au modèle : autant qu'il se lise.
    const texte = direLesNombres(clip.texte);
    return { ...clip, texte: texte.charAt(0).toUpperCase() + texte.slice(1) };
  });
}

export function inventaire() {
  return pourLeModele([
    ...inventaireDesParoles(),
    ...QUESTIONS.flatMap(clipsDeQuestion),
  ]);
}

/**
 * L'inventaire d'un pack : ses questions, et rien d'autre.
 *
 * Pas de répliques d'animateur ici. Elles sont les mêmes pour tout le monde et
 * vivent déjà dans la banque gratuite : les redonner à chaque pack ferait payer
 * deux fois la même phrase, et surtout tripler le poids de ce qui transite.
 */
export async function inventaireDuPack(fichier) {
  const pack = JSON.parse(await readFile(fichier, 'utf8'));
  return { pack, clips: pourLeModele(pack.questions.flatMap(clipsDeQuestion)) };
}

/* --- Fournisseurs --------------------------------------------------------- */

/**
 * Un clip muet mais valide, de durée plausible. Il ne sert pas à jouer : il
 * sert à vérifier que le manifeste, le préchargement, l'enchaînement et le
 * repli fonctionnent, sans dépenser un centime ni attendre une clé.
 */
function fournisseurBlanc() {
  // En-tête WAV minimal, PCM 8 kHz mono : la façon la plus courte d'obtenir un
  // fichier audio que tous les navigateurs acceptent.
  const silence = (secondes) => {
    const taux = 8000;
    const echantillons = Math.round(taux * secondes);
    const donnees = Buffer.alloc(echantillons * 2);
    const entete = Buffer.alloc(44);
    entete.write('RIFF', 0);
    entete.writeUInt32LE(36 + donnees.length, 4);
    entete.write('WAVE', 8);
    entete.write('fmt ', 12);
    entete.writeUInt32LE(16, 16);
    entete.writeUInt16LE(1, 20);
    entete.writeUInt16LE(1, 22);
    entete.writeUInt32LE(taux, 24);
    entete.writeUInt32LE(taux * 2, 28);
    entete.writeUInt16LE(2, 32);
    entete.writeUInt16LE(16, 34);
    entete.write('data', 36);
    entete.writeUInt32LE(donnees.length, 40);
    return Buffer.concat([entete, donnees]);
  };

  return {
    nom: 'silence (essai à blanc)',
    id: 'blanc',
    extension: 'wav',
    async rendre(texte) {
      // Débit de lecture réaliste, pour que les durées du manifeste aient un
      // sens quand on règle le rythme des manches.
      const secondes = Math.max(1, texte.length / 14);
      return { donnees: silence(secondes), secondes: Number(secondes.toFixed(2)) };
    },
  };
}

/**
 * La direction d'acteur, par animateur.
 *
 * Le modèle suit une consigne de jeu bien plus qu'il ne suit le nom de sa voix :
 * les trois premières voix essayées ont été jugées plates, et c'est la consigne
 * qui l'était — elle demandait « chaleureux et posé ». Elles ont repris vie avec
 * celle-ci. C'est aussi ce qui donne enfin une VOIX propre à chaque animateur :
 * jusqu'ici ils ne différaient que par leur texte écrit.
 */
const DIRECTIONS = {
  defaut: 'Tu animes un quiz de soirée entre amis, et tu es ravi d’être là. '
    + 'Énergie haute, sourire audible, débit vif et rebondissant. Tu marques les '
    + 'ponctuations, tu relances en fin de phrase pour tenir l’attention. '
    + 'Surtout, jamais monocorde : c’est une fête, pas un journal télévisé.',

  chambreur: 'Tu chambres la table, avec le sourire. Ton railleur et complice, '
    + 'tu marques un court silence avant la pique puis tu la lâches sans forcer, '
    + 'l’air de rien. Jamais méchant : c’est de la taquinerie entre amis, pas du mépris.',

  pincesansrire: 'Tu animes avec un flegme absolu. Débit lent et posé, aucune '
    + 'emphase, comme si rien ne pouvait te surprendre. C’est le décalage entre '
    + 'ton calme et l’agitation de la table qui fait l’effet.',

  // Le même registre que le chambreur, monté d'un cran. La direction insiste sur
  // l'amusement audible : lues à froid, ces répliques deviendraient blessantes,
  // alors que dites avec le sourire elles restent une vanne entre amis.
  clasheur: 'Tu démolis la table, et ça t’amuse énormément. Ton mordant, '
    + 'assumé, énergique. Tu balances la vanne franchement, sans la mâcher, mais '
    + 'le sourire s’entend toujours derrière : c’est un ami qui charrie fort, pas '
    + 'quelqu’un qui méprise. Appuie les chutes, savoure-les.',
};

/**
 * Les clips d'un animateur portent son nom : `emcee/<persona>/<clé>/<n>`.
 *
 * Exporté pour `echantillons-voix.mjs` : comparer deux voix sur une autre
 * consigne que celle de production ne dirait rien de la banque qu'on
 * fabriquerait ensuite — c'est la consigne qui domine le rendu, pas le nom de
 * la voix.
 */
export function directionDe(id) {
  const persona = id.startsWith('emcee/') ? id.split('/')[1] : null;
  return DIRECTIONS[persona] ?? DIRECTIONS.defaut;
}

function fournisseurOpenAI(voixDemandee) {
  const cle = process.env.OPENAI_API_KEY;
  if (!cle) {
    throw new Error('OPENAI_API_KEY n’est pas définie (ou passez --blanc pour un essai).');
  }
  const voix = voixDemandee ?? 'coral';
  const modele = process.env.OPENAI_TTS_MODEL ?? 'gpt-4o-mini-tts';

  return {
    nom: `OpenAI TTS — ${voix}`,
    id: voix,
    extension: 'mp3',
    // Entre dans l'empreinte : changer de voix, de modèle ou de direction doit
    // tout refaire, sans quoi la banque finirait à deux voix.
    signature: (id) => `${modele}|${voix}|${directionDe(id)}`,

    /**
     * Un clip, avec quelques réessais.
     *
     * Sept cents requêtes de suite, ça casse : une connexion coupée, un 429,
     * un 500 passager. Sans réessai, la panne d'UNE requête arrêtait toute la
     * campagne — et comme c'est arrivé au clip 180, ça se paie en minutes et
     * en centimes à chaque fois.
     *
     * On ne réessaie pas un 4xx qui n'est pas un 429 : une voix inconnue ou une
     * clé refusée ne s'arrangeront pas en attendant, et insister sept cents fois
     * sur la même erreur est la pire façon de la signaler.
     */
    async rendre(texte, id, essais = 4) {
      for (let essai = 1; ; essai += 1) {
        try {
          const res = await fetch('https://api.openai.com/v1/audio/speech', {
            method: 'POST',
            headers: { authorization: `Bearer ${cle}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              model: modele,
              voice: voix,
              input: texte,
              response_format: 'mp3',
              instructions: directionDe(id),
            }),
          });
          if (!res.ok) {
            const detail = `TTS ${res.status} : ${(await res.text()).slice(0, 200)}`;
            const passager = res.status === 429 || res.status >= 500;
            if (!passager || essai >= essais) throw new Error(detail);
            throw Object.assign(new Error(detail), { passager: true });
          }
          const donnees = Buffer.from(await res.arrayBuffer());
          // La durée MESURÉE, et plus une estimation à la longueur du texte : elle
          // règle la lecture, la révélation et l'annonce, et l'estimation se
          // trompait de trente pour cent. Voir `duree-mp3.mjs`.
          const mesuree = dureeMp3(donnees);
          return {
            donnees,
            secondes: Number((mesuree || Math.max(1, texte.length / 14)).toFixed(2)),
          };
        } catch (erreur) {
          // Une coupure réseau n'a pas de statut : `fetch` lève, et c'est tout
          // ce qu'on sait. On la traite comme passagère, faute de mieux.
          const reseau = !Object.hasOwn(erreur, 'passager') && erreur.name === 'TypeError';
          if (essai >= essais || (!erreur.passager && !reseau)) throw erreur;
          await new Promise((ok) => setTimeout(ok, 500 * 2 ** essai));
        }
      }
    },
  };
}

/**
 * Les voix ElevenLabs du jeu, par nom de banque.
 *
 * Le nom court (`troy`) est ce qui se retrouve dans les dossiers et les URL ;
 * l'identifiant ElevenLabs n'en sort pas. Une voix de la bibliothèque doit être
 * AJOUTÉE au compte avant de servir par l'API — c'est fait une fois, à la main.
 */
export const VOIX_ELEVENLABS = {
  // « Cartoon Hero » : retenue à l'écoute, parmi douze voix françaises, comme
  // la plus « animateur de soirée ».
  // Le modèle est fixé avec la voix, et non laissé à la ligne de commande : il
  // entre dans l'empreinte, et une relance sur un autre modèle referait toute la
  // banque — ou pire, la finirait dans un autre grain. « Turbo » a été retenu à
  // l'écoute contre eleven_v4 : à peine moins fin, deux fois moins cher.
  troy: { voiceId: '4TfTGcPwoefWe878B0rm', nom: 'Troy', modele: 'eleven_v4_turbo' },
};

/**
 * Le jeu d'acteur, par animateur, en réglages ElevenLabs.
 *
 * ElevenLabs ne prend pas de consigne écrite comme OpenAI : la direction passe
 * par la stabilité (bas = plus de relief, plus de variations d'une prise à
 * l'autre) et le style (l'exagération du caractère de la voix). Les mêmes
 * intentions que `DIRECTIONS`, traduites en curseurs.
 */
const REGLAGES_ELEVENLABS = {
  defaut: { stability: 0.4, similarity_boost: 0.75, style: 0.45, speed: 1.05 },
  chambreur: { stability: 0.35, similarity_boost: 0.75, style: 0.6, speed: 1.0 },
  pincesansrire: { stability: 0.75, similarity_boost: 0.75, style: 0.1, speed: 0.95 },
  clasheur: { stability: 0.3, similarity_boost: 0.75, style: 0.7, speed: 1.05 },
};

export function reglagesDe(id) {
  const persona = id.startsWith('emcee/') ? id.split('/')[1] : null;
  return REGLAGES_ELEVENLABS[persona] ?? REGLAGES_ELEVENLABS.defaut;
}

/**
 * Une graine par clip, tirée de son identifiant : refaire un clip dont le texte
 * n'a pas bougé donne la même prise, au lieu d'en tirer une nouvelle au hasard.
 */
const graineDe = (id) => createHash('sha1').update(id).digest().readUInt32BE(0);

/**
 * Ce qui, avec le texte, fait l'empreinte d'un clip — pour n'importe quelle
 * banque, d'après son seul nom. Les tests s'en servent pour vérifier qu'aucun
 * clip ne lit un texte périmé, sans clé d'API : recopier la formule dans le
 * test l'avait figée sur OpenAI, et toute la banque de Troy y passait pour
 * périmée.
 */
export function signatureDeLaBanque(banque, id) {
  const voix = VOIX_ELEVENLABS[banque];
  if (voix) {
    const modele = process.env.ELEVENLABS_MODEL ?? voix.modele ?? 'eleven_v4';
    return `elevenlabs|${modele}|${voix.voiceId}|${JSON.stringify(reglagesDe(id))}`;
  }
  return `${process.env.OPENAI_TTS_MODEL ?? 'gpt-4o-mini-tts'}|${banque}|${directionDe(id)}`;
}

export function fournisseurElevenLabs(nomCourt, options = {}) {
  const voix = VOIX_ELEVENLABS[nomCourt];
  if (!voix) throw new Error(`Voix ElevenLabs inconnue : ${nomCourt}`);
  const modele = options.modele ?? process.env.ELEVENLABS_MODEL ?? voix.modele ?? 'eleven_v4';
  // Un plafond en caractères pour la campagne (ELEVENLABS_BUDGET) : garder de
  // quoi faire des essais d'ici le renouvellement, plutôt que tout brûler.
  const budget = Number(options.budget ?? process.env.ELEVENLABS_BUDGET ?? Infinity);
  let depenses = 0;
  const cle = process.env.ELEVENLABS_API_KEY;
  if (!cle) {
    throw new Error('ELEVENLABS_API_KEY n’est pas définie (ou passez --blanc pour un essai).');
  }

  return {
    nom: `ElevenLabs — ${voix.nom}`,
    id: nomCourt,
    extension: 'mp3',
    // Le forfait Starter accepte trois requêtes simultanées sur les modèles
    // haute qualité : au-delà, ce ne sont que des 429 à réessayer.
    enVol: Number(process.env.ELEVENLABS_EN_VOL ?? 3),
    signature: (id) => `elevenlabs|${modele}|${voix.voiceId}|${JSON.stringify(reglagesDe(id))}`,

    async rendre(texte, id, essais = 5) {
      if (depenses + texte.length > budget) {
        throw new Error(`Plafond de ${budget} caractères atteint pour cette campagne. `
          + 'Relancer la même commande reprendra là où ça s’est arrêté.');
      }
      depenses += texte.length;
      for (let essai = 1; ; essai += 1) {
        try {
          const res = await fetch(
            `https://api.elevenlabs.io/v1/text-to-speech/${voix.voiceId}?output_format=mp3_44100_128`,
            {
              method: 'POST',
              headers: { 'xi-api-key': cle, 'content-type': 'application/json' },
              body: JSON.stringify({
                text: texte,
                model_id: modele,
                language_code: 'fr',
                voice_settings: reglagesDe(id),
                seed: graineDe(id),
              }),
            },
          );
          if (!res.ok) {
            const corps = await res.text();
            const code = (() => { try { return JSON.parse(corps).detail?.code; } catch { return null; } })();
            // Plus de crédits : rien à réessayer avant le renouvellement. Le
            // manifeste est enregistré, la relance du mois suivant reprendra là.
            if (res.status === 402 || code === 'insufficient_credits' || code === 'quota_exceeded') {
              throw new Error('ElevenLabs : crédits du mois épuisés. Relancer la même commande '
                + 'après le renouvellement reprendra là où ça s’est arrêté.');
            }
            const detail = `ElevenLabs ${res.status}${code ? ` (${code})` : ''} : ${corps.slice(0, 200)}`;
            const passager = res.status === 429 || res.status >= 500;
            if (!passager || essai >= essais) throw new Error(detail);
            throw Object.assign(new Error(detail), { passager: true });
          }
          const donnees = Buffer.from(await res.arrayBuffer());
          const mesuree = dureeMp3(donnees);
          return {
            donnees,
            secondes: Number((mesuree || Math.max(1, texte.length / 14)).toFixed(2)),
          };
        } catch (erreur) {
          const reseau = !Object.hasOwn(erreur, 'passager') && erreur.name === 'TypeError';
          if (essai >= essais || (!erreur.passager && !reseau)) throw erreur;
          await new Promise((ok) => setTimeout(ok, 1000 * 2 ** essai));
        }
      }
    },
  };
}

/* --- Génération ----------------------------------------------------------- */

/**
 * L'empreinte d'un texte, notée dans le manifeste à côté de sa durée.
 *
 * Sans elle, le cache ne regardait que l'existence du fichier — et reformuler
 * une question laissait l'animateur lire l'ancienne version jusqu'à la fin des
 * temps. C'est le genre de bug qu'on ne voit pas en développant avec des clips
 * muets, et qu'on découvre en soirée.
 */
const empreinteDe = (fournisseur, clip) => createHash('sha1')
  .update(`${fournisseur.signature?.(clip.id) ?? fournisseur.nom}\u0000${clip.texte}`)
  .digest('hex')
  .slice(0, 12);

/** Le manifeste précédent, s'il y en a un : c'est lui qui porte les empreintes. */
async function manifestePrecedent(racine) {
  try {
    return JSON.parse(await readFile(join(racine, 'manifeste.json'), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * L'index des banques, reconstruit en relisant les dossiers.
 *
 * Reconstruit et non tenu à la main : une entrée oubliée ferait disparaître une
 * banque payée, une entrée de trop ferait proposer une voix dont les fichiers
 * n'existent pas — et l'appli tomberait alors en silence, pas en erreur.
 *
 * `defaut` est la voix servie à qui n'a rien choisi. Elle ne change que si on le
 * demande : générer une banque d'essai ne doit pas déplacer la voix du jeu.
 */
async function ecrireLIndex(nouveauDefaut) {
  const { readdir } = await import('node:fs/promises');
  const entrees = await readdir(BANQUES, { withFileTypes: true }).catch(() => []);

  const voix = [];
  for (const entree of entrees) {
    if (!entree.isDirectory()) continue;
    const manifeste = await manifestePrecedent(join(BANQUES, entree.name));
    if (!manifeste?.clips) continue;
    // `complet` n'existe que depuis les banques ElevenLabs : une banque plus
    // ancienne, sans le champ, a toujours été livrée entière.
    if (manifeste.complet === false) continue;
    voix.push({ id: entree.name, nom: manifeste.voix ?? entree.name });
  }
  voix.sort((a, b) => a.id.localeCompare(b.id));

  const ancien = await readFile(INDEX, 'utf8').then(JSON.parse).catch(() => null);
  const connu = (id) => voix.some((v) => v.id === id);
  const defaut = (nouveauDefaut && connu(nouveauDefaut) && nouveauDefaut)
    || (connu(ancien?.defaut) && ancien.defaut)
    || voix[0]?.id
    || null;

  await writeFile(INDEX, `${JSON.stringify({ defaut, voix }, null, 2)}\n`, 'utf8');
  return { defaut, voix };
}

/**
 * Ne pas refaire ce qui existe déjà — à condition que RIEN n'ait bougé.
 *
 * L'empreinte ne couvrait que le texte, ce qui suffisait tant qu'on ne changeait
 * pas de voix. Passer de coral à sage aurait laissé les six cents clips en
 * place : une banque à deux voix, exactement ce que la pré-génération devait
 * empêcher. La voix, le modèle et la direction en font donc partie.
 */
async function dejaFait(chemin, clip, fournisseur, anciennesEmpreintes) {
  try {
    await readFile(chemin);
  } catch {
    return false;
  }
  // Un manifeste d'avant les empreintes ne peut rien affirmer : on refait.
  return anciennesEmpreintes?.[clip.id] === empreinteDe(fournisseur, clip);
}

// Combien de clips en vol à la fois.
//
// Sept cent quarante et une requêtes à la file prennent une demi-heure, pendant
// laquelle rien ne peut être relu ni corrigé. Six en parallèle ramènent ça à
// quelques minutes et restent loin des limites de débit — au-delà, on gagne des
// 429 qu'il faudrait réessayer, donc du temps, pas moins.
const EN_VOL = 6;

/**
 * Produire une banque : la boucle, le cache, le manifeste.
 *
 * Sortie de `main` pour que les packs empruntent EXACTEMENT le même chemin que
 * la banque de base — même fabrique de clips, même empreinte, même reprise. Une
 * seconde boucle écrite à côté aurait fini par diverger, et la couture
 * s'entendrait au milieu de la soirée.
 */
export async function produire({ racine, clips, fournisseur, tout, blanc }) {
  const ancien = await manifestePrecedent(racine);
  // On part de l'ancien manifeste, restreint à ce qui existe encore, et pas
  // d'une page blanche. Une campagne coupée en route — clé refusée, réseau
  // tombé — réécrivait sinon le manifeste avec les seuls clips vus avant la
  // panne : les centaines déjà payés en disparaissaient, le jeu ne les trouvait
  // plus, et la relance les refaisait tous. Ce qui n'a pas été revu garde
  // simplement ce qu'il avait.
  const encore = new Set(clips.map((c) => c.id));
  const garder = (table) => Object.fromEntries(
    Object.entries(table ?? {}).filter(([id]) => encore.has(id)),
  );
  const manifeste = {
    voix: fournisseur.nom, id: fournisseur.id,
    format: fournisseur.extension,
    // Une banque à moitié faite n'est pas proposée aux joueurs : l'animateur y
    // passerait à la voix du téléphone au milieu d'une phrase sur deux. Le
    // drapeau est posé à la fin, une fois tous les clips comptés.
    complet: false,
    clips: tout ? {} : garder(ancien?.clips),
    empreintes: tout ? {} : garder(ancien?.empreintes),
  };
  let produits = 0;
  let reutilises = 0;
  let refaits = 0;

  // Un seul curseur partagé par les ouvriers : chacun prend le clip suivant dès
  // qu'il a fini le sien, plutôt que de découper la liste en tranches — une
  // tranche d'explications longues finirait bien après les autres.
  let curseur = 0;
  // Au premier échec, plus personne ne prend de nouveau clip : une clé refusée
  // l'est pour toutes les requêtes, inutile d'en envoyer cinq de plus.
  let arret = false;
  const ouvrier = async () => {
    while (!arret && curseur < clips.length) {
      const clip = clips[curseur];
      curseur += 1;

      const chemin = join(racine, `${clip.id}.${fournisseur.extension}`);
      await mkdir(dirname(chemin), { recursive: true });

      if (!tout && await dejaFait(chemin, clip, fournisseur, ancien?.empreintes)) {
        manifeste.clips[clip.id] = ancien?.clips?.[clip.id]
          ?? Number(Math.max(1, clip.texte.length / 14).toFixed(2));
        manifeste.empreintes[clip.id] = empreinteDe(fournisseur, clip);
        reutilises += 1;
        continue;
      }
      // Un clip déjà là mais dont le texte a bougé : c'est une reformulation.
      if (ancien?.clips?.[clip.id] !== undefined) refaits += 1;

      let rendu;
      try {
        rendu = await fournisseur.rendre(clip.texte, clip.id);
      } catch (erreur) {
        arret = true;
        throw erreur;
      }
      await writeFile(chemin, rendu.donnees);
      manifeste.clips[clip.id] = rendu.secondes;
      // L'empreinte seulement APRÈS le fichier. Posée avant, comme jusqu'ici,
      // un clip dont la régénération échouait gardait son ancien enregistrement
      // sous la nouvelle empreinte : la relance le croyait à jour, et
      // l'animateur lisait l'ancien texte pour toujours.
      manifeste.empreintes[clip.id] = empreinteDe(fournisseur, clip);
      produits += 1;

      if ((produits + reutilises) % 25 === 0) {
        process.stdout.write(`\r  ${produits} produits, ${reutilises} réutilisés…   `);
      }
    }
  };
  // Le manifeste est écrit MÊME si la campagne casse en route, et c'est ce qui
  // la rend reprenable : sans lui, les clips déjà sur le disque n'ont pas
  // d'empreinte, donc `dejaFait` ne peut rien affirmer et tout serait refait.
  // Une coupure au clip 180 coûtait 180 requêtes ; elle n'en coûte plus aucune.
  let panne = null;
  try {
    await Promise.all(Array.from({ length: blanc ? 1 : (fournisseur.enVol ?? EN_VOL) }, ouvrier));
  } catch (erreur) {
    panne = erreur;
  }

  manifeste.complet = !panne && clips.every((c) => manifeste.clips[c.id] !== undefined);

  // Le manifeste est écrit même après une panne : c'est lui qui porte les
  // empreintes, donc lui qui permet de relancer sans tout refaire. Sans ça, une
  // coupure au clip 180 rejetait cent quatre-vingts clips déjà payés.
  await writeFile(
    join(racine, 'manifeste.json'),
    `${JSON.stringify(manifeste, null, 2)}\n`,
    'utf8',
  );

  return { manifeste, produits, reutilises, refaits, panne };
}

/**
 * Remesurer les durées de toutes les banques déjà générées, sans rien demander
 * au fournisseur : les fichiers sont là, il suffit de les lire. Sert une fois
 * pour corriger les manifestes écrits du temps des estimations, et de nouveau
 * si l'on remplace des clips à la main.
 */
export async function mesurerLesBanques() {
  const { readdir } = await import('node:fs/promises');
  const racines = [];
  for (const voix of await readdir(BANQUES, { withFileTypes: true }).catch(() => [])) {
    if (voix.isDirectory()) racines.push(join(BANQUES, voix.name));
  }
  const PACKS = join(BANQUES, '..', '..', '..', 'packs', 'audio');
  for (const voix of await readdir(PACKS, { withFileTypes: true }).catch(() => [])) {
    if (!voix.isDirectory()) continue;
    for (const pack of await readdir(join(PACKS, voix.name), { withFileTypes: true })) {
      if (pack.isDirectory()) racines.push(join(PACKS, voix.name, pack.name));
    }
  }

  let corriges = 0;
  for (const racine of racines) {
    const manifeste = await manifestePrecedent(racine);
    if (!manifeste?.clips) continue;
    for (const id of Object.keys(manifeste.clips)) {
      const octets = await readFile(join(racine, `${id}.${manifeste.format ?? 'mp3'}`)).catch(() => null);
      const mesuree = octets && dureeMp3(octets);
      if (!mesuree) continue;
      const juste = Number(mesuree.toFixed(2));
      if (juste !== manifeste.clips[id]) corriges += 1;
      manifeste.clips[id] = juste;
    }
    await writeFile(join(racine, 'manifeste.json'), `${JSON.stringify(manifeste, null, 2)}\n`, 'utf8');
  }
  return { banques: racines.length, corriges };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--mesurer')) {
    const { banques, corriges } = await mesurerLesBanques();
    console.log(`${corriges} durées corrigées dans ${banques} manifestes.`);
    return;
  }
  const blanc = args.includes('--blanc');
  const tout = args.includes('--tout');
  const packs = args.includes('--packs');
  const voixDemandee = args.find((a) => a.startsWith('--voix='))?.split('=')[1];
  // Faire de cette voix celle que l'appli sert par défaut. Explicite, parce
  // qu'essayer une voix ne doit pas changer celle du jeu par accident.
  const devientDefaut = args.includes('--defaut');

  // Une voix ElevenLabs se désigne par son nom de banque (`--voix=troy`) ;
  // tout autre nom est une voix OpenAI.
  const fournisseur = blanc ? fournisseurBlanc()
    : VOIX_ELEVENLABS[voixDemandee] ? fournisseurElevenLabs(voixDemandee)
      : fournisseurOpenAI(voixDemandee);

  console.log(`\nAnimateur : ${fournisseur.nom}`);
  if (!blanc && !tout) console.log('Les clips déjà présents sont conservés (--tout pour tout refaire).');

  if (packs) return await lesPacks({ fournisseur, tout, blanc });

  const clips = inventaire();
  console.log(`Banque    : web/quiz/audio/${fournisseur.id}/`);
  console.log(`${clips.length} clips à produire (${QUESTIONS.length} questions).\n`);

  const { manifeste, produits, reutilises, refaits, panne } = await produire({
    racine: dossierDe(fournisseur.id), clips, fournisseur, tout, blanc,
  });
  const index = await ecrireLIndex(devientDefaut && !panne ? fournisseur.id : null);

  if (panne) {
    console.log(`\n\n${produits} clips produits avant l’interruption, ${reutilises} réutilisés.`);
    console.log('Le manifeste est enregistré : relancer la même commande reprend où ça s’est arrêté.');
    throw panne;
  }

  const duree = Object.values(manifeste.clips).reduce((t, s) => t + s, 0);
  console.log(`\n\n${produits} clips produits, ${reutilises} réutilisés.`);
  if (refaits) console.log(`dont ${refaits} refaits : le texte avait changé depuis.`);
  console.log(`≈ ${Math.round(duree / 60)} minutes d’audio, dans web/quiz/audio/${fournisseur.id}/`);
  console.log(`\nBanques disponibles : ${index.voix.map((v) => v.id).join(', ')}`);
  console.log(`Servie par défaut   : ${index.defaut}${devientDefaut ? '' : '  (--defaut pour changer)'}`);
  console.log('\nÉcoutez quelques clips avant de livrer, en particulier les explications :');
  console.log(`  ${join('web', 'quiz', 'audio', fournisseur.id, 'note', `${QUESTIONS[0].id}.${fournisseur.extension}`)}`);
  console.log(`\nThèmes couverts : ${[...new Set(QUESTIONS.map((q) => nomDuTheme(q.theme)))].join(', ')}\n`);
}

/**
 * Les clips des packs, dans `packs/audio/<voix>/` — HORS de `web/`.
 *
 * C'est tout l'enjeu de ce dossier. Le contenu d'un pack ne sort qu'avec une
 * licence valide ; un fichier posé sous `web/` serait servi en statique à qui
 * le demande. Or un énoncé lu à voix haute EST le contenu : mettre l'audio en
 * accès libre reviendrait à donner les questions qu'on vend, en plus lisible.
 *
 * Les répliques de l'animateur n'y sont pas : elles sont les mêmes pour tout le
 * monde et vivent déjà dans la banque gratuite.
 */
async function lesPacks({ fournisseur, tout, blanc }) {
  const { readdir } = await import('node:fs/promises');
  const fichiers = (await readdir(PACKS)).filter(estUnFichierDePack).sort();
  if (!fichiers.length) {
    console.log('\nAucun pack dans packs/.\n');
    return;
  }

  console.log(`Packs     : packs/audio/${fournisseur.id}/`);
  let total = 0;
  let reprises = 0;
  for (const fichier of fichiers) {
    const { pack, clips } = await inventaireDuPack(join(PACKS, fichier));
    console.log(`\n  ${pack.nom} — ${pack.questions.length} questions, ${clips.length} clips`);

    const { produits, reutilises, panne } = await produire({
      racine: join(PACKS, 'audio', fournisseur.id, pack.id),
      clips, fournisseur, tout, blanc,
    });
    total += produits;
    reprises += reutilises;
    if (panne) {
      console.log(`\n  ${produits} produits avant l’interruption. Relancer reprend où ça s’est arrêté.`);
      throw panne;
    }
    console.log(`  ${produits} produits, ${reutilises} réutilisés.`);
  }

  console.log(`\n${total} clips produits, ${reprises} réutilisés, dans packs/audio/${fournisseur.id}/`);
  console.log('Hors de web/ : ce contenu est payant, il ne sort qu’avec une licence.\n');
}

// Seulement quand on lance le script pour de bon. `inventaire` est exporté pour
// que les tests puissent vérifier ce qui part au modèle ; les importer ne doit
// pas déclencher une génération ni réclamer une clé.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((erreur) => {
    console.error(`\nÉchec : ${erreur.message}\n`);
    process.exit(1);
  });
}
