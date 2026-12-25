// Le tableau de bord. Le serveur rend treize mois de chiffres en une fois :
// changer de période ne redemande rien, « Actualiser » si.

import { connecte, demanderUnCode, ouvrirParCode, seDeconnecter } from '/jouer/js/compte.js';
import { THEMES } from '/jouer/js/questions.js';
import { appeler, dire, enEuros, pendant } from '/quiz-perso/commun.js';

const $ = (choix) => document.querySelector(choix);
const montrer = (choix, oui = true) => { $(choix).hidden = !oui; };
const jeton = () => { try { return localStorage.getItem('quizroom.jeton') ?? ''; } catch { return ''; } };

const nombre = (n) => n.toLocaleString('fr-FR');
const s = (n, un, des = `${un}s`) => `${nombre(n)} ${Math.abs(n) < 2 ? un : des}`;
const euros = (centimes) => (centimes < 0 ? `−${enEuros(-centimes)}` : enEuros(centimes));

function el(balise, attributs = {}, ...enfants) {
  const noeud = document.createElement(balise);
  for (const [nom, valeur] of Object.entries(attributs)) {
    if (nom === 'style') Object.assign(noeud.style, valeur);
    else noeud.setAttribute(nom, valeur);
  }
  noeud.append(...enfants.filter((e) => e != null && e !== ''));
  return noeud;
}

let recu = null;
let periode = 30;

/* --- Le temps ----------------------------------------------------------------- */

const enDate = (jour) => new Date(`${jour}T12:00:00Z`);
const decaler = (jour, n) => {
  const d = enDate(jour);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const leTexteDe = (jour, options) => enDate(jour).toLocaleDateString('fr-FR', { timeZone: 'UTC', ...options });
const jourEtMois = (jour) => leTexteDe(jour, { day: 'numeric', month: 'short' });

/** Les cases d'un graphique : des jours, ou des mois quand la période en compte douze. */
function lesCases() {
  if (periode === 365) {
    const [annee, mois] = recu.aujourdhui.split('-').map(Number);
    return Array.from({ length: 12 }, (_, i) => {
      const cle = new Date(Date.UTC(annee, mois - 12 + i, 1)).toISOString().slice(0, 7);
      return {
        cle,
        court: leTexteDe(`${cle}-01`, { month: 'short' }),
        long: leTexteDe(`${cle}-01`, { month: 'long', year: 'numeric' }),
      };
    });
  }
  return Array.from({ length: periode }, (_, i) => {
    const cle = decaler(recu.aujourdhui, i - periode + 1);
    return { cle, court: jourEtMois(cle), long: leTexteDe(cle, { weekday: 'long', day: 'numeric', month: 'long' }) };
  });
}

/** Le premier jour de la période affichée. */
const debut = () => (periode === 365 ? `${lesCases()[0].cle}-01` : decaler(recu.aujourdhui, 1 - periode));

const pendantLaPeriode = (jour) => jour >= debut() && jour <= recu.aujourdhui;
const justeAvant = (jour) => jour < debut() && jour >= decaler(debut(), -periode);

/* --- Les additions ------------------------------------------------------------- */

const compter = (evenement, garde = pendantLaPeriode) => Object.entries(recu.jours)
  .reduce((total, [jour, t]) => total + (garde(jour) ? t[evenement] ?? 0 : 0), 0);

/** Ce que chaque case du graphique vaut, à partir de `[jour, valeur]`. */
function parCase(paires) {
  const sommes = {};
  for (const [jour, n] of paires) {
    const cle = periode === 365 ? jour.slice(0, 7) : jour;
    sommes[cle] = (sommes[cle] ?? 0) + n;
  }
  return lesCases().map((c) => ({ ...c, valeur: sommes[c.cle] ?? 0 }));
}

/** « 4 les 7 jours d'avant ». Rien si l'on ne comptait pas encore, ou plus assez loin. */
function avant(valeur, depuis) {
  if (periode === 365 || (depuis && depuis > decaler(debut(), -periode))) return '';
  return `${valeur} les ${periode} jours d’avant`;
}

/* --- Les pièces ---------------------------------------------------------------- */

const carte = (titre, note, ...contenu) => el('section', { class: 'bloc-carte' },
  el('h2', {}, titre), note ? el('p', { class: 'discret' }, note) : null, ...contenu);

const tuile = (quoi, valeur, ...lignes) => el('section', { class: 'bloc-carte tuile' },
  el('p', { class: 'quoi' }, quoi), el('p', { class: 'valeur' }, valeur),
  ...lignes.filter(Boolean).map((l) => el('p', { class: 'discret' }, l)));

const panne = (texte) => el('p', { class: 'panne' }, texte);

function tableau(entetes, lignes) {
  const ligne = (balise, cases) => el('tr', {}, ...cases.map((c, i) =>
    el(balise, entetes[i].startsWith('#') ? { class: 'n' } : {}, c)));
  return el('div', { class: 'defile' }, el('table', {},
    el('thead', {}, ligne('th', entetes.map((e) => e.replace('#', '')))),
    el('tbody', {}, ...lignes.map((l) => ligne('td', l)))));
}

/** Un haut d'axe rond, dont la moitié l'est aussi : pas de graduation à « 2,5 comptes ». */
function plafond(max) {
  const dix = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 10].map((k) => k * dix).find((v) => v >= max);
}

function colonnes(cases, ecrire, { entier = true, axe = ecrire } = {}) {
  const max = Math.max(...cases.map((c) => c.valeur));
  if (max <= 0) return el('p', { class: 'discret' }, 'Rien sur cette période.');
  const haut = Math.max(plafond(max), entier ? 2 : 1);
  const pas = periode === 30 ? 7 : periode === 365 ? 3 : 2;

  const barres = el('div', { class: 'barres' }, ...cases.map((c, i) => {
    const barre = el('div', { class: 'barre' },
      c.valeur > 0 ? el('i', { style: { height: `max(3px, ${100 * c.valeur / haut}%)` } }) : null,
      // Compté depuis la fin : aujourd'hui porte toujours sa date.
      (cases.length - 1 - i) % pas ? null : el('span', {}, c.court));
    const lire = () => montrerLaBulle(barre, ecrire(c.valeur), c.long);
    barre.addEventListener('pointerenter', lire);
    barre.addEventListener('pointerdown', lire);
    barre.addEventListener('pointerleave', cacherLaBulle);
    return barre;
  }));
  return el('div', {},
    el('div', { class: 'colonnes', 'aria-hidden': 'true' },
      ...[0, haut / 2, haut].map((v) => el('div', { class: 'graduation', style: { bottom: `${100 * v / haut}%` } }, el('span', {}, axe(v)))),
      barres),
    el('details', {}, el('summary', {}, 'Voir les chiffres'),
      el('div', { class: 'chiffres-bruts' }, tableau([periode === 365 ? 'Mois' : 'Jour', '#Total'],
        cases.filter((c) => c.valeur).reverse().map((c) => [c.long, ecrire(c.valeur)])))));
}

function montrerLaBulle(barre, valeur, quand) {
  const bulle = $('#bulle');
  bulle.replaceChildren(el('b', {}, valeur), quand);
  bulle.hidden = false;
  const r = barre.getBoundingClientRect();
  const x = Math.min(Math.max(8, r.left + r.width / 2 - bulle.offsetWidth / 2), document.documentElement.clientWidth - bulle.offsetWidth - 8);
  bulle.style.left = `${x + scrollX}px`;
  bulle.style.top = `${r.top + scrollY - bulle.offsetHeight - 8}px`;
}
const cacherLaBulle = () => { $('#bulle').hidden = true; };

function rangees(liste, ecrire = nombre) {
  const max = Math.max(...liste.map((l) => l.valeur));
  if (!(max > 0)) return el('p', { class: 'discret' }, 'Rien pour l’instant.');
  return el('ul', { class: 'rangees' }, ...liste.map(({ nom, valeur }) => el('li', {},
    el('span', {}, nom), el('b', {}, ecrire(valeur)),
    el('div', { class: 'jauge' }, valeur ? el('i', { style: { width: `${100 * valeur / max}%` } }) : null))));
}

/* --- Le tableau ------------------------------------------------------------------ */

function lesVentes() {
  const { liste = [] } = recu.boutique;
  const ici = liste.filter((v) => pendantLaPeriode(v.jour));
  const payees = ici.filter((v) => v.etat === 'payee' || v.etat === 'remboursee');
  return {
    ici,
    payees,
    net: payees.reduce((t, v) => t + v.net, 0),
    rendues: payees.filter((v) => v.etat === 'remboursee').length,
    netAvant: liste.filter((v) => justeAvant(v.jour)).reduce((t, v) => t + v.net, 0),
  };
}

function lesTuiles(depuis) {
  const parties = compter('partie');
  const joueurs = compter('joueurs');
  const { base, boutique } = recu;
  const comptes = Object.entries(base?.comptes?.parJour ?? {});
  const somme = (garde) => comptes.reduce((t, [jour, n]) => t + (garde(jour) ? n : 0), 0);
  const v = lesVentes();
  return el('div', { class: 'rang quatre' },
    tuile('Parties à plusieurs', nombre(parties),
      parties ? `${s(joueurs, 'joueur')}, ${(joueurs / parties).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} par partie` : '',
      avant(nombre(compter('partie', justeAvant)), depuis)),
    boutique.erreur ? tuile('Ventes du site', '?', boutique.erreur)
      : tuile('Ventes du site', euros(v.net), `net, pour ${s(v.payees.length, 'achat')}${v.rendues ? `, dont ${s(v.rendues, 'remboursé')}` : ''}`,
        avant(euros(v.netAvant))),
    !base || base.erreur ? tuile('Nouveaux comptes', '?', base?.erreur ?? 'Pas de base branchée ici.')
      : tuile('Nouveaux comptes', nombre(somme(pendantLaPeriode)), `${nombre(base.comptes.total)} en tout`,
        avant(nombre(somme(justeAvant)))),
    tuile('Quiz personnalisés créés', nombre(compter('perso')), s(compter('anecdote'), 'anecdote reçue', 'anecdotes reçues'),
      avant(nombre(compter('perso', justeAvant)), depuis)));
}

function lesGraphiques() {
  const { base, boutique } = recu;
  const quand = periode === 365 ? 'par mois' : 'par jour';
  return el('div', { class: 'rang trois' },
    carte('Parties', `À plusieurs, ${quand}`,
      colonnes(parCase(Object.entries(recu.jours).map(([j, t]) => [j, t.partie ?? 0])), (n) => s(n, 'partie'), { axe: nombre })),
    carte('Ventes', `Sur le site ${quand}, sans les remboursées`, boutique.erreur ? panne(boutique.erreur)
      : colonnes(parCase(boutique.liste.filter((v) => v.etat === 'payee').map((v) => [v.jour, v.centimes])), euros,
        { entier: false, axe: (c) => `${nombre(c / 100)} €` })),
    carte('Comptes', `Créés ${quand}`, !base || base.erreur ? panne(base?.erreur ?? 'Pas de base branchée ici.')
      : colonnes(parCase(Object.entries(base.comptes.parJour)), (n) => s(n, 'compte'), { axe: nombre })));
}

const ETATS = { payee: 'Payé', remboursee: 'Remboursé' };

function laBoutique() {
  const { boutique } = recu;
  if (boutique.erreur) return carte('La boutique du site', '', panne(boutique.erreur));
  if (!boutique.mode) return carte('La boutique du site', '', panne('La vente est fermée.'));
  const { ici, payees } = lesVentes();
  const produits = {};
  for (const v of payees) {
    const p = produits[v.nom] ??= { vendus: 0, rendus: 0, net: 0 };
    p.vendus += 1;
    p.rendus += v.etat === 'remboursee' ? 1 : 0;
    p.net += v.net;
  }
  const lignes = Object.entries(produits).sort(([, a], [, b]) => b.vendus - a.vendus);
  const dernieres = payees.toSorted((a, b) => b.date - a.date).slice(0, 10);
  return carte('La boutique du site',
    `${s(ici.length, 'page de paiement ouverte', 'pages de paiement ouvertes')}, ${s(payees.length, 'payée')}.`
      + `${boutique.mode === 'test' ? ' Mode test\u00a0: argent factice.' : ''}${boutique.incomplet ? ' Les plus anciennes ne sont pas comptées.' : ''}`,
    lignes.length ? tableau(['Article', '#Vendus', '#Rendus', '#Net'],
      lignes.map(([nom, p]) => [nom, nombre(p.vendus), nombre(p.rendus), euros(p.net)])) : null,
    dernieres.length ? el('details', {}, el('summary', {}, 'Les derniers achats'),
      tableau(['Date', 'Article', 'État', '#Prix'], dernieres.map((v) => [
        new Date(v.date).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
        v.nom, ETATS[v.etat], euros(v.centimes)]))) : null,
    el('p', { class: 'discret' }, 'Le net enlève les frais de Stripe, qu’il garde aussi sur un remboursement.'));
}

function lAppli() {
  const ventes = {};
  for (const [jour, evenements] of Object.entries(recu.jours)) {
    if (!pendantLaPeriode(jour)) continue;
    for (const [nom, n] of Object.entries(evenements)) {
      const lu = /^vente-(iphone|android):(.+)$/.exec(nom);
      if (!lu) continue;
      (ventes[recu.noms[lu[2]] ?? lu[2]] ??= { iphone: 0, android: 0 })[lu[1]] += n;
    }
  }
  const lignes = Object.entries(ventes);
  return carte('Les achats dans l’appli', 'Le nombre seulement\u00a0: les montants et les remboursements sont chez Apple et Google.',
    lignes.length ? tableau(['Pack', '#iPhone', '#Android'], lignes.map(([nom, v]) => [nom, nombre(v.iphone), nombre(v.android)]))
      : el('p', { class: 'discret' }, 'Aucun sur cette période.'),
    el('p', { class: 'liens' },
      el('a', { href: 'https://appstoreconnect.apple.com/trends', rel: 'noopener' }, 'Ventes iPhone'),
      el('a', { href: 'https://play.google.com/console', rel: 'noopener' }, 'Ventes Android')));
}

function lesParties() {
  const parties = compter('partie');
  const finies = compter('finie');
  return carte('Où l’on joue', 'L’appareil qui a créé la partie. Les parties en solo ne sont pas comptées\u00a0: elles se jouent sans réseau.',
    rangees([
      { nom: 'Le site', valeur: compter('partie-site') },
      { nom: 'L’appli iPhone', valeur: compter('partie-iphone') },
      { nom: 'L’appli Android', valeur: compter('partie-android') },
    ]),
    parties ? tableau(['En détail', '#Parties'], [
      ['Salons ouverts', nombre(compter('salon'))],
      ['Parties lancées', nombre(parties)],
      ['Jouées jusqu’au podium', nombre(finies)],
      ['Avec un quiz personnalisé', nombre(compter('partie-perso'))],
    ]) : null);
}

function lesThemes() {
  const { base, noms } = recu;
  if (!base || base.erreur) return carte('Les thèmes préférés', '', panne(base?.erreur ?? 'Pas de base branchée ici.'));
  const nomDe = (id) => THEMES.find((t) => t.id === id)?.nom ?? noms[id];
  const liste = Object.entries(base.themes).filter(([id]) => nomDe(id))
    .map(([id, t]) => ({ nom: nomDe(id), valeur: t.manches, bonnes: t.bonnes }))
    .sort((a, b) => b.valeur - a.valeur);
  return carte('Les thèmes préférés', 'Questions jouées depuis le début, par les joueurs qui ont un compte.',
    rangees(liste.slice(0, 8)),
    liste.length ? el('details', {}, el('summary', {}, 'Bonnes réponses par thème'),
      tableau(['Thème', '#Questions', '#Bonnes'], liste.map((t) => [t.nom, nombre(t.valeur),
        t.valeur ? `${Math.round(100 * t.bonnes / t.valeur)} %` : '']))) : null);
}

function leReste() {
  const { base } = recu;
  return carte('Et aussi', '', el('div', { class: 'rang' }, tableau(['Sur la période', '#Total'], [
      ['Messages reçus par le formulaire', nombre(compter('message'))],
      ['Codes cadeau utilisés', nombre(compter('code'))],
    ]),
    base && !base.erreur ? tableau(['En ce moment', '#Total'], [
      ['Comptes qui ont fini une partie', nombre(base.comptes.ontJoue)],
      ['Quiz personnalisés conservés', nombre(base.persos.total)],
      ['Dont payés', nombre(base.persos.payes)],
    ]) : null),
    el('p', { class: 'discret' }, 'Les visites du site ne sont pas mesurées\u00a0: nous promettons de ne suivre personne.'),
    el('p', { class: 'liens' },
      el('a', { href: 'https://search.google.com/search-console', rel: 'noopener' }, 'Clics venus de Google'),
      el('a', { href: 'https://dashboard.stripe.com/payments', rel: 'noopener' }, 'Paiements Stripe')));
}

function dessiner() {
  for (const b of document.querySelectorAll('[data-periode]')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.periode) === periode));
  }
  cacherLaBulle();
  if (recu.jours.erreur) recu = { ...recu, jours: {}, sansCompteurs: recu.jours.erreur };
  const depuis = Object.keys(recu.jours).sort()[0] ?? recu.aujourdhui;
  const note = recu.sansCompteurs ? panne(recu.sansCompteurs)
    : depuis > debut() ? el('p', { class: 'discret' },
      `Les parties et les quiz personnalisés sont comptés depuis le ${leTexteDe(depuis, { day: 'numeric', month: 'long', year: 'numeric' })}. Les ventes et les comptes le sont depuis toujours.`) : null;
  $('#tableau').replaceChildren(...[
    note, lesTuiles(depuis), lesGraphiques(),
    el('div', { class: 'rang' }, laBoutique(), lesParties()),
    el('div', { class: 'rang' }, lesThemes(), lAppli()),
    leReste(),
  ].filter(Boolean));
}

/* --- Entrer, sortir --------------------------------------------------------------- */

async function charger() {
  montrer('#entree', false);
  if (!connecte()) { demanderDEntrer(); return; }
  montrer('#attente', !recu);
  try {
    recu = await appeler('lire', {}, jeton(), '/api/admin');
    dessiner();
    montrer('#tableau');
    montrer('#reglages');
    montrer('#sortir');
  } catch (erreur) {
    if (erreur.status !== 401 && erreur.status !== 403) throw erreur;
    // Le compte ouvert sur cet appareil n'est peut-être que celui du joueur.
    dire(erreur.message);
    demanderDEntrer();
  } finally {
    montrer('#attente', false);
  }
}

function demanderDEntrer() {
  recu = null;
  $('#tableau').replaceChildren();
  for (const choix of ['#tableau', '#reglages', '#attente', '#code']) montrer(choix, false);
  montrer('#sortir', connecte());
  montrer('#entree');
  montrer('#courriel');
}

const soumettre = (choix, geste) => $(choix).addEventListener('submit', (event) => {
  event.preventDefault();
  pendant($(`${choix} [type="submit"]`), geste);
});

soumettre('#courriel', async () => {
  await demanderUnCode($('#email').value.trim());
  $('#chiffres').value = '';
  montrer('#courriel', false);
  montrer('#code');
  $('#chiffres').focus();
});
soumettre('#code', async () => {
  await ouvrirParCode($('#email').value.trim(), $('#chiffres').value.trim());
  await charger();
});
$('#autre-adresse').addEventListener('click', demanderDEntrer);
$('#sortir').addEventListener('click', (e) => pendant(e.currentTarget, async () => { await seDeconnecter(); demanderDEntrer(); }));
$('#actualiser').addEventListener('click', (e) => pendant(e.currentTarget, async () => { await charger(); if (recu) dire('Chiffres à jour.'); }));
for (const bouton of document.querySelectorAll('[data-periode]')) {
  bouton.addEventListener('click', () => { periode = Number(bouton.dataset.periode); dessiner(); });
}

try { await charger(); } catch (erreur) { $('#attente').textContent = erreur.message; montrer('#attente'); }
