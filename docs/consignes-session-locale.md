# Consignes : publier Quiz entre amis depuis le Mac

Tu travailles sur le Mac du propriétaire du projet, dans le dossier `JDS`.
Réponds en français, simplement : cette personne n'est pas développeuse.

## Le but

Préparer la première version iPhone de Quiz entre amis pour la revue d'Apple :
un build récent dans App Store Connect, une fiche complète, huit achats
intégrés remplis. C'est fini quand il ne reste plus qu'à cliquer sur « Ajouter
pour vérification ».

- App : `fr.quizentreamis.app`, numéro Apple `6807132852`
- Fiche : https://appstoreconnect.apple.com/apps/6807132852/distribution/ios/version/inflight
- Branche : `claude/mobile-quiz-room-app-gr69p0`

## Ce qui est décidé, et où le trouver

| Quoi | Où |
|---|---|
| Tous les textes de la fiche, les réponses de confidentialité et d'âge, les huit achats | `docs/fiche-app-store.md` |
| Les huit visuels, à envoyer dans l'ordre des numéros | `docs/captures-app-store/` |
| La capture et la note de revue de chaque achat | `docs/captures-achats/` et son `README.md` |
| Le projet Xcode et ses pièges | `apple/README.md` |

Les textes ont été relus et leurs longueurs vérifiées : colle-les tels quels. Si
Apple en refuse un, dis lequel et pourquoi avant de le réécrire.

## Ce qui demande l'accord du propriétaire

Pose la question au moment de le faire, en disant ce qui va partir :

- envoyer un build à Apple : un numéro de build utilisé ne se reprend pas ;
- créer un achat intégré absent : son identifiant est définitif ;
- remplacer un texte de la fiche qui a l'air écrit à la main et qui diffère du
  nôtre : montre les deux ;
- soumettre à la revue ou publier.

Le reste (récupérer le projet, compiler, remplir et enregistrer les champs) fait
partie de la tâche.

La connexion à Apple et la double authentification se font par le propriétaire,
dans son navigateur ou dans Xcode. Aucun mot de passe, code ou clé ne passe par
la conversation, ni dans un fichier du projet.

## 1. Le projet

Le 23 décembre, le dossier était propre et sur la bonne branche. Vérifie que
c'est toujours le cas ; s'il y a des modifications locales, montre-les avant d'y
toucher.

```sh
git status
git pull origin claude/mobile-quiz-room-app-gr69p0
npm install
npm run -s check:quiz
npm run ios:verifier
npm run ios:sync
```

Le dernier commit doit être au moins « L'appli iPhone trouve enfin ses packs » :
avant lui, la page des packs restait vide sur iPhone.

Attendu : aucun test en échec, puis « 5 fichiers bien construits ». Node 20 ou
plus est nécessaire.

## 2. L'essai sur un vrai iPhone

`npm run ios:open` ouvre Xcode. L'équipe de signature n'est pas enregistrée dans
le projet : le propriétaire la choisit dans **App › Signing & Capabilities**.
Cela modifie `project.pbxproj` sur le Mac ; ne l'envoie pas sur GitHub.

Rien de ce style graphique n'a encore été vu sur un vrai téléphone. À regarder
avec le propriétaire :

- l'icône et l'écran de démarrage ;
- le titre, qui ne doit pas passer sous l'heure ni sous la caméra ;
- la voix de l'animateur, y compris avec le téléphone en silencieux ;
- une partie seul, du début au podium ;
- une partie à deux, l'autre joueur sur https://www.quizentreamis.fr/jouer/ ;
- la page des packs : sept packs et l'offre groupée s'affichent, sans « J'ai un
  code » ; les prix d'Apple et l'achat ne marchent que si les achats existent
  dans App Store Connect ;
- « Envoyer le lien » dans le salon : le lien doit commencer par
  `https://www.quizentreamis.fr/jouer/`.

En cas de défaut, note l'écran, ce qui se passe et une capture, puis demande au
propriétaire s'il préfère le corriger avant l'envoi.

## 3. Le build

Relève d'abord dans l'onglet **TestFlight** le plus grand numéro de build déjà
envoyé, et prends le suivant. Le projet est resté à la version 1.0, build 1.
Garde 1.0 si c'est le numéro de la version ouverte dans la fiche ; sinon, aligne
le build sur elle.

Archive dans Xcode (**Any iOS Device**, puis **Product › Archive**) ou en ligne
de commande, sans modifier le projet :

```sh
xcodebuild archive \
  -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath ~/Desktop/QuizEntreAmis.xcarchive \
  -allowProvisioningUpdates \
  DEVELOPMENT_TEAM=<équipe> CURRENT_PROJECT_VERSION=<numéro>
open ~/Desktop/QuizEntreAmis.xcarchive
```

L'archive s'ouvre dans l'Organizer. Après accord : **Distribute App › App Store
Connect › Upload**. Cette commande reprend celle du workflow GitHub, mais elle
n'a pas été essayée sur ce Mac.

Apple peut demander si l'app utilise du chiffrement. Les faits : seulement les
connexions HTTPS du système, aucun chiffrement maison. Le propriétaire valide la
réponse.

## 4. La fiche

Il faut un navigateur que tu peux piloter et où le propriétaire est connecté à
App Store Connect. Si tu n'en as pas, donne-lui les textes champ par champ, dans
l'ordre de la page.

Avant de modifier, note ce que chaque champ contient déjà. Ensuite :

1. **Page de la version** : visuels, texte promotionnel, description, mots-clés,
   URL d'assistance et marketing, notes à l'examinateur, choix du build.
2. **Informations sur l'app** : nom, sous-titre, catégories, URL de
   confidentialité, classification par âge.
3. **Confidentialité de l'app** : les cinq données du tableau. Elles doivent
   correspondre à `ios/App/App/PrivacyInfo.xcprivacy`.
4. **Achats intégrés** : les huit, avec nom, description, prix, capture et note
   de revue. Rattache-les à la version, dans sa section « Achats intégrés » : les
   premiers achats d'une app partent en revue avec elle.

Le questionnaire d'âge a pu changer depuis la dernière réponse. Pour une question
que la fiche ne couvre pas, demande au propriétaire. À savoir : les joueurs
choisissent librement leur prénom et tapent des réponses libres dans « Le mix »,
visibles par leur seule table.

Ces points n'appartiennent qu'au propriétaire ; signale ceux qui manquent :

- ses coordonnées pour la revue et le nom du copyright ;
- le contrat « Apps payantes », la banque et les impôts, sans lesquels les
  achats ne fonctionnent pas ;
- le statut de commerçant demandé pour l'Union européenne ;
- la sortie, automatique ou manuelle après validation.

## 5. Le compte rendu

Relis chaque page après enregistrement, puis indique :

- le numéro du build envoyé et son état chez Apple ;
- les champs changés, avec leur ancienne valeur ;
- l'état des huit achats ;
- ce qui a été vérifié sur l'iPhone, et ce qui ne l'a pas été ;
- ce qui bloque encore la soumission.
