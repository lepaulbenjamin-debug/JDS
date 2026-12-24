# Publier sur Google Play

Ce qui reste à faire, dans l'ordre, et qui le fait. Les étapes marquées **Toi**
demandent ton compte Google : personne d'autre ne peut les faire. Aucun mot de
passe, aucune clé et aucun code ne doit passer par une conversation ni par un
fichier du projet.

## 1. La clé de signature — Toi, une seule fois

```sh
npm run android:cle
```

Le script demande un mot de passe (il ne s'affiche pas), crée la clé dans
`~/Cles-Android/quizentreamis-televersement.jks` et range le mot de passe dans
le trousseau du Mac.

**Tout de suite après** : copie ce fichier hors du Mac (clé USB, coffre-fort) et
note le mot de passe dans ton gestionnaire. Cette clé prouve à Google que les
envois viennent de toi. Avec la signature d'applications Google Play, activée
d'office, Google garde la clé finale : une clé d'envoi perdue peut être
remplacée en le lui demandant, mais cela prend du temps.

## 2. L'AAB

```sh
npm run check:quiz
npm run android:aab
```

Le fichier à envoyer sort dans `android/app/build/outputs/bundle/release/`. À
chaque nouvel envoi, augmenter `versionCode` dans `android/app/build.gradle` :
Google n'accepte jamais deux fois le même.

Pour un essai sans clé : `npm run android:essai` donne un APK à installer avec
`adb install`. Les achats et la connexion Google n'y fonctionnent pas.

## 3. L'application dans Play Console — Toi

1. Vérifie qu'aucun bandeau ne bloque le compte. Le **statut de professionnel**
   est à déclarer avant le **1er février 2027**.
2. **Profil de paiement** : indispensable pour vendre. Il existe peut-être déjà
   pour tes trois autres applis.
3. *Créer une application* : « Quiz entre amis », français, **jeu**, gratuite.
4. *Tests › Tests internes* : crée une version, dépose l'AAB, ajoute ton adresse
   aux testeurs. C'est réservé aux gens que tu désignes, rien n'est public.
5. *Paramètres › Test de licence* : ajoute la même adresse, et tes achats
   d'essai ne seront pas débités.

La règle des 12 testeurs pendant 14 jours vise, d'après
[la page de Google](https://support.google.com/googleplay/android-developer/answer/14151465),
les comptes **personnels** créés après le 13 novembre 2023. Elle ne dit rien des
comptes d'organisation. Le tien en est un : si le bouton *Production* est
accessible, la règle ne s'applique pas.

## 4. Les huit produits — Toi, ou avec ton accord

Ils ne peuvent être créés qu'après le dépôt d'un AAB. La liste est dans
`docs/fiche-google-play.md`. Vérifie chaque identifiant lettre à lettre, puis
**active** chaque produit : inactif, il n'apparaît pas.

## 5. La vérification des achats — Toi

Sans cette étape, le relais refuse les achats Google (« fermé par défaut »), et
Google rembourse l'acheteur au bout de trois jours.

1. [console.cloud.google.com](https://console.cloud.google.com), projet *Quiz
   entre amis* : active **Google Play Android Developer API**.
2. *IAM et administration › Comptes de service › Créer*, par exemple
   `relais-achats`. Aucun rôle à lui donner ici.
3. Sur ce compte : *Clés › Ajouter une clé › JSON*. Un fichier se télécharge.
   Il ouvre l'accès à tes commandes : traite-le comme un mot de passe.
4. Play Console › *Utilisateurs et autorisations › Inviter* : l'adresse du
   compte de service, **pour cette application seulement**, avec « Afficher les
   données financières… » et « Gérer les commandes et les abonnements ».
5. Copie le fichier en base64 sans l'afficher, en adaptant le nom :

   ```sh
   base64 -i ~/Downloads/NOM-DU-FICHIER.json | pbcopy
   ```

6. Vercel › *Environment Variables* : `GOOGLE_PLAY_COMPTE_SERVICE`, colle, coche
   *Sensitive*, puis redéploie. Efface ensuite le fichier téléchargé.

Google peut mettre un jour ou deux à activer les droits du compte de service.

## 6. La connexion Google — Toi pour la console

Sans elle, l'appli marche : le bouton est simplement absent.

1. Google Cloud › *Identifiants › Créer › ID client OAuth*, type **Application
   Web**, sans adresse de redirection. C'est lui que l'appli utilise, même sur
   Android.
2. Un second, type **Android** : paquet `fr.quizentreamis.app` et empreinte
   SHA-1 de la **clé de signature d'application** (Play Console › *Intégrité de
   l'application*). Un troisième, pareil, avec l'empreinte de la **clé
   d'importation**, pour tester sans passer par Google Play.
3. L'identifiant **Web** (pas les autres) va à deux endroits :
   - `android/app/src/main/res/values/google.xml`. Il est public, il peut passer
     par la conversation ;
   - Vercel, `QUIZROOM_GOOGLE_AUD` : **à la suite** de l'actuel, séparé par une
     virgule. Le remplacer couperait la connexion Google des iPhone.
4. Refaire l'AAB, avec un `versionCode` de plus.

Pas de bouton Apple sur Android : décision du 23/12/2026. Un compte créé avec
Apple se retrouve par courriel, sauf si l'adresse avait été masquée.

## 7. Mettre le relais à jour — avec ton accord

L'appli Android ne peut **ni jouer à plusieurs, ni montrer les packs, ni se
connecter** tant que le relais en ligne n'a pas reçu `lib/cors.js`,
`lib/google.js` et `lib/packs.js`. Le changement est sans effet sur les iPhone :
ils n'envoient pas le champ `boutique`, et un test le vérifie.

## 8. Avant de publier

- [ ] une partie seul, du début au podium, sur un vrai téléphone ;
- [ ] une partie à deux, l'autre joueur sur le site ;
- [ ] quitter l'appli en pleine question : l'animateur se tait, et la partie
      reprend au retour ;
- [ ] un achat d'essai, puis *Restaurer mes achats* après réinstallation ;
- [ ] l'achat du lot, qui doit ouvrir sept packs ;
- [ ] dans Play Console, l'achat d'essai est marqué comme confirmé ;
- [ ] un achat « en attente » (carte de test lente) : rien ne s'ouvre avant
      l'accord, puis le pack arrive tout seul ;
- [ ] la connexion Google, puis la suppression du compte ;
- [ ] la fiche, les visuels et les déclarations de `docs/fiche-google-play.md`.

## Le projet Android

`android/` est **suivi par git**, comme `ios/` : les plugins Kotlin, le
manifeste, les icônes et la signature y vivent. Un projet régénéré se
compilerait très bien sans boutique ni connexion, en silence. Le paquet web et
les compilations, eux, restent ignorés.

| Pour | Où |
|---|---|
| La caisse | `AchatsPlugin.kt` |
| La connexion Google | `CompteGooglePlugin.kt` |
| Le démarrage, le bouton retour, le volume | `MainActivity.kt` |
| Les versions (API 36, Play Billing) | `android/variables.gradle` |
| Les icônes | `node scripts/icones-android.mjs`, depuis `assets/icon.svg` |

**Ne jamais lancer `cap sync android`** : il poserait le paquet de l'iPhone,
« Quiz cosmique » compris. C'est `npm run android:sync`. Le script de
compilation refuse de toute façon un paquet qui n'est pas le bon.

Java 21 et le SDK Android sont dans `~/Library/Android`. Google demande de viser
l'API 36 (Android 16) depuis le 31 août 2026
([source](https://support.google.com/googleplay/android-developer/answer/11926878)) ;
l'exigence monte d'un cran chaque été.
