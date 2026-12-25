// La boutique du site : choisir un pack, se connecter, payer.
//
// Tout ce qui compte se passe au serveur : le prix, ce que le compte possède, et
// l'ouverture du pack, qui attend l'annonce de Stripe et non le retour ici.

import { connecte, demanderUnCode, ouvrirParCode, seDeconnecter } from '/jouer/js/compte.js';
import { adopterLaLicence } from '/jouer/js/packs.js';
import { appeler, dire, enEuros, pendant } from '/quiz-perso/commun.js';

const $ = (choix) => document.querySelector(choix);
const montrer = (choix, oui = true) => { $(choix).hidden = !oui; };
const nomDe = (id) => $(`[data-article="${CSS.escape(id)}"] h2`)?.textContent ?? 'Ton pack';

const jeton = () => { try { return localStorage.getItem('quizroom.jeton') ?? ''; } catch { return ''; } };
const boutique = (action, donnees) => appeler(action, donnees, connecte() ? jeton() : '', '/api/boutique');

let etat = null;
let choisi = null;         // l'article qu'on achète, ou null si l'on vient se connecter

/* --- La vitrine ------------------------------------------------------------- */

async function rafraichir() {
  etat = await boutique('voir');
  // La même licence que dans le jeu : le pack y sera, sans se reconnecter.
  if (etat.compte) adopterLaLicence(etat.compte.licence);
  montrer('#fermee', !etat.mode);
  montrer('#deja-client', !etat.compte);
  montrer('#connecte', Boolean(etat.compte));
  if (etat.compte) {
    const sortir = Object.assign(document.createElement('button'), {
      type: 'button', className: 'lien-bouton', textContent: 'Changer de compte',
    });
    sortir.addEventListener('click', () => pendant(sortir, async () => { await seDeconnecter(); await rafraichir(); }));
    $('#connecte').replaceChildren(`Connecté : ${etat.compte.email ?? 'ton compte'}. `, sortir);
  }
  for (const article of etat.articles) {
    const carte = $(`[data-article="${CSS.escape(article.id)}"]`);
    if (!carte) continue;
    carte.querySelector('.bouton').hidden = !etat.mode || article.possede;
    carte.querySelector('.possede').hidden = !article.possede;
  }
}

/* --- Acheter ---------------------------------------------------------------- */

function etape(laquelle) {
  $('#message').textContent = '';          // l'erreur d'avant ne vaut plus
  for (const choix of ['#courriel', '#code', '#paiement']) montrer(choix, choix === laquelle);
}

function ouvrir(id) {
  choisi = etat.articles.find((a) => a.id === id) ?? null;
  $('#achat-titre').textContent = choisi ? nomDe(id) : 'Se connecter';
  $('#courriel-raison').textContent = choisi
    ? 'Ton compte garde ton pack et le rend sur tous tes appareils. Pas de mot de passe : un code suffit.'
    : 'Avec l’adresse de ton compte. Pas de mot de passe : un code suffit.';
  if (etat.compte && choisi) preparerLePaiement(); else etape('#courriel');
  // La réponse à un tap doit passer devant la fenêtre, pas derrière.
  $('#achat').append($('#message'));
  $('#achat').showModal();
}

function preparerLePaiement() {
  $('#pour-qui').textContent = etat.compte.email ?? 'connecté sur cet appareil';
  $('#payer').textContent = `Payer ${enEuros(choisi.centimes)}`;
  $('#accord').checked = false;
  // Dit avant de payer, et non après.
  const unite = etat.articles.find((a) => a.nombre === 1)?.centimes ?? 0;
  const separement = (choisi.nombre - choisi.deja) * unite;
  $('#deja').textContent = !choisi.deja ? ''
    : `Tu as déjà ${choisi.deja} de ces ${choisi.nombre} packs, et le prix reste le même.${
      separement < choisi.centimes ? ` Les autres te coûteraient ${enEuros(separement)} à l’unité.` : ''}`;
  montrer('#deja', Boolean(choisi.deja));
  etape('#paiement');
}

$('#achat').addEventListener('close', () => document.body.append($('#message')));
$('#fermer').addEventListener('click', () => $('#achat').close());
$('#se-connecter').addEventListener('click', () => ouvrir(null));
for (const bouton of document.querySelectorAll('[data-acheter]')) {
  bouton.addEventListener('click', () => ouvrir(bouton.dataset.acheter));
}

const soumettre = (choix, geste) => $(choix).addEventListener('submit', (event) => {
  event.preventDefault();
  pendant($(`${choix} [type="submit"]`), geste);
});

soumettre('#courriel', async () => {
  const email = $('#email').value.trim();
  await demanderUnCode(email);
  $('#code-adresse').textContent = email;
  $('#chiffres').value = '';
  etape('#code');
  $('#chiffres').focus();
});

$('#autre-adresse').addEventListener('click', () => etape('#courriel'));

soumettre('#code', async () => {
  await ouvrirParCode($('#email').value.trim(), $('#chiffres').value.trim());
  await rafraichir();
  choisi = choisi && etat.articles.find((a) => a.id === choisi.id);
  if (choisi && !choisi.possede) { preparerLePaiement(); return; }
  $('#achat').close();
  dire(choisi ? 'Bonne nouvelle : tu l’avais déjà.' : 'Te voilà connecté.');
});

soumettre('#paiement', async () => {
  const { url } = await boutique('acheter', { article: choisi.id, accord: $('#accord').checked });
  location.href = url;
});

/* --- Au retour de Stripe ---------------------------------------------------- */

const pause = (ms) => new Promise((suite) => { setTimeout(suite, ms); });

async function attendreLePack(id) {
  montrer('#achete');
  montrer('#achete-jouer', false);
  $('#achete-texte').textContent = 'Paiement reçu. On débloque ton achat…';
  for (let essai = 0; essai < 20; essai += 1) {
    if (etat.articles.find((a) => a.id === id)?.possede) {
      $('#achete-texte').textContent = `✔ ${nomDe(id)} : c’est à toi. Merci !`;
      $('#achete-jouer').href = `/jouer/?pack=${encodeURIComponent(id)}`;
      montrer('#achete-jouer');
      return;
    }
    await pause(1500);
    await rafraichir().catch(() => {});
  }
  $('#achete-texte').textContent = 'C’est plus long que prévu. Ton paiement est bien enregistré : '
    + 'recharge cette page dans quelques minutes, ou écris-nous si rien ne bouge.';
}

// Revenir en arrière depuis Stripe rend la page telle quelle, bouton éteint compris.
window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });

const retour = new URLSearchParams(location.search);
if (retour.has('retour')) history.replaceState(null, '', location.pathname);
try {
  await rafraichir();
  if (retour.get('retour') === 'annule') dire('Paiement annulé. Rien n’a été débité.');
  if (retour.get('retour') === 'paye') await attendreLePack(retour.get('article'));
} catch (erreur) {
  dire(erreur.message);
}
