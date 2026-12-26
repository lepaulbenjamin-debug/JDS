# Vendre sur le site, avec Stripe

Deux choses se vendent : les packs de questions et les quiz personnalisés.

**Un pack** coûte 3,99 €, tous les packs 9,99 € : les prix de `packs/*.json`, les
mêmes que dans l'application. L'achat va au compte, qui le rend partout.

**Un quiz personnalisé** se crée, se récolte et se joue gratuitement avec cinq anecdotes. Le quiz
complet coûte 9,99 €, une fois, pour ce quiz-là : toutes les anecdotes, la voix
de Troy, ses piques, et six mois de conservation à compter de l'achat.

```
lib/stripe.js        la page de paiement, la signature des notifications
lib/paiement.js      ce qu'une notification déclenche, et le courriel à l'acheteur
lib/anecdotes.js     le quiz : le verrou (`accesDe`), l'achat, le remboursement
lib/vente-packs.js   les packs : l'achat, le remboursement
api/boutique.mjs     l'adresse qu'appelle /packs-de-questions/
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
- **Un achat d'essai n'ouvre rien sur le vrai site**, même si la préversion partage
  sa base : il est marqué `test`.
- Un compte cité dans `QUIZROOM_VOIX_COMPTES` a tout, sans payer.
- Un paiement qui n'ouvre rien (deux fois le même achat, quiz ou compte supprimé
  pendant le paiement) est remboursé automatiquement.

## Essayer, avec de l'argent factice

Tout se fait en **mode test** chez Stripe, et dans l'environnement **Preview** de
Vercel. Aucune de ces valeurs ne s'envoie par message.

1. Vercel, projet `quiz-entre-amis`, *Settings → Deployment Protection* : créer un
   *Protection Bypass for Automation*. Les préversions sont privées ; sans lui,
   Stripe trouve porte close. Copier aussi l'adresse fixe de la branche : sur la
   page du déploiement, *Domains*, celle qui contient `-git-`. L'autre change à
   chaque envoi.
2. Stripe, en mode test, *Webhooks → Create an event destination*, *Your account*,
   format **Snapshot** (pas *Thin*, que notre code ne lit pas), avec
   `checkout.session.completed`, `checkout.session.async_payment_succeeded` et
   `charge.refunded`. Type *Webhook endpoint*, vers
   `https://ADRESSE-DE-LA-BRANCHE/api/stripe?x-vercel-protection-bypass=SECRET`.
3. Vercel, *Settings → Environment Variables*, en cochant **Preview seulement** :
   `STRIPE_SECRET_KEY` (elle commence par `sk_test_`) et `STRIPE_WEBHOOK_SECRET`
   (`whsec_…`). Vérifier que `ELEVENLABS_API_KEY`, les deux variables Upstash,
   `QUIZROOM_MAIL_CLE` et `QUIZROOM_MAIL_DE` valent aussi pour Preview.
4. Redéployer la préversion, puis y créer un **nouveau** quiz, sans être connecté
   à un compte à qui la voix est offerte. Carte d'essai : `4242 4242 4242 4242`,
   une date future, trois chiffres au hasard.
5. Acheter aussi un pack sur `/packs-de-questions/`, puis *Jouer*.
6. Rembourser ces paiements depuis Stripe : le quiz doit revenir à cinq anecdotes,
   et le pack redevenir achetable.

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

Elles ne montrent aucun lien vers la vente du site. Un pack payé ici s'ouvre dans
l'application avec le même compte : Apple l'accepte parce qu'elle vend les mêmes.

Pour les quiz personnalisés, « Ouvrir mes quiz » y est caché. Un organisateur ne peut donc pas y débloquer un achat fait sur le web, ce
qu'Apple n'accepte que si l'appli le vend aussi (règle 3.1.3(b)). Un invité qui
rejoint la partie depuis l'appli, lui, ne débloque rien : il répond.

## Les codes de réduction

Ils valent pour les quiz personnalisés, pas pour les packs. Tout se fait dans
Stripe, sans redéployer : *Catalogue de produits → Coupons → Créer un coupon*,
puis un *code promotionnel* pour ce coupon (`NOEL50`), avec une date de fin et un
nombre d'utilisations. Un code créé en mode test ne marche pas en réel.

- Ne pas limiter le coupon à un produit : le quiz n'est pas une fiche produit
  chez Stripe, le code serait refusé.
- Si le compte Stripe sert à d'autres sites, leurs codes sans limite de produit
  marchent ici aussi, et l'inverse.
- Un coupon à 100 % ouvre le quiz sans carte.
