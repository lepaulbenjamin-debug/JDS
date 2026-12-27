# Consignes : envoyer la version 1.1 depuis le Mac

Tu travailles sur le Mac du propriétaire du projet, dans le dossier `JDS`.
Réponds en français, simplement : cette personne n'est pas développeuse.

## Le but

Envoyer la version **1.1** aux deux magasins. La 1.0 est déjà en vente sur l'App
Store ; Google Play en est aux tests.

| | iPhone | Android |
|---|---|---|
| Version affichée | 1.1 | 1.1 |
| Numéro d'envoi | build **2** | versionCode **4** |
| Où il s'écrit | `ios/App/App.xcodeproj/project.pbxproj` | `android/app/build.gradle` |
| Textes | `docs/fiche-app-store.md` | `docs/fiche-google-play.md` |
| Visuels | `docs/captures-app-store/` | `docs/captures-google-play/` |

- App : `fr.quizentreamis.app`, numéro Apple `6807132852`
- Branche : `claude/mobile-quiz-room-app-gr69p0`. **Tout ce qui y est poussé
  publie le site** : ne pousse rien sans accord.

## Ce qui demande l'accord du propriétaire

Pose la question au moment de le faire, en disant ce qui va partir :

- envoyer un build à Apple ou à Google : un numéro utilisé ne se reprend pas ;
- remplacer un texte de la fiche qui diffère du nôtre : montre les deux ;
- soumettre à la revue, ou publier ;
- pousser un tag `v…` : il dépose chez Apple.

Les connexions et la double authentification se font par le propriétaire. Aucun
mot de passe, code ou clé ne passe par la conversation, ni dans un fichier.

## 1. Le projet

S'il y a des modifications locales, montre-les avant d'y toucher. L'équipe de
signature d'Xcode peut en être une : elle reste sur le Mac.

```sh
git status
git pull origin claude/mobile-quiz-room-app-gr69p0
npm install
npm run ios:sync
npm run ios:verifier
npm run android:sync
npm run -s check:quiz
```

Attendu : « 5 fichiers bien construits », puis aucun test en échec. **Jamais
`cap sync` tout seul** : il poserait le paquet iPhone dans l'appli Android.

## 2. L'essai sur de vrais téléphones

`npm run ios:open` pour l'iPhone, `npm run android:essai` pour un Android (sans
achats ni connexion Google). À regarder avec le propriétaire :

- l'icône et l'écran de démarrage portent le nouveau logo ;
- une partie seul, du début au podium, avec la voix, téléphone en silencieux ;
- une partie à deux, l'autre joueur sur https://www.quizentreamis.fr/jouer/ :
  répondre à la **dernière seconde**, la réponse doit compter ;
- descendre en bas de l'écran, puis attendre la question suivante : elle doit
  s'afficher par le haut ;
- ouvrir le salon : le code à quatre lettres est visible tout de suite ;
- un pack débloqué : ses questions sont **lues à voix haute** (jamais vérifié sur
  un vrai téléphone) ;
- la page des packs : sept packs et l'offre groupée, les prix du magasin, aucun
  lien vers la vente du site ;
- « Mon compte » : « Ouvrir mes quiz » **n'apparaît pas**.

En cas de défaut, note l'écran, ce qui se passe et une capture, puis demande s'il
faut le corriger avant l'envoi.

## 3. iPhone

1. Dans **App Store Connect › TestFlight**, relève le plus grand numéro de build.
   Si 2 est déjà pris, prends le suivant.
2. Archive, dans Xcode (**Any iOS Device**, puis **Product › Archive**) ou ainsi :

   ```sh
   xcodebuild archive \
     -project ios/App/App.xcodeproj -scheme App -configuration Release \
     -destination 'generic/platform=iOS' \
     -archivePath ~/Desktop/QuizEntreAmis-1.1.xcarchive \
     -allowProvisioningUpdates \
     DEVELOPMENT_TEAM=<équipe>
   open ~/Desktop/QuizEntreAmis-1.1.xcarchive
   ```

3. Après accord : **Distribute App › App Store Connect › Upload**.
4. Dans la fiche, crée la version **1.1**, puis remplis : nouveautés, description,
   texte promotionnel, notes à l'examinateur, les huit visuels, le build.
5. Vérifie que les huit achats sont toujours approuvés. Ils n'ont pas changé : il
   n'y a rien à recréer.
6. La langue affichée doit devenir **Français** une fois la version en ligne :
   la 1.0 annonçait l'anglais. Dans *Informations sur l'app*, la langue principale
   doit aussi être Français (France).

Chiffrement : seulement les connexions HTTPS du système. Le propriétaire valide la
réponse, et choisit la sortie automatique ou manuelle.

## 4. Android

1. Dans **Play Console**, relève le plus grand code de version déposé. Si 4 est
   pris, augmente `versionCode` et dis-le.
2. `npm run android:aab` : le fichier sort dans
   `android/app/build/outputs/bundle/release/`.
3. Après accord, dépose-le en **test interne**, avec les notes de version.
4. Les visuels et l'icône sont déjà au nouveau logo : ne change que ce qui
   diffère. L'avancée vers la production est dans `docs/publication-android.md`.

## 5. Le compte rendu

- le numéro de chaque build envoyé et son état ;
- les champs changés, avec leur ancienne valeur ;
- ce qui a été vérifié sur téléphone, et ce qui ne l'a pas été ;
- ce qui bloque encore.
