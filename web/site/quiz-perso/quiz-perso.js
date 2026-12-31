// La page de l'organisateur : créer, récolter, préparer, jouer.
//
// Sa clé est dans l'ancre de l'adresse (`#identifiant.clé`), que le navigateur
// n'envoie jamais au serveur. Elle est aussi notée sur cet appareil, pour
// retrouver ses quiz sans avoir gardé le lien. On crée un quiz depuis un compte :
// il s'ouvre donc aussi sans clé, depuis n'importe quel appareil connecté.

import { demanderUnCode, ouvrirParCode } from '/jouer/js/compte.js';
import { $, el, clear } from '/jouer/js/ui.js';
import {
  versLeJeu, installerLePerso, oublierLePerso, persoInstalles, nomDuQuiz, MANCHES_MAX,
  clipsDuQuiz, clipsAFaire, rangerUnClip,
  recitDe, onDevineQui, estPrete,
} from '/jouer/js/perso.js';
import {
  appeler, carnet, dire, pendant, leJour, leJourEtLAn, laFin, enClair, decompter, enEuros, pourEquilibrer, invitation,
} from './commun.js';
import { questionToutePrete } from '/anecdote/idees.js';
import { promoEnCours } from '/promo.js';

const REPONSE_MAX = 90;
const RECIT_MAX = 400;
const RELEVE_MS = 15000;

const mesQuiz = carnet('quizroom.perso.mes-quiz');
const [id, cleDuLien] = location.hash.slice(1).split('.');
// Stripe ramène ici sans la clé, qu'il n'a jamais eue : cet appareil l'a notée.
const cle = cleDuLien || mesQuiz.lire().find((q) => q.id === id)?.cle;
const retour = new URLSearchParams(location.search).get('retour');
const gerer = (action, donnees) => appeler(action, { id, cle, ...donnees }, jeton);
// Le jeton que le jeu a rangé ici, sur le même site. La page de dépôt, elle, ne
// l'envoie jamais : qui raconte une anecdote peut rester anonyme.
const lireLeJeton = () => {
  try { return localStorage.getItem('quizroom.jeton') ?? ''; } catch { return ''; }
};
let jeton = lireLeJeton();
const nomPour = (noms, nom = '') => nom || `Quiz sur ${noms.join(', ')}`;

let quiz = null;
let aDeviner = null;                       // la façon de jouer des fiches affichées
let cachees = null;                        // l'organisateur joue aussi : il n'a rien vu
const fiches = new Map();                  // anecdote → sa fiche à l'écran
const enCours = new Set();                 // celles qu'on a commencé à remplir

/* --- L'accueil ------------------------------------------------------------- */

function rendreMesQuiz(duCompte = []) {
  // Renommé depuis un autre appareil, un quiz d'ici suit le compte.
  const aJour = duCompte.map((q) => ({ id: q.id, nom: nomPour(q.personnes, q.nom) }));
  const ici = mesQuiz.lire().map((q) => ({ ...q, ...aJour.find((c) => c.id === q.id) }));
  const ailleurs = aJour.filter((q) => !ici.some((i) => i.id === q.id));
  const connus = [...ici, ...ailleurs];
  $('#mes-quiz').hidden = !connus.length;
  if (connus.length) $('#pas-a-pas').open = false;   // il sait déjà faire
  clear($('#liste-quiz')).append(...connus.map((q) => el('a', {
    class: 'bouton bouton-second', href: `#${q.id}${q.cle ? `.${q.cle}` : ''}`, text: q.nom,
  })));
}

async function rendreAccueil() {
  $('#accueil').hidden = false;
  rendreMesQuiz();
  appeler('tarif').then(({ offre }) => {
    if (!offre) return;
    $('#tarif').textContent = `Gratuit jusqu’à ${offre.gratuites} questions. Le quiz complet, avec la voix de Troy : ${enEuros(offre.centimes)}, une seule fois. Tes invités ne paient jamais.`;
    $('#tarif').hidden = false;
  }).catch(() => { /* le prix se redira avant de payer */ });
  await rendreLeCompte();
}

async function rendreLeCompte() {
  if (jeton) {
    try {
      rendreMesQuiz((await appeler('miens', {}, jeton)).quiz);
    } catch (erreur) {
      if (erreur.status === 401) jeton = '';           // session fermée ou expirée
      else dire(erreur.message);
    }
  }
  $('#compte-absent').hidden = Boolean(jeton);
  $('#besoin-compte').hidden = Boolean(jeton);
}

/* --- Se connecter sans quitter la page -------------------------------------- */

let aCreer = null;                         // le quiz rempli, qui attend un compte

/** La connexion prend la place du formulaire, qui garde ce qu'on y a écrit. */
function montrerLaConnexion(oui) {
  $('#connexion').hidden = !oui;
  $('#creation').hidden = oui;
  $('#mes-quiz').hidden = oui || !$('#liste-quiz').children.length;
  $('#compte-absent').hidden = oui || Boolean(jeton);
}

function demanderLeCompte(donnees = null) {
  aCreer = donnees;
  $('#connexion-titre').textContent = aCreer ? 'Il ne manque que ton compte' : 'Te connecter';
  $('#valider').textContent = aCreer ? 'Créer mon quiz' : 'Me connecter';
  $('#courriel').hidden = false;
  $('#code').hidden = true;
  montrerLaConnexion(true);
  $('#email').focus();
}

async function creerLeQuiz(donnees) {
  try {
    const neuf = await appeler('creer', donnees, jeton);
    location.hash = `${neuf.id}.${neuf.cle}`;
  } catch (erreur) {
    if (erreur.status !== 401) throw erreur;
    jeton = '';
    demanderLeCompte(donnees);
  }
}

$('#me-connecter').addEventListener('click', () => demanderLeCompte());
$('#renoncer').addEventListener('click', () => montrerLaConnexion(false));
$('#autre-adresse').addEventListener('click', () => demanderLeCompte(aCreer));

$('#courriel').addEventListener('submit', (evenement) => {
  evenement.preventDefault();
  pendant($('#courriel [type="submit"]'), async () => {
    const email = $('#email').value.trim();
    await demanderUnCode(email);
    $('#code-adresse').textContent = email;
    $('#chiffres').value = '';
    $('#courriel').hidden = true;
    $('#code').hidden = false;
    $('#chiffres').focus();
  });
});

$('#code').addEventListener('submit', (evenement) => {
  evenement.preventDefault();
  pendant($('#valider'), async () => {
    await ouvrirParCode($('#email').value.trim(), $('#chiffres').value.trim());
    jeton = lireLeJeton();
    montrerLaConnexion(false);
    if (aCreer) await creerLeQuiz(aCreer);
    await rendreLeCompte();
  });
});

$('#creation').addEventListener('submit', (evenement) => {
  evenement.preventDefault();
  pendant($('#creation button'), () => {
    const noms = $('#noms').value.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean);
    return creerLeQuiz({ personnes: noms, organisateur: $('#organisateur').value, nom: $('#nom').value });
  });
});

/* --- Les anecdotes --------------------------------------------------------- */

// Des zones de deux lignes : sur un téléphone, une réponse entière se relit.
function zone(valeur, max, attributs = {}) {
  const saisie = el('textarea', { rows: 2, maxlength: max, required: true, ...attributs });
  saisie.value = valeur;
  return saisie;
}

function champ(libelle, valeur, max, attributs) {
  const saisie = zone(valeur, max, attributs);
  return { saisie, bloc: el('label', { class: 'champ' }, [el('span', { text: libelle }), saisie]) };
}

/** On devine de qui parle l'anecdote : il n'y a que son texte à relire. */
function champsPourDeviner(_, anecdote, nom) {
  const texte = champ('Ce que les joueurs liront', recitDe(anecdote, nom), RECIT_MAX);
  return { blocs: [texte.bloc], lire: () => ({ texte: texte.saisie.value }) };
}

/** Une seule personne : trois fausses histoires à inventer. */
function champsAvecFausses(question, anecdote, nom) {
  const prete = questionToutePrete(anecdote.texte, nom);
  const histoire = prete?.bonne ?? anecdote.texte;
  const texte = champ('La question',
    question?.texte ?? prete?.texte ?? `Laquelle de ces histoires est vraiment arrivée à ${nom} ?`, 160);
  // L'anecdote est la bonne réponse quand elle tient sur un bouton ; sinon, à
  // l'organisateur de la résumer : la couper à sa place lui ôterait sa chute.
  const bonne = champ('La bonne réponse',
    question?.bonne ?? (histoire.length <= REPONSE_MAX ? histoire : ''), REPONSE_MAX,
    { placeholder: 'L’anecdote, en quelques mots' });
  const fausses = [0, 1, 2].map((i) => zone(question?.fausses[i] ?? '', REPONSE_MAX, {
    placeholder: `Fausse réponse ${i + 1}`, 'aria-label': `Fausse réponse ${i + 1}`,
  }));
  return {
    blocs: [
      texte.bloc, bonne.bloc,
      el('fieldset', { class: 'fausses champ' }, [el('legend', { text: 'Trois fausses réponses' }), ...fausses]),
    ],
    lire: () => ({ texte: texte.saisie.value, bonne: bonne.saisie.value, fausses: fausses.map((f) => f.value) }),
    remplir: (q) => {
      texte.saisie.value = q.texte;
      bonne.saisie.value = q.bonne;
      fausses.forEach((f, i) => { f.value = q.fausses[i]; });
    },
  };
}

const IDEE = '✨ Proposer avec l’IA';

function creerLaFiche(anecdote) {
  const nom = quiz.personnes.find((p) => p.id === anecdote.sur).nom;
  const pretePourJouer = estPrete(anecdote, quiz.personnes);
  const question = pretePourJouer ? anecdote.question : null;
  const champs = (aDeviner ? champsPourDeviner : champsAvecFausses)(question, anecdote, nom);

  const prete = el('p', { class: 'prete', text: '✔ Question prête' });
  const enregistrer = el('button', { class: 'bouton bouton-primaire', type: 'submit', text: 'Enregistrer' });
  const ecarter = el('button', { class: 'bouton bouton-second', type: 'button', text: 'Supprimer' });
  const idee = el('button', { class: 'bouton bouton-second', type: 'button', text: IDEE });
  idee.hidden = !(quiz.ia && champs.remplir);
  const formulaire = el('form', { class: 'champs' }, [
    idee,
    ...champs.blocs,
    el('div', { class: 'actions' }, [enregistrer, ecarter]),
  ]);
  const noeud = el('article', { class: 'fiche' }, [
    el('p', { class: 'recit', text: anecdote.texte }),
    el('p', { class: 'auteur', text: `Sur ${nom}${anecdote.auteur ? `, raconté par ${anecdote.auteur}` : ''}` }),
    prete, formulaire,
  ]);
  const marquer = (estPrete) => {
    prete.hidden = !estPrete;
    noeud.classList.toggle('est-prete', estPrete);
  };
  marquer(pretePourJouer);

  formulaire.addEventListener('input', () => { enCours.add(anecdote.id); marquer(false); });
  formulaire.addEventListener('submit', (evenement) => {
    evenement.preventDefault();
    pendant(enregistrer, async () => {
      const recu = await gerer('preparer', {
        numero: anecdote.id, question: champs.lire(),
      });
      enCours.delete(anecdote.id);
      const gardee = quiz.anecdotes.find((a) => a.id === anecdote.id);
      if (gardee) gardee.question = recu.question;
      marquer(true);
      rendreLesTotaux();
      dire('Question enregistrée.');
    });
  });
  idee.addEventListener('click', () => pendant(idee, async () => {
    const dejaEcrit = enCours.has(anecdote.id) || !prete.hidden;
    if (dejaEcrit && !confirm('Remplacer ce qui est écrit par une nouvelle proposition ?')) return;
    // Figé le temps de la réponse : elle écraserait ce qu'on taperait entre-temps.
    formulaire.inert = true;
    idee.textContent = '✨ L’IA réfléchit…';
    try {
      champs.remplir((await gerer('proposer', { numero: anecdote.id })).question);
      enCours.add(anecdote.id);
      marquer(false);
      dire('Relis, corrige si besoin, puis enregistre.');
    } finally {
      formulaire.inert = false;
      idee.textContent = IDEE;
    }
  }));
  ecarter.addEventListener('click', () => pendant(ecarter, async () => {
    if (!confirm('Supprimer cette anecdote pour de bon ?')) return;
    await gerer('ecarter', { numero: anecdote.id });
    await relever();
  }));
  return noeud;
}

/** Ajoute les nouvelles, retire les parties, et ne touche pas aux autres : on y écrit peut-être. */
function rendreLesAnecdotes() {
  // Passer d'une personne à plusieurs, ou l'inverse, change ce qu'il y a à remplir.
  const deviner = onDevineQui(quiz.personnes);
  const cacher = deviner && !quiz.lu;
  if (aDeviner !== deviner || cachees !== cacher) {
    aDeviner = deviner;
    cachees = cacher;
    clear($('#anecdotes'));
    fiches.clear();
    enCours.clear();
    $('#titre-preparer').textContent = aDeviner ? 'Fais relire les anecdotes' : 'Ajoute les fausses réponses';
    $('#relire').hidden = !cachees;
    $('#aide-preparer').textContent = cachees
      ? 'Les joueurs devineront de qui parle chaque anecdote : « cette personne » remplace le prénom. Les textes restent cachés, pour que tu puisses jouer aussi.'
      : aDeviner ? 'Les joueurs devineront de qui parle chaque anecdote : « cette personne » remplace le prénom. Corrige ce qui trahirait la réponse, comme un surnom.'
        : 'Trois par anecdote, assez crédibles pour hésiter. Tu peux aussi changer la question.';
  }
  if (cachees) return;
  const presentes = new Set(quiz.anecdotes.map((a) => a.id));
  for (const [numero, noeud] of fiches) {
    if (presentes.has(numero)) continue;
    noeud.remove();
    fiches.delete(numero);
    enCours.delete(numero);
  }
  for (const anecdote of quiz.anecdotes) {
    if (fiches.has(anecdote.id)) continue;
    const noeud = creerLaFiche(anecdote);
    fiches.set(anecdote.id, noeud);
    $('#anecdotes').append(noeud);
  }
}

function rendreLeNom() {
  $('#titre').textContent = nomDuQuiz(quiz.personnes, quiz.nom);
  $('#renommer').textContent = quiz.nom ? 'Renommer' : 'Donner un nom';
}

/** Noté sur cet appareil avec sa clé, pour le retrouver sans le lien. */
function noterIci() {
  if (!cle) return;
  mesQuiz.retirer((q) => q.id === id);
  mesQuiz.ajouter({ id, cle, nom: nomPour(quiz.personnes.map((p) => p.nom), quiz.nom), expire: quiz.expire });
}

function montrerLeNommage(oui) {
  $('#nommage').hidden = !oui;
  $('#renommer').hidden = oui;
}

$('#renommer').addEventListener('click', () => {
  $('#nouveau-nom').value = quiz.nom;
  montrerLeNommage(true);
  $('#nouveau-nom').focus();
});

$('#nommage').addEventListener('submit', (evenement) => {
  evenement.preventDefault();
  pendant($('#nommage [type="submit"]'), async () => {
    quiz.nom = (await gerer('nommer', { nom: $('#nouveau-nom').value })).nom;
    rendreLeNom();
    rendreLesTotaux();                     // la copie déjà dans le jeu change de nom aussi
    noterIci();
    montrerLeNommage(false);
    $('#renommer').focus();
    dire(quiz.nom ? 'C’est noté.' : 'Le quiz reprend les prénoms pour titre.');
  });
});

function rendreLeCompteur() {
  const { personnes } = quiz;
  const lignes = personnes.map((p) => {
    const bouton = el('button', {
      class: 'bouton bouton-second', type: 'button', text: 'Enlever', 'aria-label': `Enlever ${p.nom}`,
    });
    bouton.hidden = personnes.length === 1;
    bouton.addEventListener('click', () => pendant(bouton, async () => {
      if (!confirm(`Enlever ${p.nom} du quiz, avec ses anecdotes ? C’est définitif.`)) return;
      await gerer('enlever', { personne: p.id });
      await relever();
    }));
    return el('div', { class: 'compte-ligne' }, [
      el('span', { class: 'nombre', text: p.nombre }), el('span', { class: 'nom', text: p.nom }), bouton,
    ]);
  });
  const conseil = pourEquilibrer(personnes);
  clear($('#compteur')).append(...lignes, ...(conseil ? [el('p', { class: 'auteur', text: conseil })] : []));
  rendreLeNom();
  $('#surprise').textContent = personnes.length === 1 ? `Pas à ${personnes[0].nom}, si c’est une surprise.` : '';
}

$('#ajout').addEventListener('submit', (evenement) => {
  evenement.preventDefault();
  pendant($('#ajout button'), async () => {
    await gerer('ajouter', { personnes: [$('#nouveau').value] });
    $('#nouveau').value = '';
    await relever();
  });
});

/* --- L'heure de fin --------------------------------------------------------- */

/** Ce qu'un champ de date attend : l'heure d'ici, sans fuseau. */
const pourLeChamp = (date) => new Date(date - new Date(date).getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function rendreLaFin() {
  const { ouvert, cloture } = quiz;
  $('#minuteur').hidden = !ouvert;
  $('#fin-prevue').hidden = !cloture;
  $('#sans-fin').hidden = !cloture;
  $('#regler-la-fin').textContent = cloture ? 'Changer l’heure' : 'Fixer l’heure';
  decompter(cloture, (reste) => {
    $('#fin-prevue').textContent = `⏳ Fermeture ${laFin(cloture.fin)}, dans ${enClair(reste)}.`;
  }, () => relever().catch(() => { /* au prochain tour */ }));
}

async function fixerLaFin(fin) {
  quiz.cloture = (await gerer('minuter', { fin })).cloture;
  if (!fin) $('#fin').value = '';
  rendreLaFin();
  rendreLesEtapes();
}

for (const bouton of document.querySelectorAll('#minuteur [data-minutes]')) {
  // Arrondi à la minute du dessus : le champ ne connaît pas les secondes.
  bouton.addEventListener('click', () => {
    $('#fin').value = pourLeChamp(Math.ceil(Date.now() / 60000 + Number(bouton.dataset.minutes)) * 60000);
  });
}
$('#minuteur').addEventListener('submit', (evenement) => {
  evenement.preventDefault();
  pendant($('#regler-la-fin'), async () => {
    await fixerLaFin(new Date($('#fin').value).getTime());
    dire('C’est noté. Tes proches voient le compte à rebours.');
  });
});
$('#sans-fin').addEventListener('click', () => pendant($('#sans-fin'), async () => {
  await fixerLaFin(null);
  dire('Plus d’heure de fin : la récolte reste ouverte.');
}));

/** Combien jouent, combien sont retirées et, quand le quiz est presque plein, combien de places restent. */
function lesPlaces({ total, places, ouvert, anecdotes }) {
  const retirees = anecdotes.filter((a) => a.tri?.hors).length;
  const enJeu = total - retirees;
  const compte = retirees
    ? `${enJeu} anecdote${s(enJeu)} dans le jeu, ${retirees} retirée${s(retirees)}.`
    : `${total} anecdote${s(total)}.`;
  if (places > 10) return compte;
  if (!places) return `${compte} Le quiz est plein : retire des doublons pour libérer des places.`;
  return `${compte} Il reste ${places} place${s(places)}${ouvert ? '' : ' : rouvre la récolte pour en profiter'}.`;
}

function rendreLesTotaux() {
  const { total } = quiz;
  const pretes = quiz.anecdotes.filter((a) => estPrete(a, quiz.personnes)).length;
  $('#etat').textContent = `${lesPlaces(quiz)} ${pretes} question${s(pretes)} prête${s(pretes)}. Tout s’efface du site le ${(quiz.paye ? leJourEtLAn : leJour)(quiz.expire)}.`;
  $('#vide').hidden = total > 0;
  $('#avec-ia').hidden = !quiz.ia;
  $('#raconter').hidden = !quiz.ouvert;
  $('#cloturer').textContent = quiz.ouvert ? 'Fermer la récolte' : 'Rouvrir la récolte';
  $('#jouer').disabled = !pretes;
  $('#jouer').textContent = pretes ? `Jouer avec ${pretes} question${s(pretes)}` : 'Aucune question prête';

  rendreLaFin();
  rendreLeTri();
  rendreLOffre();
  rendreLaVoix();
  rendreLesEtapes();

  // Une copie est déjà dans le jeu : une anecdote retirée doit en sortir aussi.
  if (persoInstalles().some((q) => q.id === quiz.pack)) {
    if (pretes) installerLePerso(versLeJeu(quiz));
    else oublierLePerso(quiz.pack);
  }
}

async function relever() {
  quiz = await gerer('gerer');
  rendreLeCompteur();
  rendreLesAnecdotes();
  rendreLesTotaux();
}

/* --- Où l'on en est --------------------------------------------------------- */

/**
 * Les étapes de ce quiz-ci, dans l'ordre : celles qui ne le concernent pas n'y
 * sont pas. `suite` et `aide` disent quoi faire quand c'est leur tour.
 */
function lesEtapes() {
  const { total, ouvert, cloture, tri, lu, anecdotes, personnes, paye, offre } = quiz;
  const aRelire = anecdotes.filter((a) => !a.tri).length;
  const pretes = anecdotes.filter((a) => estPrete(a, personnes)).length;
  const jeu = versLeJeu(quiz);
  const clips = clipsDuQuiz(jeu).length;
  const muets = clipsAFaire(jeu).length;
  const relu = total > 0 && (aDeviner ? !tri || lu || !aRelire : pretes === anecdotes.length);
  const enregistree = !$('#voix').hidden && !muets;

  return [
    {
      ancre: 'etape-recolte',
      nom: 'Récolter les anecdotes',
      etat: `${total} reçue${s(total)}`,
      // Fermer la récolte n'est pas obligatoire : qui a fait la suite en a fini ici.
      faite: total > 0 && (!ouvert || enregistree || (aDeviner && tri && !aRelire)),
      suite: total ? 'Attends que tout le monde ait écrit' : 'Envoie le lien au groupe',
      aide: total && cloture ? `Relance les retardataires. La récolte se fermera toute seule ${laFin(cloture.fin)}.`
        : total ? 'Relance les retardataires. Quand c’est bon, ferme la récolte et passe à la suite.'
        : 'Chacun raconte depuis son téléphone. Les réponses arrivent ici toutes seules.',
      bouton: total ? 'Voir le compteur' : 'Voir le lien',
    },
    {
      ancre: 'etape-preparer',
      nom: aDeviner ? 'Faire relire par l’IA' : 'Ajouter les fausses réponses',
      // Sans l'achat, le serveur n'envoie que les anecdotes gratuites : on compte celles-là.
      etat: !anecdotes.length || (aDeviner && !tri) ? '' : `${aDeviner ? anecdotes.length - aRelire : pretes} sur ${anecdotes.length}`,
      faite: relu,
      suite: aDeviner ? 'Fais relire les anecdotes par l’IA' : 'Ajoute les fausses réponses',
      aide: aDeviner ? 'Elle enlève ce qui trahirait la réponse, sans rien te dévoiler.' : 'Trois par anecdote, pour faire hésiter tout le monde.',
      bouton: 'Y aller',
    },
    !$('#etape-offre').hidden && {
      ancre: 'etape-offre',
      nom: 'Débloquer le quiz complet',
      etat: paye ? 'payé' : 'facultatif',
      faite: Boolean(paye) || !offre,
      suite: 'Débloque le quiz complet, ou joue déjà',
      aide: offre ? `${offre.gratuites} questions sont gratuites. Le quiz complet ajoute toutes les autres, et la voix de Troy si l’on devine de qui on parle.` : '',
      bouton: 'Voir ce que ça ajoute',
    },
    !$('#voix').hidden && {
      ancre: 'voix',
      nom: 'Enregistrer la voix de Troy',
      etat: muets && muets < clips ? 'à finir' : '',
      faite: enregistree,
      suite: 'Enregistre la voix de Troy',
      aide: 'Fais-le sur l’appareil qui lancera la partie, et garde la page ouverte.',
      bouton: 'Y aller',
    },
    {
      ancre: 'etape-jouer',
      nom: 'Jouer',
      etat: '',
      faite: false,
      suite: 'Tout est prêt, à vous de jouer',
      aide: 'Lance la partie d’ici, pas depuis l’application, puis envoie le lien du salon à tes invités.',
      bouton: 'Voir comment lancer',
    },
  ].filter(Boolean);
}

function rendreLesEtapes() {
  const etapes = lesEtapes();
  const tour = etapes.find((e) => !e.faite);
  $('#suite-titre').textContent = tour.suite;
  $('#suite-aide').textContent = tour.aide;
  $('#suite-aller').textContent = tour.bouton;
  $('#suite-aller').dataset.vers = tour.ancre;
  $('#suite-aller').href = `#${tour.ancre}`;
  clear($('#etapes')).append(...etapes.map((e) => {
    const lien = el('a', { href: `#${e.ancre}`, 'data-vers': e.ancre, text: e.nom });
    const ligne = el('li', { class: e.faite ? 'faite' : e === tour ? 'en-cours' : '' }, [
      el('span', {}, [lien, e.etat && el('small', { text: e.etat })]), e.faite && el('span', { class: 'fait', text: '✔ fait' }),
    ]);
    if (e === tour) ligne.setAttribute('aria-current', 'step');
    return ligne;
  }));
  etapes.forEach((e, i) => { $(`#${e.ancre} .numero`).textContent = `${i + 1}.`; });
}

// L'ancre de l'adresse porte la clé du quiz : on défile sans jamais y toucher.
document.querySelector('.ou-en-est').addEventListener('click', (evenement) => {
  const lien = evenement.target.closest('[data-vers]');
  if (!lien) return;
  evenement.preventDefault();
  $(`#${lien.dataset.vers}`).scrollIntoView();
});

/* --- La relecture par l'IA ------------------------------------------------- */

const s = (n) => (n > 1 ? 's' : '');
let trie = false;

/** Ce que l'IA laisse à décider, du plus délicat au plus anodin. Jamais de qui il s'agit. */
const A_DECIDER = [
  ['sensible', (n) => `${n} anecdote${s(n)} qui peu${n > 1 ? 'vent' : 't'} blesser ou gêner`, 'Lue devant tout le monde, elle pourrait faire de la peine. En cas de doute, retire.'],
  ['refus', (n) => `${n} anecdote${s(n)} que l’IA n’a pas voulu relire`, 'Souvent un sujet délicat. En cas de doute, retire.'],
  ['flou', (n) => `${n} anecdote${s(n)} difficile${s(n)} à comprendre`, 'Il manque un bout de l’histoire, ou elle est confuse.'],
  ['doublon', (n) => `${n} doublon${s(n)}`, 'La même histoire, déjà racontée par quelqu’un d’autre.'],
];

const mettreDeCote = async (anecdotes, hors) => {
  await gerer('mettreDeCote', { numeros: anecdotes.map((a) => a.id), hors });
  await relever();
};

function ligneADecider([avis, titre, aide]) {
  const siennes = quiz.anecdotes.filter((a) => a.tri?.avis === avis);
  if (!siennes.length) return null;
  const hors = siennes.every((a) => a.tri.hors);
  const changer = el('button', {
    class: 'bouton bouton-second', type: 'button', text: hors ? 'Remettre dans le jeu' : 'Retirer du jeu',
  });
  changer.addEventListener('click', () => pendant(changer, () => mettreDeCote(siennes, !hors)));
  const voir = el('button', { class: 'bouton bouton-second', type: 'button', text: 'Voir sans dire de qui' });
  voir.addEventListener('click', () => {
    if (!confirm(`Tu vas lire ${siennes.length > 1 ? `ces ${siennes.length} anecdotes` : 'cette anecdote'}, sans savoir de qui elle${s(siennes.length)} parle${siennes.length > 1 ? 'nt' : ''}. Continuer ?`)) return;
    montrees.add(avis);
    rendreLeTri();
  });
  voir.hidden = montrees.has(avis);
  const textes = montrees.has(avis) ? siennes.map((a) => {
    const bouton = el('button', { class: 'bouton bouton-second', type: 'button', text: a.tri.hors ? 'Remettre' : 'Retirer' });
    bouton.addEventListener('click', () => pendant(bouton, () => mettreDeCote([a], !a.tri.hors)));
    const { nom } = quiz.personnes.find((p) => p.id === a.sur);
    return el('div', { class: 'compte-ligne' }, [el('span', { class: 'nom', text: recitDe(a, nom) }), bouton]);
  }) : [];
  return el('div', { class: 'fiche' }, [
    el('p', { class: 'recit', text: titre(siennes.length) }),
    el('p', { class: 'auteur', text: hors ? `Hors du jeu : ${siennes.length > 1 ? 'leurs places sont libérées' : 'sa place est libérée'}.` : aide }),
    ...textes,
    el('div', { class: 'actions' }, [changer, voir]),
  ]);
}
const montrees = new Set();                // les catégories qu'on a choisi de lire

function rendreLeTri() {
  $('#tri').hidden = !quiz.tri || !quiz.anecdotes.length;
  if (trie || $('#tri').hidden) return;
  const relues = quiz.anecdotes.filter((a) => a.tri);
  const reste = quiz.anecdotes.length - relues.length;
  const corrigees = relues.filter((a) => a.tri.change).length;
  $('#trier').hidden = !reste;
  $('#trier').textContent = relues.length ? `Relire ${reste > 1 ? `les ${reste} suivantes` : 'la suivante'}` : 'Laisser l’IA relire';
  const lignes = A_DECIDER.map(ligneADecider).filter(Boolean);
  $('#etat-tri').textContent = relues.length
    ? `✔ ${relues.length} anecdote${s(relues.length)} relue${s(relues.length)}, ${corrigees} corrigée${s(corrigees)}. ${lignes.length ? 'À toi de décider pour celles-ci :' : 'Rien à signaler.'}` : '';
  clear($('#a-decider')).append(...lignes);
}

/** Un lot par appel. Interrompue, la relecture reprend là où elle en était. */
async function trier() {
  const total = quiz.anecdotes.filter((a) => !a.tri).length;
  const dejaLu = clipsDuQuiz(versLeJeu(quiz)).length > clipsAFaire(versLeJeu(quiz)).length;
  if (!confirm(`Confier ${total > 1 ? `${total} anecdotes` : 'cette anecdote'} à l’IA ? Elles partent chez Anthropic avec les prénoms.${dejaLu ? ' Troy devra réenregistrer celles qu’elle corrige.' : ''}`)) return;
  trie = true;
  $('#trier').hidden = true;
  const suivre = (faites) => { $('#etat-tri').textContent = `L’IA relit… ${faites} / ${total}. Garde cette page ouverte.`; };
  suivre(0);
  try {
    for (let reste = total; reste > 0;) {
      ({ reste } = await gerer('trier'));
      suivre(Math.max(0, total - reste));
    }
  } finally {
    trie = false;
    // Les fiches ouvertes montrent l'ancien texte, sauf celle qu'on est en train d'écrire.
    for (const [numero, noeud] of fiches) {
      if (enCours.has(numero)) continue;
      noeud.remove();
      fiches.delete(numero);
    }
    await relever().catch(() => { /* au prochain tour */ });
    rendreLeTri();
  }
}

/* --- L'achat --------------------------------------------------------------- */

function rendreLOffre() {
  const { offre, complet, paye, total } = quiz;
  $('#offre').hidden = !offre;
  $('#vente-fermee').hidden = complet || Boolean(offre);
  $('#achete').hidden = !paye;
  $('#etape-offre').hidden = complet && !paye;
  if (paye) $('#achete').textContent = `✔ Quiz complet, payé. Il est gardé jusqu’au ${leJourEtLAn(quiz.expire)}.`;
  if (!offre) return;
  const { gratuites } = offre;
  $('#titre-offre').textContent = `Tout le quiz pour ${enEuros(offre.centimes)}`;
  $('#offre-anecdotes').textContent = total > gratuites
    ? `Les ${total} anecdotes, au lieu de ${gratuites}, et toutes celles qui arriveront encore`
    : `Toutes les anecdotes : les ${gratuites} premières sont gratuites, tu en as ${total} pour l’instant`;
  $('#offre-duree').textContent = `Ton quiz gardé ${offre.mois} mois, jusqu’au ${leJourEtLAn(offre.jusquau)}, au lieu du ${leJour(quiz.expire)}`;
  $('#payer').textContent = `Payer ${enEuros(offre.centimes)}`;
}

$('#achat').addEventListener('submit', (evenement) => {
  evenement.preventDefault();
  pendant($('#payer'), async () => {
    const { url } = await gerer('acheter', { accord: $('#accord').checked });
    enCours.clear();                       // déjà prévenu par la page de paiement
    location.href = url;
  });
});

/** De retour de Stripe. C'est sa notification qui débloque : elle met un instant à arriver. */
async function attendreLePaiement() {
  for (let essai = 0; essai < 20 && !quiz.paye; essai += 1) {
    dire('Paiement reçu. On débloque ton quiz…');
    await new Promise((ok) => setTimeout(ok, 1500));
    await relever().catch(() => { /* au prochain essai */ });
  }
  dire(quiz.paye ? 'C’est débloqué. Merci !'
    : 'La confirmation tarde un peu. Laisse cette page ouverte : le quiz se débloquera tout seul.');
}

/* --- La voix --------------------------------------------------------------- */

const CLIPS_EN_MEME_TEMPS = 2;
let enregistre = false;

function rendreLaVoix() {
  const jeu = versLeJeu(quiz);
  const reste = clipsAFaire(jeu).length;
  $('#voix').hidden = !quiz.voix || !aDeviner || !jeu.questions.length || !globalThis.caches;
  if (enregistre) return;
  $('#faire-la-voix').hidden = !reste;
  $('#faire-la-voix').textContent = reste < clipsDuQuiz(jeu).length ? 'Enregistrer la suite' : 'Faire lire par Troy';
  $('#etat-voix').textContent = reste ? '' : '✔ Troy a tout enregistré. Lance la partie depuis cet appareil.';
}

/** Un clip à la fois et par ligne : interrompu, on reprend là où l'on en était. */
async function faireLaVoix() {
  const jeu = versLeJeu(quiz);
  const file = clipsAFaire(jeu);
  const total = file.length;
  let faits = 0;
  let panne = null;
  enregistre = true;
  // Sans quoi le jeu ignorerait ces clips : il ne garde que ceux d'un quiz installé.
  installerLePerso(jeu);
  const suivre = () => { $('#etat-voix').textContent = `Troy enregistre… ${faits} / ${total}. Garde cette page ouverte.`; };
  suivre();
  await Promise.all(Array.from({ length: CLIPS_EN_MEME_TEMPS }, async () => {
    while (file.length && !panne) {
      const clip = file.shift();
      try {
        await rangerUnClip(clip, await gerer('parler', { numero: clip.numero, quoi: clip.quoi, rang: clip.rang }));
        faits += 1;
        suivre();
      } catch (erreur) {
        panne = erreur;
      }
    }
  }));
  enregistre = false;
  rendreLaVoix();
  rendreLesEtapes();
  if (panne) throw panne;
}

/* --- Les actions ----------------------------------------------------------- */

async function copier(texte, dit) {
  try {
    await navigator.clipboard.writeText(texte);
    dire(dit);
  } catch {
    // Pas de presse-papiers sur une adresse non sécurisée : on montre le lien.
    prompt('À copier :', texte);
  }
}

function brancherLaGestion() {
  const lienDepot = `${location.origin}/anecdote/#${id}`;
  $('#lien-depot').textContent = lienDepot;
  $('#raconter').href = lienDepot;

  $('#partager').addEventListener('click', async () => {
    const message = invitation(quiz.personnes, lienDepot, quiz.nom, quiz.cloture?.fin);
    if (!navigator.share) { await copier(message, 'Message et lien copiés. Colle-les dans votre conversation.'); return; }
    // Le lien est dans le texte, et non à part : « Copier », dans le menu de
    // partage d'un téléphone, peut sinon n'emporter que l'adresse.
    await navigator.share({ text: message }).catch(() => { /* partage annulé */ });
  });
  $('#copier-cle').addEventListener('click', () => copier(location.href, 'Lien privé copié. Garde-le pour toi.'));

  $('#relire').addEventListener('click', () => pendant($('#relire'), async () => {
    if (!confirm('Lire les anecdotes ? Tu connaîtras les réponses : dans le jeu, tu marqueras la moyenne des autres.')) return;
    await gerer('lire');
    await relever();
  }));
  $('#trier').addEventListener('click', () => pendant($('#trier'), trier));
  $('#faire-la-voix').addEventListener('click', () => pendant($('#faire-la-voix'), faireLaVoix));
  $('#cloturer').addEventListener('click', () => pendant($('#cloturer'), async () => {
    quiz.ouvert = (await gerer('ouvrir', { ouvert: !quiz.ouvert })).ouvert;
    quiz.cloture = null;                   // l'heure de fin part avec
    rendreLesTotaux();
    dire(quiz.ouvert ? 'La récolte est rouverte.' : 'La récolte est fermée.');
  }));

  $('#jouer').addEventListener('click', () => {
    const jeu = versLeJeu(quiz);
    if (enCours.size && !confirm('Des questions ne sont pas enregistrées. Jouer sans elles ?')) return;
    try {
      installerLePerso(jeu);
    } catch {
      dire('Cet appareil refuse de garder les questions. Quitte la navigation privée.');
      return;
    }
    if (jeu.questions.length > MANCHES_MAX) alert(`Une partie compte ${MANCHES_MAX} questions au plus. Pour jouer les autres, touche « Une autre ! » à la fin.`);
    enCours.clear();
    location.href = `/jouer/?perso=${jeu.id}`;
  });

  $('#supprimer').addEventListener('click', () => pendant($('#supprimer'), async () => {
    if (!confirm(`Supprimer ce quiz et toutes ses anecdotes ? C’est définitif${quiz.paye ? ', et l’achat ne se reporte pas sur un autre quiz' : ''}.`)) return;
    await gerer('supprimer');
    oublierLePerso(quiz.pack);
    mesQuiz.retirer((q) => q.id === id);
    enCours.clear();
    location.href = '/quiz-perso/';
  }));

  // Les anecdotes arrivent d'autres téléphones, pendant qu'on prépare ici.
  setInterval(() => { if (!document.hidden) relever().catch(() => { /* au prochain tour */ }); }, RELEVE_MS);
  window.addEventListener('beforeunload', (evenement) => {
    if (enCours.size) evenement.preventDefault();
  });
}

async function demarrer() {
  if (!id) { rendreAccueil(); return; }
  try {
    await relever();
  } catch (erreur) {
    if (erreur.status === 404) mesQuiz.retirer((q) => q.id === id);
    rendreAccueil();
    dire(erreur.status === 403 && !cle ? 'Connecte-toi au compte qui a ce quiz, ou ouvre ton lien privé.' : erreur.message);
    return;
  }
  noterIci();
  // Un quiz d'avant les comptes obligatoires rejoint le compte tout seul.
  let dansMonCompte = !cle;
  if (cle && jeton) {
    dansMonCompte = await gerer('ranger').then(() => true, () => false);
  }
  $('#dans-le-compte').hidden = !dansMonCompte;
  $('#hors-compte').hidden = dansMonCompte;
  $('#copier-cle').hidden = !cle;
  brancherLaGestion();
  $('#gestion').hidden = false;
  if (retour) {
    // Rechargée, la page ne doit pas annoncer le paiement une seconde fois.
    history.replaceState(null, '', `/quiz-perso/#${id}${cle ? `.${cle}` : ''}`);
    if (retour === 'paye') attendreLePaiement();
    else {
      // Revenu sans payer : on lui montre l'offre, et la réduction s'il y en a une.
      // Pas de relance par courriel : l'adresse a été donnée pour se connecter.
      const promo = promoEnCours();
      dire(`Paiement annulé. Rien n’a été débité.${promo ? ` Le code ${promo.code} enlève ${promo.remise}.` : ''}`);
      if (!$('#offre').hidden) $('#payer').scrollIntoView({ block: 'center' });
    }
  }
}

window.addEventListener('hashchange', () => location.reload());
demarrer();
