# Identité visuelle — Quiz entre amis

Brief à donner à une IA générative d'images. Les prompts sont en anglais : tous
les modèles le comprennent mieux, et surtout ils suivent bien plus fidèlement
les codes hexadécimaux. Ce qui est entre crochets est à remplacer.

La palette n'est pas un choix à faire ici : elle est déjà dans
`web/quiz/styles.css`. Si elle change là-bas, ce document a tort.

**Depuis décembre 2026, tout le produit partage un décor** : un plateau de jeu
télévisé des années 70. Le site (`web/site/style.css`), le jeu et l'écran commun
(`web/quiz/styles.css`) utilisent les mêmes couleurs, les mêmes polices
(Shrikhand et Outfit, dans `web/quiz/polices/`) et les mêmes candidats
(`web/quiz/plateau.svg`). Le site prend ces fichiers sous `/jouer/`.

| Rôle | Hex |
|---|---|
| Fond | `#8f0f36`, halos `#a5113b` et `#bf2230` |
| Encadrés | `#5b0a2a` |
| Ombres portées | `#3f061d` |
| Titres, boutons, cadres | `#ffd23c` |
| Réponses | `#fff1b5` |
| Soleil et ampoules (décor seul) | `#ff8f1f`, `#ffb01f` |
| Juste | `#0b8746` |

## Le logo et l'icône

Trois joueurs autour d'un buzzer, dans une bulle, et le nom à droite. Fourni par
le propriétaire le 25 décembre 2026 sur fond violet, puis redessiné en vectoriel
et posé sur le bordeaux du jeu : les couleurs du produit n'ont pas changé.

- `web/quiz/logo.svg` : le logo complet, fond transparent, à poser sur du foncé.
- `assets/icon.svg` : le symbole seul, pour toutes les icônes.
- `assets/onglet.svg` : le buzzer et ses rayons, pour l'onglet du navigateur.

Après une retouche :

```sh
node scripts/icones.mjs
```

| Fichier engendré | Rôle |
|---|---|
| `assets/icon.png` | 1024 × 1024, sans alpha, pour l'App Store |
| `assets/splash.png`, `assets/splash-dark.png` | 2732 × 2732, le symbole à 38 % au centre |
| `ios/App/App/Assets.xcassets/` | les mêmes, là où Xcode les prend |
| `web/quiz/icons/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` | le site et l'écran d'accueil |
| `web/quiz/icons/icon-maskable-512.png` | le symbole à 86 %, pour le rognage d'Android |
| `web/quiz/icons/favicon.svg`, `favicon-96.png`, `web/site/favicon.ico` | l'onglet du navigateur |
| `web/site/og.png` | l'image affichée quand on partage un lien |

Pour Android, lancer ensuite `node scripts/icones-android.mjs`. Le jeu garde ses propres icônes dans `web/quiz/icons/`, et un
test vérifie qu'il ne va pas en chercher ailleurs.

## Ce qui est déjà fixé

| Visuel | Taille | Contrainte |
|---|---|---|
| Icône de l'app | 1024 × 1024 | Aucune transparence, coins carrés (iOS applique son masque), aucun texte |
| Écran de lancement | 2732 × 2732 | Motif au centre : tout le reste est rogné selon le téléphone |
| Icônes web | 192 · 512 · 180 | Déduites du 1024, plus une version « maskable » resserrée |
| Vignette d'un pack | 1024 × 1024 | Lisible à 96 px, sa taille réelle dans la boutique |
| Fond de capture | 1290 × 2796 | Vide au centre : la capture et le titre viennent par-dessus |

## Les visuels qui restent à produire

L'icône, l'écran de lancement et l'image de partage (`web/site/og.png`) sont
faits. Les trois images ci-dessous ne le
sont pas. Elles doivent tenir avec l'icône : même fond, mêmes couleurs, et pour
les vignettes de packs, le même cadrage d'une image à l'autre.

### Vignette du pack Spécial Noël — 1024 × 1024

```
Square cover art for a Christmas quiz pack, 1024x1024, flat vector
illustration. A stylised pine tree built from three simple triangles in deep
pine green, outlined in warm gold (#ffd23c), with a single gold star at the
top, standing on a deep burgundy ground (#8f0f36). A soft red-orange glow (#d0282f)
behind the tree, and a scatter of tiny gold dots like distant lights.
Minimal, geometric, festive but restrained — closer to a 1970s TV studio
than to wrapping paper.
No text, no letters, no Santa Claus, no branded characters, no snow globes.
```

### Vignette du pack Années 80-90 — 1024 × 1024

Même cadre, même fond, un objet à la place de l'autre : c'est ce qui fera que
les deux vignettes se ressemblent en rayon.

```
Square cover art for a 1980s-90s nostalgia quiz pack, 1024x1024, flat
vector illustration. A front view of an audio cassette, geometric and
simplified: body in dark plum (#5b0a2a), the two reels picked out in warm
gold (#ffd23c), on a deep burgundy ground (#8f0f36). Behind it, a faint
perspective grid receding toward a low horizon, drawn in thin orange lines —
retro, but restrained, no neon overload, no sunset.
Minimal, high contrast, generous margins.
No text, no letters, no brand logos, no characters.
```

### Fond des captures App Store — 1290 × 2796

L'image ne sert que de fond : la vraie capture d'écran du jeu et sa légende se
posent dessus.

```
Vertical background image, 1290x2796, for App Store screenshots.
Deep burgundy (#8f0f36) with a wide, very soft red-orange glow (#d0282f) in the
upper third, fading to plain burgundy at the bottom. Two or three enormous
and very faint concentric rings centred on the glow. A subtle fine film
grain over the whole image.
Nothing else at all: no objects, no devices, no phones, no text — a phone
screenshot and a caption will be placed on top later.
```

## Ce que le modèle voudra faire quand même

Ces consignes sont déjà dans les prompts, mais les modèles les perdent au bout
de quelques allers-retours. Si une image revient fautive, recoller la ligne.

- **Pas de texte, jamais.** Les modèles écrivent du faux français, et Apple
  déconseille de toute façon le nom dans l'icône.
- **Pas de coins arrondis** sur l'icône : iOS applique son propre masque, un
  arrondi dessiné donnerait un double bord.
- **Pas de transparence.** Un canal alpha fait échouer l'envoi sur l'App Store.
- **Pas de personnages sous droits** — ni Mickey, ni Mario, ni Pokémon. Le jeu
  *pose des questions* sur ces univers, il ne les montre pas.
- **Pas de mains, pas de visages** : c'est ce que les modèles ratent le plus, et
  une icône n'en a pas besoin.
- **Pas de pastiche** d'un jeu de société existant, boîte et logo compris.
- **Une seule idée par image.** Ce qui se lit à 60 px, c'est une forme et deux
  couleurs, pas trois objets bien dessinés.

## Que faire des fichiers reçus

1. **Vérifier en petit avant tout le reste.** Réduire l'icône à 60 px et la
   regarder à un bras de distance. Si l'on hésite sur ce que c'est, aucune
   retouche ne la sauvera : redemander quatre variantes avec « bolder shapes,
   fewer details ».

2. **Aplatir et mettre au format** toute image destinée à l'App Store : aucune
   transparence, taille exacte. L'icône n'est pas concernée, `scripts/icones.mjs`
   s'en charge.
