// Qui vend. Ces valeurs s'affichent sur les mentions légales et les conditions
// de vente : elles viennent du propriétaire, et de personne d'autre.
//
// `null` veut dire « pas encore donné ». Tant qu'il en reste un, la vente refuse
// de s'ouvrir avec une clé Stripe réelle : on ne vend pas sans dire qui l'on est.

export const VENDEUR = {
  nom: 'Benjamin Lepaul (CréaWeb Conseil)',
  statut: 'Entrepreneur individuel (EI)',
  siret: '804 460 921 00039',
  adresse: '17 rue Jules Ferry, 25600 Nommay, France',
  telephone: '07 69 07 90 53',
  courriel: 'contact@creawebconseil.fr',
  tva: 'TVA non applicable, art. 293 B du CGI',   // avec le mot « TVA » : la page n'ajoute rien
  directeur: 'Benjamin Lepaul',
  // La formule vient de leur convention, qui demande de n'afficher ni leur courriel ni leur téléphone.
  mediateur: 'Médiation Consommation Développement, en ligne sur www.medconsodev.eu, ou par courrier : c/o Centre d’Affaires Stéphanois, immeuble L’Horizon, esplanade de France, 3 rue J. Constant Milleret, 42000 Saint-Étienne',
};

export const vendeurComplet = (vendeur = VENDEUR) => Object.values(vendeur).every(Boolean);
