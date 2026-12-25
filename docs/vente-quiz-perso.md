# Vendre les quiz personnalisés

Un quiz se crée, se récolte et se joue gratuitement avec cinq anecdotes. Le quiz
complet coûte 9,99 €, une fois, pour ce quiz-là : toutes les anecdotes, la voix
de Troy, ses piques, et six mois de conservation à compter de l'achat.

```
lib/stripe.js        le prix, la page de paiement, la signature des notifications
lib/paiement.js      ce qu'une notification déclenche, et le courriel à l'acheteur
lib/anecdotes.js     le verrou (`accesDe`), l'achat, le remboursement
lib/vendeur.js       qui vend : à compléter avant la vente réelle
api/stripe.mjs       l'adresse que Stripe appelle
```

## Ce qui commande tout

- **Le verrou est sur le serveur.** Le navigateur ne reçoit que cinq anecdotes.
- **Seule une notification signée par Stripe débloque un quiz**, jamais la page de
  retour.
- **La vente s'ouvre toute seule quand les deux secrets sont là**, et se ferme sans
  eux. Avec une clé réelle, il faut aussi que `lib/vendeur.js` soit complet.
- **Un quiz créé avant l'ouverture reste gratuit et entier.**
- Un compte cité dans `QUIZROOM_VOIX_COMPTES` a tout, sans payer.
- Un paiement qui n'ouvre rien (deux fois le même quiz, ou quiz supprimé pendant
  le paiement) est remboursé automatiquement.

## Essayer, avec de l'argent factice

Tout se fait en **mode test** chez Stripe, et dans l'environnement **Preview** de
Vercel. Aucune de ces valeurs ne s'envoie par message.

1. Vercel, projet `quiz-entre-amis`, *Settings → Deployment Protection* : créer un
   *Protection Bypass for Automation*. Les préversions sont privées ; sans lui,
   Stripe trouve porte close.
2. Stripe, mode test, *Développeurs → Webhooks* : ajouter une destination vers
   `https://ADRESSE-DE-LA-PREVERSION/api/stripe?x-vercel-protection-bypass=SECRET`,
   avec `checkout.session.completed`, `checkout.session.async_payment_succeeded`
   et `charge.refunded`.
3. Vercel, *Settings → Environment Variables*, en cochant **Preview seulement** :
   `STRIPE_SECRET_KEY` (elle commence par `sk_test_`) et `STRIPE_WEBHOOK_SECRET`
   (`whsec_…`). Vérifier que `ELEVENLABS_API_KEY` et les deux variables Upstash
   valent aussi pour Preview.
4. Redéployer la préversion, puis y créer un **nouveau** quiz, sans être connecté
   à un compte à qui la voix est offerte. Carte d'essai : `4242 4242 4242 4242`,
   une date future, trois chiffres au hasard.
5. Rembourser ce paiement depuis Stripe : le quiz doit revenir à cinq anecdotes.

## Avant la première vraie vente

- [ ] Compléter `lib/vendeur.js`, et faire relire `conditions-de-vente.html`.
- [ ] Adhérer à un médiateur de la consommation : c'est obligatoire.
- [ ] Vercel : l'offre gratuite *Hobby* interdit l'usage commercial.
- [ ] Refaire le webhook en mode réel, vers `https://www.quizentreamis.fr/api/stripe`,
      puis poser les deux secrets réels pour **Production**.
- [ ] Vérifier que le courriel de confirmation arrive : il porte l'accord sur la
      rétractation, et la loi demande qu'il soit envoyé.
- [ ] Regarder les crédits ElevenLabs restants.

## Les applications

Elles ne montrent ni prix, ni lien vers la vente, et « Ouvrir mes quiz » y est
caché. Un organisateur ne peut donc pas y débloquer un achat fait sur le web, ce
qu'Apple n'accepte que si l'appli le vend aussi (règle 3.1.3(b)). Un invité qui
rejoint la partie depuis l'appli, lui, ne débloque rien : il répond.
