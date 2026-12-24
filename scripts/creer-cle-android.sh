#!/bin/bash
# Crée la clé qui signe les envois vers Google Play. À lancer UNE fois, par le
# propriétaire, dans son Terminal : npm run android:cle
#
# Rien ne s'affiche ni ne s'écrit dans le projet. La clé va dans ~/Cles-Android,
# son mot de passe dans le trousseau du Mac, où `npm run android:aab` le relit.
set -euo pipefail

DOSSIER="$HOME/Cles-Android"
CLE="$DOSSIER/quizentreamis-televersement.jks"
KEYTOOL="$HOME/Library/Android/jdk-21/Contents/Home/bin/keytool"
[ -x "$KEYTOOL" ] || KEYTOOL=keytool

if [ -e "$CLE" ]; then
  echo "Une clé existe déjà : $CLE"
  echo "On n'y touche pas. Google attend toujours la même."
  exit 1
fi

echo "Choisis un mot de passe pour la clé (12 caractères ou plus)."
echo "Lettres sans accent, chiffres et ponctuation seulement."
echo "Il ne s'affiche pas pendant que tu tapes, c'est normal."
read -r -s -p "Mot de passe : " MDP; echo
read -r -s -p "Encore une fois : " MDP2; echo
[ "$MDP" = "$MDP2" ] || { echo "Les deux ne correspondent pas. Recommence."; exit 1; }
[ "${#MDP}" -ge 12 ] || { echo "Trop court. Recommence."; exit 1; }
# Java refuse une clé protégée par un mot de passe accentué, avec un message
# incompréhensible.
if printf '%s' "$MDP" | LC_ALL=C grep -q '[^ -~]'; then
  echo "Pas d'accent ni de symbole spécial, s'il te plaît. Recommence."; exit 1
fi

mkdir -p "$DOSSIER"
chmod 700 "$DOSSIER"
# Par l'environnement, et non en argument : les arguments d'un programme sont
# visibles des autres programmes du Mac.
export QUIZ_MDP="$MDP"
"$KEYTOOL" -genkeypair -keystore "$CLE" -storetype PKCS12 \
  -alias televersement -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Quiz entre amis, O=CreaWeb Conseil, C=FR" \
  -storepass:env QUIZ_MDP -keypass:env QUIZ_MDP
chmod 600 "$CLE"
# `-w` en dernier et sans valeur ferait redemander le mot de passe : on le lui
# donne par l'entrée standard, en mode interactif, pour la même raison.
printf 'add-generic-password -U -a televersement -s quizentreamis-cle-android -w "%s"\n' \
  "$(printf '%s' "$MDP" | sed 's/[\\"]/\\&/g')" | security -i
unset QUIZ_MDP MDP MDP2

echo
echo "Clé créée : $CLE"
echo "À faire maintenant :"
echo "  1. copie ce fichier ailleurs que sur ce Mac (clé USB, coffre-fort) ;"
echo "  2. note le mot de passe dans ton gestionnaire de mots de passe."
