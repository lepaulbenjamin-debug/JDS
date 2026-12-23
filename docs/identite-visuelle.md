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

**L'icône, l'écran de démarrage et les prompts ci-dessous datent de l'ancienne
palette**, sombre et indigo (`#0f1116`, `#6366f1`, or `#f5c518`). Ils restent en
place tant qu'une nouvelle icône n'est pas choisie.

## L'icône : retenue

Une bulle de dialogue portant le nom du jeu, posée devant quatre pupitres —
indigo, vert, or, rouge, les couleurs de l'interface. Elle est en place :

| Fichier | Rôle |
|---|---|
| `assets/icon.png` | 1024 × 1024, sans alpha — la source de tout le reste |
| `assets/splash.png`, `assets/splash-dark.png` | 2732 × 2732, motif à 38 % au centre |
| `web/quiz/icons/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` | le site et l'écran d'accueil |
| `web/quiz/icons/icon-maskable-512.png` | motif à 72 %, pour le rognage d'Android |

Les icônes ont longtemps été empruntées au compteur de points, qui partageait
ce dépôt : elles vivaient dans un `web/icons/` commun, et y déposer celles du
quiz changeait l'icône du compteur sur tous les écrans d'accueil où il était
installé. Chacun a désormais les siennes, et un test vérifie que le quiz ne va
plus les chercher d'un cran plus haut.

Deux corrections ont été apportées à l'image d'origine, et elles valent pour
toute image qu'un modèle rendra plus tard :

- **Les coins arrondis ont été effacés.** L'illustration était posée sur une
  carte déjà arrondie, entourée de noir. iOS applique son propre masque : les
  deux arrondis se seraient superposés et l'icône aurait porté un liseré noir.
  Le fond a donc été prolongé jusqu'aux bords.
- **La couche alpha a été retirée.** Une icône transparente fait échouer
  l'envoi sur l'App Store. Un test le vérifie désormais à chaque exécution.

Il reste un compromis assumé : le nom est **écrit dans l'icône**. Apple le
déconseille — le nom s'affiche déjà sous l'icône — et « entre amis » est
illisible à 60 px. « Quiz » reste lisible, et c'est ce qui a décidé.

## Ce qui est déjà fixé

| Visuel | Taille | Contrainte |
|---|---|---|
| Icône de l'app | 1024 × 1024 | Aucune transparence, coins carrés (iOS applique son masque), aucun texte |
| Écran de lancement | 2732 × 2732 | Motif au centre : tout le reste est rogné selon le téléphone |
| Icônes web | 192 · 512 · 180 | Déduites du 1024, plus une version « maskable » resserrée |
| Vignette d'un pack | 1024 × 1024 | Lisible à 96 px, sa taille réelle dans la boutique |
| Fond de capture | 1290 × 2796 | Vide au centre : la capture et le titre viennent par-dessus |

## Les visuels qui restent à produire

L'icône et l'écran de lancement sont faits. Les quatre images ci-dessous ne le
sont pas. Elles doivent tenir avec l'icône : même fond, mêmes couleurs, et pour
les vignettes de packs, le même cadrage d'une image à l'autre.

### Vignette du pack Spécial Noël — 1024 × 1024

```
Square cover art for a Christmas quiz pack, 1024x1024, flat vector
illustration. A stylised pine tree built from three simple triangles in deep
pine green, outlined in warm gold (#f5c518), with a single gold star at the
top, standing on a near-black ground (#0f1116). A soft indigo glow (#6366f1)
behind the tree, and a scatter of tiny gold dots like distant lights.
Minimal, geometric, festive but restrained — closer to a winter night sky
than to wrapping paper.
No text, no letters, no Santa Claus, no branded characters, no snow globes.
```

### Vignette du pack Années 80-90 — 1024 × 1024

Même cadre, même fond, un objet à la place de l'autre : c'est ce qui fera que
les deux vignettes se ressemblent en rayon.

```
Square cover art for a 1980s-90s nostalgia quiz pack, 1024x1024, flat
vector illustration. A front view of an audio cassette, geometric and
simplified: body in deep indigo (#6366f1), the two reels picked out in warm
gold (#f5c518), on a near-black ground (#0f1116). Behind it, a faint
perspective grid receding toward a low horizon, drawn in thin indigo lines —
retro, but restrained, no neon overload, no sunset.
Minimal, high contrast, generous margins.
No text, no letters, no brand logos, no characters.
```

### Fond des captures App Store — 1290 × 2796

L'image ne sert que de fond : la vraie capture d'écran du jeu et sa légende se
posent dessus.

```
Vertical background image, 1290x2796, for App Store screenshots.
Near-black (#0f1116) with a wide, very soft indigo glow (#6366f1) in the
upper third, fading to plain near-black at the bottom. Two or three enormous
and very faint concentric rings centred on the glow. A subtle fine film
grain over the whole image.
Nothing else at all: no objects, no devices, no phones, no text — a phone
screenshot and a caption will be placed on top later.
```

### Image de partage — 1200 × 630

```
Horizontal image, 1200x630. Near-black ground (#0f1116). Three simplified
phones seen at a slight angle, fanned out from the lower left corner, each
screen a flat block of colour with no interface detail (indigo #6366f1, gold
#f5c518, mint #34d399). Wide empty space across the right half, where a
title will be typeset later. Soft indigo glow behind the phones, subtle
film grain.
No text, no letters, no hands, no people.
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

2. **Aplatir l'icône** — supprime la transparence, force le PNG et le format
   exact, sans quoi l'envoi sur l'App Store est rejeté. Déjà fait pour l'icône
   en place ; à refaire si elle est un jour remplacée :

   ```sh
   magick icone-recue.png -background '#0f1116' -alpha remove -alpha off \
     -resize 1024x1024^ -gravity center -extent 1024x1024 assets/icon.png
   ```

3. **Fabriquer toutes les tailles.** Placer l'écran de lancement en
   `assets/splash.png` (2732 × 2732) et le copier en `assets/splash-dark.png` :

   ```sh
   npx @capacitor/assets generate --ios \
     --iconBackgroundColor '#0f1116' \
     --splashBackgroundColor '#0f1116'
   ```

4. **Remplacer les icônes du site.** La version *maskable* est la seule qui
   demande un dessin à part : Android en rogne les bords, le motif doit tenir
   dans le cercle central. La demander avec « the motif smaller, occupying only
   the central 70% of the square, plain background elsewhere ».

   ```sh
   magick assets/icon.png -resize 192x192 web/quiz/icons/icon-192.png
   magick assets/icon.png -resize 512x512 web/quiz/icons/icon-512.png
   magick assets/icon.png -resize 180x180 web/quiz/icons/apple-touch-icon.png
   magick maskable-recue.png -resize 512x512 web/quiz/icons/icon-maskable-512.png
   ```
