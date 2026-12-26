// Dicter au lieu d'écrire, avec la reconnaissance vocale du navigateur.
//
// Le son ne passe jamais par nous : le navigateur le confie à son propre service
// (Google pour Chrome, Apple pour Safari) et ne rend que du texte. Là où elle
// n'existe pas, `creerLaDictee` rend null et la page garde son clavier.
//
// Une phrase à la fois, relancée tant qu'on parle : le mode continu répète des
// morceaux entiers sur Android. Une écoute où rien ne s'est dit arrête tout.

const PANNES = {
  'not-allowed': 'Le micro est bloqué. Autorise-le pour ce site, ou sers-toi du micro de ton clavier.',
  'service-not-allowed': 'La dictée est coupée sur cet appareil. Sers-toi du micro de ton clavier.',
  'audio-capture': 'Aucun micro trouvé. Écris ton anecdote au clavier.',
  network: 'La dictée ne répond pas. Réessaie, ou écris au clavier.',
  'language-not-supported': 'La dictée en français n’est pas disponible ici. Écris au clavier.',
};
const MUETTE = 'Je n’ai rien entendu. Réessaie, plus près du micro.';
const PATIENCE_MS = 1500;                  // certains navigateurs n'annoncent pas la fin

/** Ce qui vient d'être dit, à la suite de ce qui est déjà écrit. */
export function ajouterLeDit(avant, dit) {
  const propre = dit.replace(/\s+/g, ' ').trim();
  if (!propre) return avant;
  const debut = avant.trimEnd();
  const phrase = !debut || /[.!?…]$/.test(debut)
    ? propre[0].toLocaleUpperCase('fr') + propre.slice(1) : propre;
  return debut ? `${debut} ${phrase}` : phrase;
}

/**
 * `lire` et `ecrire` touchent au champ ; `changer(enCours)` suit l'écoute ;
 * `finir(message, entendu)` arrive une seule fois, message vide si tout va bien.
 */
export function creerLaDictee({
  Reconnaissance = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition,
  max, lire, ecrire, changer, finir,
}) {
  if (!Reconnaissance) return null;
  let ecoute = null;                       // l'écoute en cours ; les autres n'ont plus la parole
  let entendu = false;
  let voulue = false;
  let minuteur = null;

  const clore = (message = '') => {
    if (!ecoute) return;
    const finie = ecoute;
    ecoute = null;
    voulue = false;
    clearTimeout(minuteur);
    try { finie.abort(); } catch { /* déjà finie */ }
    changer(false);
    finir(message, entendu);
  };

  const ecouter = () => {
    const moi = new Reconnaissance();
    const avant = lire();
    let dit = '';
    let panne = '';
    Object.assign(moi, { lang: 'fr-FR', continuous: false, interimResults: true, maxAlternatives: 1 });
    moi.onresult = ({ results }) => {
      if (moi !== ecoute) return;
      dit = Array.from(results, (r) => r[0].transcript).join(' ');
      if (!dit.trim()) return;
      entendu = true;
      const texte = ajouterLeDit(avant, dit);
      ecrire(texte);
      // Rien n'est coupé : la chute compte. Mais inutile d'en écouter plus.
      if (texte.length > max) arreter();
    };
    moi.onerror = ({ error }) => { panne = error; };
    moi.onend = () => {
      if (moi !== ecoute) return;
      if (PANNES[panne]) clore(PANNES[panne]);
      else if (voulue && dit.trim()) relancer();
      else clore(entendu || !voulue ? '' : MUETTE);
    };
    ecoute = moi;
    moi.start();
  };

  // Un navigateur peut refuser une relance sans nouveau geste : ce qui est dit reste.
  const relancer = () => {
    try { ecouter(); } catch { clore(entendu ? '' : PANNES.network); }
  };

  function arreter() {
    if (!ecoute || !voulue) return;
    voulue = false;
    try { ecoute.stop(); } catch { /* pas encore partie */ }
    minuteur = setTimeout(() => clore(), PATIENCE_MS);
  }

  return {
    get enCours() { return Boolean(ecoute); },
    commencer() {
      if (ecoute) return;
      entendu = false;
      voulue = true;
      changer(true);
      relancer();
    },
    arreter,
    /** Tout de suite, sans attendre les derniers mots. */
    couper: () => clore(),
  };
}
