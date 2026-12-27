# La fiche Google Play, prête à coller

Le pendant de `docs/fiche-app-store.md`. La marche à suivre, dans l'ordre, est
dans `docs/publication-android.md`.

**Les chiffres ne sont pas ceux de l'iPhone** : 481 questions et 21 thèmes. Le
thème « Quiz cosmique » n'est pas dans l'appli Android (voir plus bas). Un test
compare cette fiche au paquet.

## Identité

| Champ | Valeur | Limite |
|---|---|---|
| Nom de l'application | `Quiz entre amis` | 30 |
| Description courte | voir ci-dessous | 80 |
| Langue par défaut | Français (France) – fr-FR | |
| Type | Jeu | |
| Catégorie | Culture générale | |
| Gratuite ou payante | **Gratuite** : une fois publiée, elle ne peut plus devenir payante | |
| Pays | France, Belgique, Suisse, Luxembourg, Canada | |
| Contient des annonces | Non | |
| Achats intégrés | Oui | |

## Description courte

```
Le quiz de soirée où chaque téléphone devient un pupitre. L'appli anime !
```

## Description complète

```
Vous êtes deux ou seize autour d'une table. Chacun sort son téléphone, une personne crée la partie, les autres tapent un code à quatre lettres. Il n'y a rien à installer pour les invités, et aucun compte à créer.

L'ANIMATEUR, C'EST L'APPLI
Elle lit les questions à voix haute, ouvre les réponses, compte les points à la seconde près, puis explique la bonne réponse. Personne ne reste sur la touche pour tenir le rôle du maître du jeu.

SIX FAÇONS DE JOUER
• La question : quatre réponses, un tap, et plus on répond vite plus on marque
• L'estimation : un nombre à deviner, le plus proche rafle la mise
• Dans l'ordre : quatre éléments à remettre en place
• La rafale : cinq affirmations, vrai ou faux, d'affilée
• Le mix : « une chanson avec une couleur dans le titre », réponse libre
• Tu vises combien ? Chacun annonce sa difficulté avant de voir SA question

DES JOKERS POUR RENVERSER LA TABLE
Doubler la mise, voler des points au leader, le saboter, garder son sang-froid, couper deux mauvaises réponses. À jouer avant de voir la question.

LE FIL ROUGE
Un même mot se cache dans les bonnes réponses de plusieurs manches. Le nommer rapporte une grosse prime, qui fond à chaque manche.

21 THÈMES, 481 QUESTIONS
Culture générale, musique, cinéma et séries, années 2000, bouffe, insolite, sport, le monde, marques et pubs, mots et expressions, dessins animés, les régions de France, nature, histoire, fake news ou pas ?, sorciers, petits monstres, serial killers, géopolitique, télé-réalité, Noël insolite.

UN ÉCRAN COMMUN, SI VOUS VOULEZ
Une télé ou un vidéoprojecteur affiche le classement en grand et, à la révélation, ce que chacun a répondu.

CE QU'IL N'Y A PAS
Pas de publicité. Pas de pistage. Pas d'inscription obligatoire. Pas d'abonnement. Le compte est facultatif : il garde vos statistiques, vos questions déjà jouées et vos packs d'un appareil à l'autre, et se supprime en deux taps.

LES PACKS
Les 481 questions et les 21 thèmes sont inclus. Des packs de questions s'achètent à l'unité ou tous ensemble, sans abonnement. Un seul joueur de la table a besoin de les acheter : ses questions sont posées à tout le monde.
```

## Notes de version

Version **1.1** (4). 500 caractères au plus. Si la console propose des balises de
langue, coller le texte entre `<fr-FR>` et `</fr-FR>`.

```
Vos parties sont plus fiables, même quand le réseau flanche.

• Une réponse donnée à temps ne se perd plus en route
• Chaque question s'affiche par le haut, sans avoir à remonter l'écran
• Les packs de questions corrigés se mettent à jour tout seuls
```

## Les visuels

Tout est dans `docs/captures-google-play/`.

| Fichier | Où | Format demandé par Google |
|---|---|---|
| `icone-512.png` | Icône de l'application | 512 × 512, PNG 32 bits |
| `banniere.png` | Image de présentation | 1024 × 500, sans transparence |
| `1-question.png` à `8-podium.png` | Captures téléphone, dans l'ordre | 2 à 8, **16:9 ou 9:16** (ici 1287 × 2288) |

Ce sont les visuels de l'iPhone, avec un poinçon de caméra à la place de
l'encoche : une forme d'iPhone sur Google Play fait négligé. Elles sont plus
courtes que celles de l'App Store, parce que Google impose le 9:16.

Envoyées ensemble, elles arrivent dans le désordre : les cocher une à une dans
la bibliothèque de composants, de 1 à 8, puis les ajouter.

Google demande aussi si des images ont été **créées ou modifiées avec l'IA**. Si
oui, une étiquette publique s'affiche
([source](https://support.google.com/googleplay/android-developer/answer/17262077)).
La réponse engage le propriétaire.

## Coordonnées

| Champ | Valeur |
|---|---|
| Site web | `https://www.quizentreamis.fr` |
| Adresse e-mail | `contact@creawebconseil.fr`, déjà publique dans les mentions légales. **À confirmer par le propriétaire** : le bouton publie aussitôt |
| Règles de confidentialité | `https://www.quizentreamis.fr/confidentialite` |

## Contenu de l'application

### Accès à l'application

Répondre **Oui, une partie est limitée** : Google range sous ce mot les comptes
et les achats uniques. Il exige des identifiants et une case attestant que
l'examinateur accède à **tout**, packs payants compris. D'où le compte
d'examen, `QUIZROOM_COMPTE_EXAMEN` (voir `docs/mise-en-production.md`) : son code
est fixe, et il trouve tous les packs ouverts.

**Ne cocher la case qu'une fois ce compte en ligne et essayé.** Le propriétaire
saisit lui-même l'adresse et le code. Les consignes, en anglais, 500 caractères
au plus :

```
No account needed to play: tap "Jouer seul" on the home screen. Multiplayer: enter a first name, tap "Créer une partie", then join with the 4-letter code on https://www.quizentreamis.fr/jouer/ in any browser. To unlock all paid packs: open the account screen, enter the email above, ask for a code, then type the 6-digit code above (it never changes; no email is sent). Packs are listed under "Créer une partie" > "Packs de questions".
```

### Public cible

Cocher **13-15 ans, 16-17 ans, 18 ans et plus**. Aucune tranche en dessous de
13 ans : elle ferait entrer l'appli dans le programme Familles de Google, avec
ses propres exigences, pour un jeu qui parle de tueurs en série et de vin. À
« l'application peut-elle attirer des enfants sans le vouloir ? », Google juge
aussi l'aspect : les couleurs vives et les thèmes « dessins animés » et « petits
monstres » peuvent lui faire poser la question. Répondre honnêtement.

### Classification du contenu (questionnaire IARC)

Catégorie : **Jeu**. Le propriétaire valide les réponses, qui l'engagent.

| Sujet | Réponse | Pourquoi |
|---|---|---|
| Violence | Non représentée ; **évoquée** en texte | le thème « Serial killers » nomme des affaires réelles, sans description de crime |
| Peur, horreur | Légère, si la question est posée | même thème |
| Sexualité, nudité | Non | |
| Grossièretés | Non | l'animateur « Clasheur » se moque, sans gros mots |
| Alcool, tabac, drogues | **Oui, évoqués** | quelques questions sur le vin ou les cocktails |
| Jeux d'argent, même simulés | Non | « Quitte ou double » joue des points, sans argent ni valeur |
| Les joueurs interagissent | **Oui** | prénoms et réponses libres du « Mix », visibles de la seule table |
| Partage de la position | Non | |
| Achats numériques | **Oui** | les huit packs |

### Sécurité des données

- Des données sont collectées : **oui**. Partagées avec des tiers : **non** (nos
  prestataires techniques ne comptent pas comme un partage chez Google).
- Chiffrées en transit : **oui**.
- L'utilisateur peut demander leur suppression : **oui**.
- URL de suppression de compte : `https://www.quizentreamis.fr/assistance`
  (encadré « Supprimer son compte »).

| Type, dans le formulaire | Ce que c'est ici | Facultatif ? | Finalité |
|---|---|---|---|
| Informations personnelles › Nom | prénom affiché, au salon ou sur le compte | oui | fonctionnement, gestion du compte |
| Informations personnelles › Adresse e-mail | celle du compte | oui | fonctionnement, gestion du compte |
| Informations personnelles › ID utilisateur | compte, identifiant Google, licence d'appareil | oui | gestion du compte, fonctionnement |
| Infos financières › Historique des achats | les packs ouverts | oui | fonctionnement de l'appli |
| Activité dans l'application › Autre contenu généré par l'utilisateur | réponses libres d'une partie | oui | fonctionnement de l'appli |
| Activité dans l'application › Autres actions | statistiques, parties, questions déjà vues | oui | fonctionnement de l'appli |

« Facultatif » est vrai partout : « Jouer seul » n'envoie ni prénom, ni réponse,
ni compte. En revanche, aucune ligne n'est « traitée de façon éphémère » : un
salon vit trois heures sur le relais, ce qui est plus long que ce que Google
appelle éphémère.

### Autres déclarations

Actualités : non. Santé : non. Services financiers : aucun. Application
gouvernementale : non. Identifiant publicitaire : **non utilisé**.

## Les huit produits

*Monétiser › Produits › Produits ponctuels.* Les identifiants sont ceux d'Apple,
à la lettre près : le relais s'en sert pour les deux magasins. **Un identifiant
utilisé ne se reprend jamais.** Google n'a pas de case « non consommable » : un
produit le reste tant que l'appli ne le déclare pas consommé, et elle ne le fait
jamais. Nom : 55 caractères au plus ; description : 200.

| Identifiant | Nom | Prix | Description |
|---|---|---|---|
| `fr.quizentreamis.pack.tout` | Tout le catalogue | **9,99 €** | Les sept packs, 210 questions, et les futurs |
| `fr.quizentreamis.pack.annees80_90` | Pack Années 80-90 | 3,99 € | 30 questions : Walkman, Minitel, disquettes |
| `fr.quizentreamis.pack.noel` | Pack Spécial Noël | 3,99 € | 30 questions entre le fromage et la bûche |
| `fr.quizentreamis.pack.generation2000` | Pack Génération 2000-2010 | 3,99 € | 30 questions : MSN, Skyblog, premier iPhone |
| `fr.quizentreamis.pack.enfamille` | Pack En famille | 3,99 € | 30 questions où les petits battent les grands |
| `fr.quizentreamis.pack.manga` | Pack Manga & anime | 3,99 € | 30 questions, du Club Dorothée à aujourd'hui |
| `fr.quizentreamis.pack.geek` | Pack Geek | 3,99 € | 30 questions : SF, jeux vidéo, super-héros |
| `fr.quizentreamis.pack.jeuxsociete` | Pack Jeux de société modernes | 3,99 € | 30 questions sur les jeux de société |

Comme chez Apple, qui possède déjà un pack et prend le lot repaie ce pack.
L'appli le dit avant l'achat.

## Deux choix, et leurs raisons

**« Quiz cosmique » est retiré d'Android.** Ses douze questions plaisantent sur
une personne réelle et nommée. La règle de Google sur le harcèlement cite comme
infraction le fait de publier un contenu pour humilier quelqu'un publiquement
([source](https://support.google.com/googleplay/android-developer/answer/9878810)).
Google ne dit rien du cas précis d'un personnage public tourné en dérision : le
refus n'est pas certain, mais une sanction toucherait aussi les trois autres
applis du compte. Le retrait se fait au build (`THEMES_RETIRES` dans
`scripts/build-android.mjs`). Un joueur Android invité dans une partie créée sur
le site ou un iPhone peut encore voir passer ces questions, puisque c'est
l'hôte qui les envoie.

**« J'ai un code » est retiré aussi.** Google impose sa caisse pour le contenu
numérique vendu dans l'appli, et ses pages ne disent rien des codes maison
([source](https://support.google.com/googleplay/android-developer/answer/9858738)).
Dans le doute, même choix que sur iPhone : un code se saisit sur le site, et le
compte apporte le pack dans l'appli, ce que Google autorise.
