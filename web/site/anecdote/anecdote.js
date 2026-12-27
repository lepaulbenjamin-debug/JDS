// La page que les proches ouvrent : raconter, envoyer, reprendre si besoin.
//
// Elle ne montre que ce qui vient de ce téléphone, et combien d'anecdotes chacun
// a déjà. Celles des autres sont la surprise du jeu : l'API ne les rend pas ici.

import { $, el, clear } from '/jouer/js/ui.js';
import {
  appeler, carnet, dire, pendant, leJour, pourEquilibrer,
} from '/quiz-perso/commun.js';
import { creerLaDictee } from './dictee.js';
import { pioche } from './idees.js';

const id = location.hash.slice(1);
const RELEVE_MS = 20000;
const envois = carnet('quizroom.anecdotes');
let quiz = null;
let dictee = null;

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
  const boutons = poignee().map(({ emoji, titre, aide }) => {
    const bouton = el('button', { class: 'idee', type: 'button', 'aria-pressed': 'false', text: `${emoji} ${titre}` });
    bouton.addEventListener('click', () => {
      for (const b of boutons) b.setAttribute('aria-pressed', String(b === bouton));
      $('#idee-aide').textContent = aide;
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

async function relever() {
  quiz = await appeler('voir', { id });
  if (quiz.ouvert) rendreLesPersonnes();
  else fermer(`La récolte est terminée. ${quiz.organisateur} prépare le quiz !`);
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
  $('#depot').hidden = true;
  $('#chapo').textContent = texte;
}

async function demarrer() {
  try {
    quiz = await appeler('voir', { id });
  } catch (erreur) {
    fermer(erreur.status === 404
      ? 'Ce lien ne mène plus à rien : le quiz a été effacé, ou l’adresse est incomplète.'
      : erreur.message);
    return;
  }
  const { personnes, organisateur } = quiz;
  const seule = personnes.length === 1 ? personnes[0].nom : null;
  $('#titre').textContent = quiz.nom || (seule ? `Raconte une anecdote sur ${seule}` : 'Raconte des anecdotes sur les autres');
  $('#lecteur').textContent = `${organisateur} peut lire les anecdotes, les corriger et les faire lire par une voix de synthèse. Les joueurs les découvrent pendant la partie.`;
  $('#ia').textContent = quiz.ia
    ? 'Pour inventer les fausses réponses, l’anecdote et le prénom peuvent être envoyés à une IA (Claude, d’Anthropic).' : '';
  $('#fin').textContent = `le ${leJour(quiz.expire)} au plus tard`;
  $('#regles').hidden = false;
  rendreLesMiennes();
  if (!quiz.ouvert) {
    fermer(`La récolte est terminée. ${organisateur} prépare le quiz !`);
    return;
  }
  $('#chapo').textContent = seule
    ? `${organisateur} prépare un quiz sur ${seule}. Raconte une histoire vraie, elle deviendra une question. Tu peux en envoyer plusieurs. N’en parle pas à ${seule} : c’est peut-être une surprise.`
    : `${organisateur} prépare un quiz sur vous tous. Raconte des histoires vraies : il faudra deviner de qui elles parlent. Personne d’autre que ${organisateur} ne peut les lire avant la partie.`;
  $('#texte').placeholder = seule ? `Le jour où ${seule}…` : 'Cette personne a…';
  $('#conseil').textContent = seule ? '' : ' Écris « cette personne » plutôt que son prénom, un surnom, « il » ou « elle ».';
  rendreLesPersonnes();
  rendreLesIdees();
  $('#depot').hidden = false;
  // Le compteur bouge pendant qu'on écrit : les autres racontent aussi.
  setInterval(() => { if (!document.hidden && quiz.ouvert) relever().catch(() => {}); }, RELEVE_MS);
}

const MAX = $('#texte').maxLength;
const compter = () => {
  const trop = $('#texte').value.length - MAX;
  $('#compte').textContent = $('#texte').value.length;
  // `maxlength` n'arrête que le clavier : une dictée peut déborder.
  $('#texte').setCustomValidity(trop > 0 ? `C’est trop long de ${trop} caractère${trop > 1 ? 's' : ''}. Raccourcis un peu.` : '');
};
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
    const texte = $('#texte').value.trim();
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
      if (erreur.status === 409) fermer(erreur.message);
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
