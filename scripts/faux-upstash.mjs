// Une base Upstash de poche, pour essayer ce qui la lit d'un bout à l'autre.
//
// Les autres tests se contentent du stockage en mémoire de chaque module. Le
// tableau de bord, lui, lit d'un coup ce que tous ont écrit : il lui faut une
// vraie base commune, donc une fausse.

export function fauxUpstash() {
  const cles = new Map();
  const table = (cle) => cles.get(cle) ?? (cles.set(cle, new Map()), cles.get(cle));
  const plat = (cle) => [...(cles.get(cle) ?? new Map())].flat();
  const commandes = {
    GET: (cle) => cles.get(cle) ?? null,
    MGET: (...liste) => liste.map((cle) => cles.get(cle) ?? null),
    SET: (cle, valeur) => { cles.set(cle, valeur); return 'OK'; },
    DEL: (...liste) => liste.filter((cle) => cles.delete(cle)).length,
    EXISTS: (cle) => Number(cles.has(cle)),
    INCRBY: (cle, n) => { cles.set(cle, String(Number(cles.get(cle) ?? 0) + Number(n))); return Number(cles.get(cle)); },
    EXPIRE: () => 1,
    EXPIREAT: () => 1,
    HSET: (cle, ...champs) => { for (let i = 0; i < champs.length; i += 2) table(cle).set(champs[i], champs[i + 1]); return 1; },
    HGETALL: plat,
    HMGET: (cle, ...champs) => champs.map((c) => cles.get(cle)?.get(c) ?? null),
    HDEL: (cle, ...champs) => champs.filter((c) => cles.get(cle)?.delete(c)).length,
    HINCRBY: (cle, champ, n) => { table(cle).set(champ, String(Number(table(cle).get(champ) ?? 0) + Number(n))); return 1; },
    SADD: (cle, membre) => { const neuf = !table(cle).has(membre); table(cle).set(membre, 1); return Number(neuf); },
    SREM: (cle, membre) => Number(Boolean(cles.get(cle)?.delete(membre))),
    SMEMBERS: (cle) => [...(cles.get(cle)?.keys() ?? [])],
    RPUSH: (cle, valeur) => { cles.set(cle, [...(cles.get(cle) ?? []), valeur]); return 1; },
    LTRIM: (cle, debut, fin) => {
      const liste = cles.get(cle) ?? [];
      const reste = liste.slice(Number(debut), Number(fin) === -1 ? undefined : Number(fin) + 1);
      if (reste.length) cles.set(cle, reste); else cles.delete(cle);
      return 'OK';
    },
    LRANGE: (cle) => cles.get(cle) ?? [],
    // Deux clés par page : la boucle du lecteur doit vraiment tourner.
    SCAN: (curseur) => {
      const toutes = [...cles.keys()];
      const suite = Number(curseur) + 2;
      return [String(suite < toutes.length ? suite : 0), toutes.slice(Number(curseur), suite)];
    },
  };
  const jouer = ([nom, ...args]) => {
    if (!commandes[nom]) throw new Error(`commande inconnue : ${nom}`);
    return commandes[nom](...args);
  };
  return {
    cles,
    repondre(url, { body }) {
      const demande = JSON.parse(body);
      return String(url).endsWith('/pipeline')
        ? Response.json(demande.map((c) => ({ result: jouer(c) })))
        : Response.json({ result: jouer(demande) });
    },
  };
}
