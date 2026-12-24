// La caisse de l'App Store, et celle de Google Play.
//
// Un seul module pour les deux : le plugin Android (`AchatsPlugin.kt`) porte le
// même nom et tient le même contrat que celui d'iOS. Deux choses seulement
// changent, plus bas : le relais doit savoir à qui poser la question, et un
// achat Google non confirmé sous trois jours est remboursé d'office.
//
// Sur iOS, tout contenu numérique vendu dans l'application passe obligatoirement
// par l'achat intégré — renvoyer vers un paiement web, même par un lien, fait
// refuser l'application. Ce module est donc le seul chemin d'achat de la
// version native, et il n'existe que là : sur le web, il se déclare absent et
// la boutique reste la vitrine qu'elle était.
//
// Le partage des rôles est le point important. Le plugin (`apple/AchatsPlugin.swift`)
// encaisse et rend le jeton SIGNÉ par Apple ; ce module le transmet tel quel au
// relais, qui vérifie la signature avant d'ouvrir quoi que ce soit
// (`lib/apple.js`). Rien de ce que dit l'appareil n'est cru sur parole : un
// achat validé côté téléphone se falsifierait en écrivant une ligne dans le
// stockage local.
//
// Le contrat, tenu par notre propre plugin :
//
//   getProducts({ productIds })  → { products: [{ id, price, title }] }
//   purchase({ productId })      → { transaction } | { cancelled } | { pending }
//   restorePurchases()           → { transactions: ['<jws>', …] }

const pont = () => globalThis.Capacitor?.Plugins?.Achats ?? null;

const surAndroid = () => globalThis.Capacitor?.getPlatform?.() === 'android';

/** Le nom de la caisse, pour les phrases affichées. */
export const nomBoutique = () => (surAndroid() ? 'Google Play' : 'l’App Store');

/** Vrai dans l'application native, faux partout ailleurs. */
export const disponible = () => Boolean(pont());

/**
 * Un abandon n'est pas une panne.
 *
 * Quelqu'un qui referme la feuille de paiement a changé d'avis ; lui afficher
 * une erreur, c'est lui dire que quelque chose s'est mal passé alors que non.
 * On distingue donc le renoncement du reste, plutôt que de le deviner en
 * lisant un message d'erreur.
 */
export class AchatAbandonne extends Error {
  constructor(enAttente = false) {
    super(enAttente
      ? 'Achat en attente d’autorisation. Il se débloquera tout seul.'
      : 'Achat abandonné.');
    this.name = 'AchatAbandonne';
    this.enAttente = enAttente;
  }
}

/**
 * Les prix affichés par l'App Store.
 *
 * Ce sont eux qu'il faut montrer, et non le prix écrit dans le catalogue : ils
 * arrivent dans la devise et le format du pays du compte, et ils suivent les
 * grilles tarifaires d'Apple. Une étiquette « 3,99 € » servie à un compte
 * canadien serait fausse — et c'est un motif de refus.
 */
export async function prixDuStore(produits) {
  const plugin = pont();
  if (!plugin || !produits.length) return new Map();
  try {
    const demande = plugin.getProducts({ productIds: produits });
    // Google Play réessaie seul pendant une demi-minute quand il ne répond pas,
    // et la page des packs resterait vide tout ce temps. Passé quatre secondes,
    // on la montre avec les prix du catalogue ; la feuille de paiement, elle,
    // affiche toujours le vrai.
    const { products } = await (surAndroid()
      ? Promise.race([demande, new Promise((_, non) => { setTimeout(non, 4000); })])
      : demande);
    return new Map((products ?? []).map((p) => [p.id, p.price]));
  } catch {
    return new Map();               // hors-ligne : le catalogue garde ses prix
  }
}

/**
 * Envoie des transactions au relais, qui les vérifie et rend la liste des packs
 * ouverts. Achat et restauration empruntent le même chemin : l'appli transmet
 * ce que StoreKit lui donne, le relais tranche.
 */
async function faireValider(transactions, licence, base) {
  const res = await fetch(new URL(`${base}/api/packs`, location.href), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ licence, transactions, ...(surAndroid() ? { boutique: 'google' } : {}) }),
    cache: 'no-store',
  });
  const charge = await res.json().catch(() => null);
  if (!res.ok) throw new Error(charge?.error ?? 'Achat non confirmé.');
  return charge;
}

// La feuille de paiement qui se referme fait « revenir » dans l'appli : sans ce
// drapeau, `rattraper` présenterait le même achat au même instant.
let achatOuvert = false;

/**
 * Acheter un pack.
 *
 * L'achat n'est acquis qu'une fois le relais d'accord : StoreKit peut très bien
 * confirmer un paiement que la vérification refuse ensuite — transaction d'une
 * autre application, produit retiré du catalogue. Ouvrir le pack sur la seule
 * foi de StoreKit reviendrait à s'en remettre à l'appareil.
 *
 * Si le paiement passe mais que l'appel au relais échoue, rien n'est perdu :
 * l'achat reste acquis chez Apple, et « Restaurer mes achats » le rattrape.
 * C'est aussi pour ça que ce bouton n'est pas une formalité.
 */
export async function acheter(produitApple, licence, base = '') {
  const plugin = pont();
  if (!plugin) throw new Error('Les achats ne sont pas disponibles ici.');

  achatOuvert = true;
  try {
    return await mener(plugin, produitApple, licence, base);
  } finally {
    achatOuvert = false;
  }
}

async function mener(plugin, produitApple, licence, base) {
  const { transaction, cancelled, pending } = await plugin.purchase({ productId: produitApple });
  if (cancelled) throw new AchatAbandonne(false);
  if (pending) throw new AchatAbandonne(true);
  if (!transaction) throw new Error(`Achat non confirmé par ${nomBoutique()}.`);
  if (!surAndroid()) return validerChezApple(transaction, licence, base);
  const resultat = await faireValider([transaction], licence, base);
  // Le relais répond 200 même quand il refuse une transaction : sans ce
  // contrôle, l'écran annoncerait un pack débloqué qui ne l'est pas.
  if (!resultat.accordes?.length) {
    throw new Error(resultat.refuses?.[0]?.raison ?? 'Achat non confirmé.');
  }
  return resultat;
}

/**
 * La même vérification, côté iPhone, où l'achat est déjà payé et clos.
 *
 * Refus du relais, panne ou réseau coupé : pour l'acheteur c'est la même chose,
 * et la seule phrase utile est celle qui dit quoi faire. La cause technique
 * reste attachée à l'erreur. Phrase courte : elle ne s'affiche que trois
 * secondes.
 */
async function validerChezApple(transaction, licence, base) {
  let cause;
  try {
    const resultat = await faireValider([transaction], licence, base);
    if (resultat?.accordes?.length) return resultat;
    cause = resultat?.refuses?.[0]?.raison;
  } catch (erreur) {
    cause = erreur;
  }
  throw new Error('Pack pas encore débloqué. Ne repaie pas : touche « Restaurer mes achats ».', { cause });
}

/**
 * Restaurer ses achats.
 *
 * Obligatoire chez Apple, et pas seulement pour la forme : nos packs sont
 * attachés à une licence d'appareil, donc changer de téléphone les perdrait.
 * StoreKit, lui, sait ce que ce compte a acheté — c'est de là que vient la
 * vérité, et cette fonction la redonne au relais.
 */
export async function restaurer(licence, base = '') {
  const plugin = pont();
  if (!plugin) throw new Error('Les achats ne sont pas disponibles ici.');

  const { transactions } = await plugin.restorePurchases();
  if (!transactions?.length) return { packs: [], accordes: [], refuses: [] };
  return faireValider(transactions, licence, base);
}

/**
 * Représenter au relais les achats qu'il n'a pas encore confirmés.
 *
 * Propre à Google Play : un paiement passé pendant une coupure de réseau, ou
 * accordé plus tard par un parent, serait REMBOURSÉ au bout de trois jours si
 * personne ne l'accusait. On ne peut pas attendre que quelqu'un pense à
 * « Restaurer mes achats » : l'appli le fait seule, au lancement et au retour.
 *
 * Rend les packs accordés, et une liste vide partout ailleurs que sur Android.
 */
export async function rattraper(licence, base = '') {
  const plugin = pont();
  if (!plugin || !surAndroid() || achatOuvert) return [];
  const { transactions } = await plugin.unacknowledgedPurchases();
  if (!transactions?.length) return [];
  return (await faireValider(transactions, licence, base)).accordes ?? [];
}
