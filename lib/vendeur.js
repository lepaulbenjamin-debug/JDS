// Qui vend. Ces valeurs s'affichent sur les mentions légales et les conditions
// de vente : elles viennent du propriétaire, et de personne d'autre.
//
// `null` veut dire « pas encore donné ». Tant qu'il en reste un, la vente refuse
// de s'ouvrir avec une clé Stripe réelle : on ne vend pas sans dire qui l'on est.

export const VENDEUR = {
  nom: null,                 // la société, ou prénom et nom de l'entrepreneur
  statut: null,              // « Entrepreneur individuel », « SAS au capital de … »
  siret: null,
  adresse: null,
  telephone: null,
  courriel: null,
  tva: null,                 // le numéro, ou « TVA non applicable, art. 293 B du CGI »
  directeur: null,           // de la publication
  mediateur: null,           // de la consommation : son nom et son site
};

export const vendeurComplet = (vendeur = VENDEUR) => Object.values(vendeur).every(Boolean);
