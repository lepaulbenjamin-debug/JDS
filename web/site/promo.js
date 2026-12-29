// La réduction du moment, sur le quiz personnalisé. Elle s'affiche dans chaque
// `data-promo` et disparaît toute seule, à l'heure où le code expire chez Stripe.
//
// Ce fichier n'accorde rien : le code se crée dans Stripe, qui fait le calcul.
// Changer l'un sans l'autre promettrait une réduction refusée au paiement.
// Pour la prochaine, changer ces lignes ; `null` pour ne rien afficher.

const PROMO = {
  code: 'REVEILLON',
  remise: '3 €',
  prix: '6,99 €',
  jour: '1er janvier',
  fin: Date.parse('2027-01-02T00:00:00+01:00'),
};

export const promoEnCours = (maintenant = Date.now()) => (PROMO && maintenant < PROMO.fin ? PROMO : null);

export function afficherLaPromo(racine = document) {
  const promo = promoEnCours();
  for (const zone of racine.querySelectorAll('[data-promo]')) {
    zone.hidden = !promo;
    if (!promo) continue;
    const code = document.createElement('strong');
    code.textContent = promo.code;
    zone.replaceChildren('Avec le code ', code,
      `, ${promo.remise} de moins : ${promo.prix} jusqu’au ${promo.jour}. À saisir sur la page de paiement.`);
  }
}

if (typeof document !== 'undefined') afficherLaPromo();
