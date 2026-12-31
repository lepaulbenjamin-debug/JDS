// La page que les proches ouvrent : raconter, envoyer, reprendre si besoin.
//
// Elle ne montre que ce qui vient de ce téléphone, et combien d'anecdotes chacun
// a déjà. Celles des autres sont la surprise du jeu : l'API ne les rend pas ici.

import { $, el, clear } from '/jouer/js/ui.js';
import {
  appeler, carnet, dire, pendant, leJour, laFin, enClair, decompter, pourEquilibrer,
} from '/quiz-perso/commun.js';
import { creerLaDictee } from './dictee.js';
import { pioche, mettreEnForme } from './idees.js';

const id = location.hash.slice(1);
const RELEVE_MS = 20000;
const envois = carnet('quizroom.anecdotes');
let quiz = null;
let dictee = null;

const forme = () => $('#formes input:checked').value;
const seule = () => (quiz?.personnes.length === 1 ? quiz.personnes[0].nom : null);
const recit = () => mettreEnForme(forme(), $('#texte').value, seule() ?? undefined);
const choisie = () => $('#personnes input:checked')?.value ?? null;

/** Les personnes et leur compteur. Le choix en cours survit au rafraîchissement. */
function rendreLesPersonnes() {
  const { personnes } = quiz;
  const garde = personnes.length === 1 ? personnes[0].id : choisie();
  const avaitLeFocus = document.activeElement?.name === 'sur';
  clear($('#personnes')).append(...personnes.map((p) => {
    const bouton = el('input', { type: 'radio', name: 'sur', value: p.id, required: true });
    bouton.checked = p.id === garde;
    return el('label', {}, [
      bouton, el('span', { text: p.nom }),
      el('span', { class: 'nombre', text: p.nombre, 'aria-label': `${p.nombre} anecdote${p.nombre > 1 ? 's' : ''}` }),
    ]);
  }));
  if (avaitLeFocus) $('#personnes input:checked')?.focus();
  $('#equilibre').textContent = pourEquilibrer(personnes);
  $('#choix').hidden = personnes.length === 1;
}

const poignee = pioche(4);

/** Des pistes pour se souvenir. Rien ne s'écrit à la place de l'auteur : elles ne font que demander. */
function rendreLesIdees() {
  const boutons = poignee().map(({ emoji, titre, aide, forme: laForme }) => {
    const bouton = el('button', { class: 'idee', type: 'button', 'aria-pressed': 'false', text: `${emoji} ${titre}` });
    bouton.addEventListener('click', () => {
      for (const b of boutons) b.setAttribute('aria-pressed', String(b === bouton));
      $('#idee-aide').textContent = aide;
      $(`#formes [value=${laForme}]`).checked = true;
      rendreLaForme();
      $('#texte').focus();
    });
    return bouton;
  });
  const autres = el('button', { class: 'idee idee-autres', type: 'button', text: '🔄 D’autres idées' });
  autres.addEventListener('click', () => {
    rendreLesIdees();
    $('#idees .idee-autres').focus();
  });
  clear($('#idees')).append(...boutons, autres);
}

/** Ce qu'on demande d'écrire, selon que c'est une histoire, une phrase ou un surnom. */
function rendreLaForme() {
  const nom = seule();
  const [titre, exemple, conseil] = {
    histoire: ['Ton anecdote', nom ? `Le jour où ${nom}…` : 'Cette personne a…',
      `Une histoire vraie, courte, avec un détail précis.${nom ? '' : ' Écris « cette personne » plutôt que son prénom, un surnom, « il » ou « elle ».'}`],
    dit: ['Ce que dit cette personne', 'Du coup…', 'Juste ses mots, tels quels. Un seul suffit.'],
    surnom: ['Son surnom', 'Crevette', nom ? 'Juste le surnom.' : 'Juste le surnom. Choisis-en un que les autres ont oublié : trop connu, il donne la réponse.'],
  }[forme()];
  $('#texte-titre').textContent = titre;
  $('#texte').placeholder = exemple;
  $('#conseil').textContent = conseil;
  compter();
}

async function relever() {
  quiz = await appeler('voir', { id });
  if (!quiz.ouvert) { terminer(); return; }
  rendreLesPersonnes();
  rendreLeRebours();
}

/** Ce qu'il reste pour raconter, si l'organisateur a mis une heure de fin. */
function rendreLeRebours() {
  const { cloture } = quiz;
  $('#rebours').hidden = !cloture;
  decompter(cloture, (reste) => {
    $('#rebours').textContent = `⏳ Fin ${laFin(cloture.fin)}, dans ${enClair(reste)}`;
    $('#rebours').classList.toggle('bientot', reste < 60 * 60 * 1000);
    $('#rebours').classList.toggle('presse', reste < 5 * 60 * 1000);
  }, () => relever().catch(terminer));     // l'heure a pu être repoussée entre-temps
}

function terminer() {
  quiz.ouvert = false;
  fermer(`La récolte est terminée. ${quiz.organisateur} prépare le quiz !`);
}

function rendreLesMiennes() {
  const liste = clear($('#liste'));
  const miennes = envois.lire().filter((e) => e.id === id);
  $('#miennes').hidden = !miennes.length;
  for (const envoi of miennes) {
    const bouton = el('button', { class: 'bouton bouton-second', type: 'button', text: 'Retirer' });
    bouton.addEventListener('click', () => pendant(bouton, async () => {
      try {
        await appeler('retirer', { id, numero: envoi.numero, retrait: envoi.retrait });
      } catch (erreur) {
        if (erreur.status !== 404) throw erreur;      // déjà partie : c'est ce qu'on voulait
      }
      envois.retirer((e) => e.numero === envoi.numero);
      rendreLesMiennes();
      dire('Anecdote retirée.');
      await relever();
    }));
    liste.append(el('div', { class: 'fiche' }, [
      el('p', { class: 'recit', text: envoi.texte }),
      envoi.sur ? el('p', { class: 'auteur', text: `Sur ${envoi.sur}` }) : null,
      el('div', { class: 'actions' }, bouton),
    ]));
  }
}

function fermer(texte) {
  dictee?.couper();
  decompter(null);
  $('#rebours').hidden = true;
  const perdu = !$('#depot').hidden && $('#texte').value.trim();
  $('#depot').hidden = true;
  $('#chapo').textContent = perdu ? `${texte} Ce que tu écrivais n’a pas été envoyé.` : texte;
}

/** L'organisateur raconte aussi : son appareil a noté sa clé, on le ramène chez lui. */
function rendreLeRetour() {
  const mien = carnet('quizroom.perso.mes-quiz').lire().find((q) => q.id === id);
  $('#retour').hidden = !mien;
  if (mien) $('#retour a').href = `/quiz-perso/#${id}.${mien.cle}`;
}

async function demarrer() {
  rendreLeRetour();
  try {
    quiz = await appeler('voir', { id });
  } catch (erreur) {
    fermer(erreur.status === 404
      ? 'Ce lien ne mène plus à rien : le quiz a été effacé, ou l’adresse est incomplète.'
      : erreur.message);
    return;
  }
  const { personnes, organisateur } = quiz;
  const vedette = seule();
  $('#titre').textContent = quiz.nom || (vedette ? `Raconte une anecdote sur ${vedette}` : 'Raconte des anecdotes sur les autres');
  $('#lecteur').textContent = `${organisateur} peut lire les anecdotes, les corriger et les faire lire par une voix de synthèse. Les joueurs les découvrent pendant la partie.`;
  $('#ia').textContent = !quiz.ia ? ''
    : vedette ? 'Pour inventer les fausses réponses, l’anecdote et le prénom peuvent être envoyés à une IA (Claude, d’Anthropic).'
      : `Pour ne pas se gâcher la surprise, ${organisateur} peut aussi les faire relire par une IA (Claude, d’Anthropic) : l’anecdote et le prénom lui sont alors envoyés.`;
  $('#fin').textContent = `le ${leJour(quiz.expire)} au plus tard`;
  $('#regles').hidden = false;
  rendreLesMiennes();
  if (!quiz.ouvert) {
    terminer();
    return;
  }
  $('#chapo').textContent = vedette
    ? `${organisateur} prépare un quiz sur ${vedette}. Raconte une histoire vraie, ou juste un mot, une phrase que ${vedette} dit tout le temps : ça deviendra une question. Tu peux en envoyer plusieurs. N’en parle pas à ${vedette} : c’est peut-être une surprise.`
    : `${organisateur} prépare un quiz sur vous tous. Raconte des histoires vraies, ou juste un mot, une phrase que quelqu’un dit tout le temps : il faudra deviner de qui il s’agit. Personne d’autre que ${organisateur} ne peut les lire avant la partie.`;
  rendreLesPersonnes();
  rendreLesIdees();
  rendreLaForme();
  $('#depot').hidden = false;
  rendreLeRebours();
  // Le compteur bouge pendant qu'on écrit : les autres racontent aussi.
  setInterval(() => { if (!document.hidden && quiz.ouvert) relever().catch(() => {}); }, RELEVE_MS);
}

const MAX = $('#texte').maxLength;
const MIN = 10;
function compter() {
  const ecrit = Boolean($('#texte').value.trim());
  const pret = recit();
  const longueur = forme() === 'histoire' ? $('#texte').value.length : pret.length;
  const trop = longueur - MAX;
  $('#compte').textContent = longueur;
  $('#apercu').hidden = forme() === 'histoire' || !pret;
  $('#apercu').textContent = `Ce qui sera envoyé : « ${pret} »`;
  // `maxlength` n'arrête que le clavier : une dictée peut déborder.
  $('#texte').setCustomValidity(
    trop > 0 ? `C’est trop long de ${trop} caractère${trop > 1 ? 's' : ''}. Raccourcis un peu.`
      : ecrit && !pret ? 'Il manque les mots.'
        : ecrit && pret.length < MIN ? 'C’est court pour une histoire. Si c’est un mot ou un surnom, choisis-le juste au-dessus.' : '',
  );
}
$('#formes').addEventListener('change', rendreLaForme);
$('#texte').addEventListener('input', compter);

dictee = creerLaDictee({
  max: MAX,
  lire: () => $('#texte').value,
  ecrire: (texte) => {
    $('#texte').value = texte;
    $('#texte').scrollTop = $('#texte').scrollHeight;
    compter();
  },
  changer: (enCours) => {
    // Le clavier et la voix écriraient l'un sur l'autre.
    $('#texte').readOnly = enCours;
    $('#dicter').textContent = enCours ? '⏹️ J’ai fini' : '🎙️ Dicter';
    if (enCours) dire('Je t’écoute…');
  },
  finir: (message, entendu) => {
    if (message) dire(message);
    else if (entendu) dire($('#texte').validationMessage || 'C’est noté. Relis avant d’envoyer.');
  },
});
$('#dicter').hidden = !dictee;
$('#dicter-aide').hidden = !dictee;
$('#dicter').addEventListener('click', () => (dictee.enCours ? dictee.arreter() : dictee.commencer()));
// Le micro ne reste pas ouvert derrière une page qu'on ne regarde plus.
document.addEventListener('visibilitychange', () => { if (document.hidden) dictee?.couper(); });

$('#depot').addEventListener('submit', (evenement) => {
  evenement.preventDefault();
  // Un champ figé échappe aux vérifications du navigateur : on rejoue l'envoi.
  if (dictee?.enCours) {
    dictee.couper();
    setTimeout(() => $('#depot').requestSubmit());    // ignoré pendant l'envoi en cours
    return;
  }
  pendant($('#depot button[type=submit]'), async () => {
    const texte = recit();
    const sur = choisie();
    try {
      const { numero, retrait } = await appeler('deposer', {
        id, sur, texte, auteur: $('#auteur').value, site: $('#site').value,
      });
      if (numero) {
        const nom = quiz.personnes.length > 1 ? quiz.personnes.find((p) => p.id === sur)?.nom : null;
        envois.ajouter({ id, numero, retrait, texte, sur: nom, expire: quiz.expire });
      }
    } catch (erreur) {
      if (erreur.status === 409) { quiz.ouvert = false; fermer(erreur.message); }
      throw erreur;
    }
    $('#texte').value = '';
    compter();
    rendreLesMiennes();
    dire('Merci, c’est envoyé ! Tu peux en raconter une autre.');
    await relever();
  });
});

// Un second lien ouvert dans le même onglet ne change que l'ancre.
window.addEventListener('hashchange', () => location.reload());
demarrer();
