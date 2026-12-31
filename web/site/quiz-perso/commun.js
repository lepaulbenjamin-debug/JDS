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

/** « jeudi 31 décembre à 18:00 » : lu demain dans une conversation, « ce soir » serait faux. */
export const leJourEtLHeure = (date) => new Date(date).toLocaleString('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
});

/** Sur la page, l'heure suffit si c'est aujourd'hui. */
export const laFin = (date) => (new Date(date).toDateString() === new Date().toDateString()
  ? `à ${new Date(date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : leJourEtLHeure(date));

/** « 2 jours 3 h », « 2 h 05 min », puis « 4 min 09 s » dans la dernière heure. */
export function enClair(ms) {
  const secondes = Math.ceil(ms / 1000);
  const [j, h, m, sec] = [secondes / 86400, (secondes / 3600) % 24, (secondes / 60) % 60, secondes % 60].map(Math.floor);
  const deux = (n) => String(n).padStart(2, '0');
  if (j) return `${j} jour${j > 1 ? 's' : ''}${h ? ` ${h} h` : ''}`;
  if (h) return `${h} h ${deux(m)} min`;
  return m ? `${m} min ${deux(sec)} s` : `${sec} s`;
}

let battement = null;
/** Un seul compte à rebours par page. Il part de ce qu'il reste, pas de l'heure du téléphone. */
export function decompter(cloture, montrer, finir) {
  clearInterval(battement);
  if (!cloture) return;
  const terme = Date.now() + cloture.reste;
  const tour = () => {
    const reste = terme - Date.now();
    if (reste > 0) { montrer(reste); return; }
    clearInterval(battement);
    finir();
  };
  battement = setInterval(tour, 1000);
  tour();
}

const enumerer = (noms) => (noms.length > 1 ? `${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}` : noms[0]);

/**
 * Le message qui part avec le lien. Il doit se suffire : celui qui le reçoit ne
 * connaît ni le site ni le jeu, et un lien nu dans une conversation n'invite pas.
 */
export function invitation(personnes, lien, nom = '', fin = null) {
  const noms = personnes.map((p) => p.nom);
  const seule = noms.length === 1;
  const qui = noms.length <= 6 ? enumerer(noms) : 'chacun de nous';
  const quoi = 'un souvenir drôle, une gaffe, un petit exploit…';
  return [
    `🎉 Je prépare un quiz${nom ? `, « ${nom} »` : ` sur ${qui}`}, et j’ai besoin de toi !`,
    seule
      ? `Raconte une ou plusieurs anecdotes vraies sur ${qui} : ${quoi} J’en ferai des questions, avec de fausses réponses au milieu. Ensuite, on joue tous ensemble : à chacun de trouver la vraie !`
      : `Raconte une ou plusieurs anecdotes vraies sur les autres : ${quoi} Ensuite, on joue tous ensemble : il faudra deviner de qui parle chaque histoire !`,
    seule
      ? `🤫 N’en parle pas à ${qui}, c’est peut-être une surprise.`
      : '🤫 Personne d’autre que moi ne peut lire les anecdotes avant la partie : garde la surprise.',
    ...(fin ? [`⏳ Dernier délai pour raconter : ${leJourEtLHeure(fin)}.`] : []),
    `👉 Ça prend deux minutes, sans inscription :\n${lien}`,
  ].join('\n\n');
}

/**
 * De quoi équilibrer : qui a le moins d'anecdotes, dit sans gronder personne.
 * Rien à dire quand tout le monde est à égalité, ou que le quiz n'a qu'une vedette.
 */
export function pourEquilibrer(personnes) {
  const nombres = personnes.map((p) => p.nombre);
  const moins = Math.min(...nombres);
  if (moins === Math.max(...nombres)) return '';
  const noms = personnes.filter((p) => p.nombre === moins).slice(0, 3).map((p) => p.nom);
  const liste = enumerer(noms);
  return moins ? `Un peu plus sur ${liste} ?` : `Encore rien sur ${liste} !`;
}
