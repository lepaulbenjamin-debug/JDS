// Ce que partagent les deux pages du quiz personnalisé et la page des packs.

/** Un appel à l'API. Tout en POST : l'identifiant ne doit pas finir dans une adresse. */
export async function appeler(action, donnees = {}, jeton = '', adresse = '/api/anecdotes') {
  let res;
  try {
    res = await fetch(adresse, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(jeton ? { authorization: `Bearer ${jeton}` } : {}),
      },
      body: JSON.stringify({ ...donnees, action }),
    });
  } catch {
    throw new Error('Pas de connexion. Réessaie dans un instant.');
  }
  const recu = await res.json().catch(() => null);
  if (!res.ok || !recu) {
    throw Object.assign(new Error(recu?.error ?? 'Le site ne répond pas. Réessaie.'), { status: res.status });
  }
  return recu;
}

let minuteur = null;
export function dire(texte) {
  const zone = document.querySelector('#message');
  zone.textContent = texte;
  clearTimeout(minuteur);
  minuteur = setTimeout(() => { zone.textContent = ''; }, 5000);
}

/** Une petite liste gardée sur cet appareil. Illisible ou refusée, elle est vide. */
export function carnet(cle) {
  const lire = () => {
    try {
      return JSON.parse(localStorage.getItem(cle) ?? '[]').filter((e) => e.expire > Date.now());
    } catch {
      return [];
    }
  };
  const ecrire = (liste) => {
    try { localStorage.setItem(cle, JSON.stringify(liste)); } catch { /* navigation privée */ }
  };
  return {
    lire,
    ajouter: (entree) => ecrire([...lire(), entree]),
    retirer: (garde) => ecrire(lire().filter((e) => !garde(e))),
  };
}

/** Occupé le temps d'un geste : un double tap n'envoie pas deux fois. */
export async function pendant(bouton, geste) {
  if (bouton.disabled) return;
  bouton.disabled = true;
  try {
    await geste();
  } catch (erreur) {
    dire(erreur.message);
  } finally {
    bouton.disabled = false;
  }
}

/** « 9,99 € », avec une espace ordinaire : l'insécable fait un trou dans la police des titres. */
export const enEuros = (centimes) => `${(centimes / 100).toFixed(2).replace('.', ',')} €`;

export const leJourEtLAn = (date) => new Date(date).toLocaleDateString('fr-FR', {
  day: 'numeric', month: 'long', year: 'numeric',
});

export const leJour = (date) => new Date(date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

/**
 * De quoi équilibrer : qui a le moins d'anecdotes, dit sans gronder personne.
 * Rien à dire quand tout le monde est à égalité, ou que le quiz n'a qu'une vedette.
 */
export function pourEquilibrer(personnes) {
  const nombres = personnes.map((p) => p.nombre);
  const moins = Math.min(...nombres);
  if (moins === Math.max(...nombres)) return '';
  const noms = personnes.filter((p) => p.nombre === moins).slice(0, 3).map((p) => p.nom);
  const liste = noms.length > 1 ? `${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}` : noms[0];
  return moins ? `Un peu plus sur ${liste} ?` : `Encore rien sur ${liste} !`;
}
