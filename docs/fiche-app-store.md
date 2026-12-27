# La fiche App Store, prête à coller

Tout ce qu'App Store Connect demande, écrit d'avance. Les chiffres sont relus
dans le code : 493 questions offertes, 22 thèmes, 6 formes de manches, 16
joueurs, 5 jokers, 4 fils rouges, 4 animateurs, 7 packs à 3,99 € — ou 9,99 €
l'ensemble. Si la banque grossit, ces nombres changent ici aussi : une fiche qui
gonfle ses chiffres se fait rattraper à la première partie.

---

## Envoyer une version

Les étapes sont dans `docs/consignes-session-locale.md`. Un projet Xcode refait de
zéro demande d'abord `apple/README.md`, « Les trois choses à faire dans Xcode ».

---

## Identité

| Champ | Valeur | Limite |
|---|---|---|
| Nom | `Quiz entre amis` | 30 |
| Sous-titre | `Jeu de soirée, apéro & famille` | 30 |
| Catégorie principale | Jeux › Quiz | |
| Catégorie secondaire | Jeux › Famille | |
| Langue principale | Français (France) | |

## Mots-clés

```
questions,culture,générale,multijoueur,quizz,buzzer,musique,trivia,cinéma,ambiance,groupe,sport
```

98 octets sur 100 : Apple compte en octets, et un accent en vaut deux. Pourquoi ce découpage :

- **Le nom pèse le plus lourd**, puis le sous-titre, puis les mots-clés. Le
  sous-titre porte donc des mots qu'on cherche : « Chaque téléphone, un
  pupitre » n'en contenait aucun.
- **Rien n'est répété** : ce qui est dans le nom et le sous-titre (quiz, entre,
  amis, jeu, soirée, apéro, famille) est déjà indexé.
- **Pas de blind test** : retiré du jeu en décembre 2026, ne pas le promettre.
- **Des mots seuls, sans espace** : Apple recombine les mots entre eux et avec
  ceux du nom — « culture » + « générale » couvre « quiz culture générale »,
  « ambiance » couvre « jeu d'ambiance ».
- **Aucune marque** : la règle 2.3.7 d'Apple interdit d'en glisser dans les
  mots-clés. Disney, Potter et Pokémon en sont donc sortis.
- Changer le nom demande une nouvelle version ; les mots-clés aussi. Les deux
  partent donc avec la prochaine soumission.

## Texte promotionnel

*Modifiable sans nouvelle version — c'est là qu'on annonce un pack ou une
soirée à thème.*

```
Sortez les téléphones : l'appli lit les questions, compte les points et chambre les perdants. 493 questions, 22 thèmes, cinq jokers. Sans pub, sans inscription.
```

## Description

Un paragraphe tient sur une seule ligne, exprès : Apple garde les retours à la
ligne tels quels, et la fiche de la 1.0 s'affiche hachée.

```
Vous êtes deux ou seize autour d'une table. Chacun sort son téléphone, une personne crée la partie, les autres tapent un code à quatre lettres. Il n'y a rien à installer pour les invités, et aucun compte à créer.

L'ANIMATEUR, C'EST L'APPLI
Elle lit les questions à voix haute, ouvre les réponses, compte les points à la seconde près, puis explique la bonne réponse — le moment où tout le monde apprend quelque chose. Personne ne reste sur la touche pour tenir le rôle du maître du jeu.

SIX FAÇONS DE JOUER
• La question — quatre réponses, un tap, et plus on répond vite plus on marque
• L'estimation — un nombre à deviner, le plus proche rafle la mise
• Dans l'ordre — quatre éléments à remettre en place, on marque à chaque position juste
• La rafale — cinq affirmations, vrai ou faux, d'affilée
• Le mix — « une chanson avec une couleur dans le titre », réponse libre
• Tu vises combien ? — chacun annonce sa difficulté avant de voir SA question

DES JOKERS POUR RENVERSER LA TABLE
Doubler la mise, voler des points au leader, le saboter, garder son sang-froid, couper deux mauvaises réponses. À jouer avant de voir la question : c'est un pari, pas une évidence.

LE FIL ROUGE
Un même mot se cache dans les bonnes réponses de plusieurs manches. Le nommer rapporte une grosse prime — qui fond à chaque manche, alors mieux vaut être tôt que sûr.

22 THÈMES, 493 QUESTIONS
Culture générale, musique, cinéma et séries, années 2000, bouffe, insolite, sport, le monde, marques et pubs, mots et expressions, dessins animés, les régions de France, nature, histoire, fake news ou pas ?, sorciers, petits monstres, serial killers, géopolitique, télé-réalité, Noël insolite, quiz cosmique.

UN ÉCRAN COMMUN, SI VOUS VOULEZ
Une télé ou un vidéoprojecteur affiche le classement en grand — et surtout, à la révélation, ce que chacun a répondu. C'est là qu'on rit. La question n'y apparaît jamais avant d'arriver sur les téléphones.

CE QU'IL N'Y A PAS
Pas de publicité. Pas de pistage. Pas d'inscription obligatoire. Pas d'abonnement. Le compte est facultatif : il garde vos statistiques, vos questions déjà jouées et vos packs d'un appareil à l'autre, et se supprime en deux taps.

GRATUIT, ET HONNÊTE
Les 493 questions et les 22 thèmes sont inclus. Des packs de questions s'achètent à l'unité ou tous ensemble, sans abonnement — et un seul joueur de la table a besoin de les acheter : ses questions sont posées à tout le monde.
```

## Nouveautés de cette version

Version **1.1**. Obligatoire à partir de la deuxième version, 4 000 caractères au
plus. Seulement ce qui change **dans l'appli** : le lien d'invitation direct et les
quiz personnalisés appartiennent au site. Le blind test, lui, était dans la 1.0.

```
Vos parties sont plus fiables, même quand le réseau flanche.

• Une réponse donnée à temps ne se perd plus en route
• Chaque question s'affiche par le haut, sans avoir à remonter l'écran
• Les packs de questions corrigés se mettent à jour tout seuls
• Un achat n'est annoncé débloqué qu'une fois vraiment enregistré
• Nouveau logo et nouvelle icône
• Le mode blind test fait une pause, le temps d'être retravaillé
```

## URL

| Champ | Valeur |
|---|---|
| Assistance | `https://www.quizentreamis.fr/assistance` |
| Marketing | `https://www.quizentreamis.fr` |
| Confidentialité | `https://www.quizentreamis.fr/confidentialite` |

---

## Notes à l'examinateur

À coller dans « App Review Information → Notes ». Le premier paragraphe évite
le refus le plus probable : un examinateur seul devant une application qui
parle de salons et de codes.

```
L'application se joue SANS COMPTE et SANS CONNEXION. Aucun identifiant n'est nécessaire pour la tester.

Pour tester seul : écran d'accueil → « Jouer seul ». Une partie complète se déroule, avec toutes les formes de manches et l'animateur vocal.

Pour tester le multijoueur, il faut deux appareils (ou deux onglets) :
1. Appareil A : saisir un prénom → « Créer une partie » → « Ouvrir le salon ». Un code à quatre lettres s'affiche.
2. Appareil B : saisir un prénom, taper ce code → « Rejoindre ».
3. Appareil A : « Lancer la partie ».
La même partie est jouable dans un navigateur sur https://www.quizentreamis.fr/jouer/

Le compte (facultatif) sert uniquement à conserver statistiques, historique et achats d'un appareil à l'autre. Il se crée par un code à six chiffres reçu par courriel, ou avec Apple ou Google. Il se supprime depuis l'application : « Mon compte » → « Supprimer mon compte et mes données », et la même fonction existe sur le web, sans installer l'application.

Achats intégrés : huit produits non consommables — sept packs de questions et une offre qui les réunit. Pour les voir : écran d'accueil → un prénom → « Créer une partie » → faire défiler jusqu'à « Packs de questions ». Ils ne débloquent aucune mécanique de jeu, seulement du contenu supplémentaire : l'application est entièrement jouable sans eux, avec 493 questions et 22 thèmes inclus. « Restaurer mes achats » est au bas de cette même page.

Dans une partie à plusieurs, un seul joueur a besoin d'avoir acheté un pack : ses questions sont posées à toute la table. C'est le modèle de l'application, et il explique pourquoi les invités n'ont ni compte ni achat à faire.

L'audio est pré-enregistré et embarqué : l'application n'a besoin du réseau que pour faire communiquer les téléphones d'une même partie.
```

---

## Classification par âge

Le questionnaire se remplit honnêtement, et deux réponses ne vont pas de soi :

- **Thèmes d'horreur ou de peur — « peu fréquents / légers ».** Le thème
  « Serial killers » porte sur des enquêtes et des idées reçues, jamais sur des
  scènes de crime ; mais il nomme des affaires réelles, et répondre « aucun »
  serait faux.
- **Alcool, tabac ou drogues — « peu fréquents / légers ».** Quelques questions
  parlent de vin ou de cocktails.

Le reste est à « aucun ». Viser 4+ en répondant « aucun » partout serait une
fausse déclaration, et c'est le genre d'écart qui se paie au contrôle suivant.

**Résultat obtenu :** **12+** dans 172 pays, 13+ dans quelques-uns, **A14** au
Brésil, 12+ au Vietnam et en Corée du Sud. Conforme à ce qui était prévu.

Cette classification a une conséquence sur la boutique, et c'est pour ça
qu'elle est écrite ici : **aucun pack ne doit annoncer un âge inférieur à 12
ans**. Le pack familial s'appelle donc « En famille », sans mention d'âge — un
produit vendu « dès 8 ans » à l'intérieur d'une application classée 12+ est une
contradiction que l'examinateur voit avant nous.

---

## App Privacy

Cinq données, collectées **seulement si la personne crée un compte**. Pour
chacune : usage « Fonctionnalité de l'app », **liée à l'identité**, **sans
pistage**.

| Dans App Store Connect | Ce que c'est ici |
|---|---|
| Coordonnées › Nom | le prénom d'affichage |
| Coordonnées › Adresse e-mail | l'adresse du compte |
| Identifiants › Identifiant utilisateur | l'identifiant transmis par Apple ou Google |
| Contenu utilisateur › Contenu de jeu | statistiques, parties, questions déjà vues, partenaires de jeu |
| Achats › Historique des achats | les packs ouverts sur le compte |

Tout le reste est à « non collecté ». `PrivacyInfo.xcprivacy` déclare les cinq
mêmes : si l'un change, changer l'autre.

---

## Les achats intégrés

**Huit produits non consommables** : un par pack, plus l'offre groupée. Chacun
demande un nom d'affichage (30 caractères au plus), une description (**45 au
plus**), une capture d'écran de revue et un prix.

| Identifiant | Nom affiché | Prix | Description |
|---|---|---|---|
| `fr.quizentreamis.pack.tout` | Tout le catalogue | **9,99 €** | Les sept packs, 210 questions, et les futurs |
| `fr.quizentreamis.pack.annees80_90` | Pack Années 80-90 | 3,99 € | 30 questions : Walkman, Minitel, disquettes |
| `fr.quizentreamis.pack.noel` | Pack Spécial Noël | 3,99 € | 30 questions entre le fromage et la bûche |
| `fr.quizentreamis.pack.generation2000` | Pack Génération 2000-2010 | 3,99 € | 30 questions : MSN, Skyblog, premier iPhone |
| `fr.quizentreamis.pack.enfamille` | Pack En famille | 3,99 € | 30 questions où les petits battent les grands |
| `fr.quizentreamis.pack.manga` | Pack Manga & anime | 3,99 € | 30 questions, du Club Dorothée à aujourd'hui |
| `fr.quizentreamis.pack.geek` | Pack Geek | 3,99 € | 30 questions : SF, jeux vidéo, super-héros |
| `fr.quizentreamis.pack.jeuxsociete` | Pack Jeux de société modernes | 3,99 € | 30 questions sur les jeux de société |

**Les captures de revue sont prêtes, une par produit**, dans
`docs/captures-achats/` : le nom du fichier reprend la fin de l'identifiant, et
le README du dossier donne les notes de revue à coller dans chaque produit.
Apple veut voir *où* le produit est proposé — une capture générique vaut pour
un produit, pas pour huit.

Les identifiants n'ont ni tiret ni accent : App Store Connect les refuse, et le
refus tombe au moment de créer le produit, pas à l'écriture du pack. Un test
(`scripts/check-quiz.mjs`) le vérifie à chaque exécution.

### Ce que l'offre groupée implique, et qu'il faut savoir avant de la créer

**Apple ne sait pas créditer un non-consommable déjà acheté.** Qui possède déjà
un pack à 3,99 € et prend ensuite l'offre repaie ce pack. Il n'existe aucun
mécanisme d'échelon ou de mise à niveau pour les non-consommables — seuls les
abonnements en ont un, et un abonnement contredirait ce que la fiche promet.
L'application le dit donc **avant** l'achat : la carte de l'offre affiche
« tu possèdes déjà N de ces packs », et suggère de prendre les autres à l'unité
si c'est moins cher. Pour un geste commercial, un code cadeau
(`QUIZROOM_CODES_CADEAU`) ouvre tout le catalogue sans passer par la caisse.

**L'offre comprend les packs à venir.** `packs/offres.json` déclare
`"packs": "tous"` : un pack ajouté plus tard est ouvert aux détenteurs de
l'offre à leur synchronisation suivante. C'est ce que « Tout le catalogue »
veut dire, et un acheteur qui verrait un pack neuf verrouillé après avoir payé
aurait raison de se sentir floué. Pour figer l'offre à son périmètre du jour,
remplacer `"tous"` par la liste des identifiants — une seule valeur à changer,
le reste du code ne bouge pas.

---

## Les captures d'écran

Huit visuels sont prêts dans `docs/captures-app-store/`, en 1290 × 2796. Apple
réduit lui-même ce format pour les iPhone plus petits : aucun autre n'est à
fournir. Chacun porte une légende, au-dessus d'une capture prise dans une
**vraie partie à quatre joueurs**, sur des questions choisies sans marque.

| Fichier | Légende |
|---|---|
| `1-question.png` | Chaque téléphone devient un pupitre |
| `2-revelation.png` | On voit qui a répondu n'importe quoi |
| `3-jokers.png` | Vole, sabote, double la mise |
| `4-niveaux.png` | Tu vises combien ? |
| `5-tele.png` | Les scores en grand sur la télé |
| `6-salon.png` | Un code, et la partie commence |
| `7-animateurs.png` | Un animateur qui a du caractère |
| `8-podium.png` | Et à la fin, il n'en reste qu'un |

L'ordre des numéros est celui de l'envoi. Les trois premiers sont ceux que les
gens voient dans les résultats de recherche : la question, la révélation, les
jokers.

Deux points à vérifier avant l'envoi :

- App Store Connect réclame aujourd'hui un jeu pour les **grands iPhone** et un
  pour l'**iPad** si l'application le déclare compatible. Si l'iPad n'est pas
  pris en charge, le décocher dans les capacités de la cible évite d'avoir à
  fournir des captures qu'on n'a pas.
- Rien dans ces images ne doit ressembler à un prix ou à une promesse : pas de
  mention « gratuit », pas de badge inventé.
