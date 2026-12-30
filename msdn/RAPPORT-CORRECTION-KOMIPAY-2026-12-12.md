# Rapport — correctifs KomiPay MSDN

Date : 12 décembre 2026

## Périmètre contrôlé

Les intégrations de paiement KomiPay présentes dans cette archive sont :

- **MSDN Membres** : achats de Pass, dépôts, campagnes, e-books, Marketplace, paiement invité et guichet KomiPay.
- **MSDN Fondateur** : achats de Pass, dépôts, campagnes et guichet KomiPay.
- **MS Digital Shop** : création de boutique, badge vérifié et panier d'achat.

Les répertoires **MSDN AI Growth**, **Gestionnaire IA** et **Founder MCP** ne contiennent pas de route de paiement KomiPay directe dans cette version. Ils n'ont donc pas été présentés comme intégrés à KomiPay ; leurs achats éventuels doivent passer par l'une des routes de paiement ci-dessus.

## Modifications

### Membres et Fondateur

- Les réponses de statut utilisent le même module de normalisation KomiPay.
- Si `reference_transaction` ne retrouve pas la commande, le serveur réessaie avec la référence externe MSDN (`reference_externe`).
- Une réponse générale `{statut: true, code: 200}` sans état de transaction ne valide plus le paiement et autorise le second essai.
- Le guichet hébergé KomiPay peut aussi être vérifié côté serveur lorsque la commande possède une référence exploitable.
- Les méthodes qui n'ont pas de route de statut documentée restent en attente en l'absence de confirmation explicite. Une réponse ambiguë ne crédite donc pas un portefeuille et n'active pas un Pass.
- La vérification carte compare le montant total indiqué par KomiPay au montant commandé ; une différence déclenche une revue manuelle et ne délivre aucun droit.
- L'historique enregistre un résumé nettoyé de la réponse KomiPay au lieu de conserver la réponse brute du prestataire.
- Correction d'un horodatage `now` hors portée dans le retour « en attente » du contrôleur Membres.
- Mise à jour du test du lien 3-D Secure de secours pour refléter le bouton/lien OTP actuellement utilisé dans l'interface.

### MS Digital Shop

- La vérification essaie d'abord la référence fournisseur puis la référence externe MSDN.
- Les champs d'état imbriqués (état, statut, transactionStatus) sont conservés pendant la lecture de la réponse.
- Un paiement ne devient `paid` qu'avec une réponse HTTP valide, une confirmation KomiPay explicite et un état transactionnel de succès, puis avec les références et le montant attendus.
- Les réponses `FAILED`, `FAILURE`, `ECHEC/ÉCHEC`, `REJECTED`, `CANCELLED` et `CANCELED` sont reconnues comme échecs terminaux lorsqu'elles correspondent à la commande.
- Les échecs confirmés libèrent les verrous et réservations du panier. Aucun produit, badge ou droit de boutique n'est délivré sur un échec ou une réponse incertaine.
- Les réponses ambiguës ou les incohérences de montant/référence restent `pending` et doivent être revérifiées ; elles ne deviennent pas des succès.

## Vérifications effectuées

- 22 scripts de régression ciblés Membres exécutés avec succès : références, états KomiPay, 3-D Secure/OTP, paiement hébergé, expiration, e-books, Marketplace, dépôts, suivi de paiement et durcissement.
- 1 test ciblé Fondateur exécuté avec succès : repli sur référence externe, décisions succès/échec/en attente et absence de stockage de la réponse brute.
- 1 test source ciblé Shop exécuté avec succès : repli référence, statut explicite, échec terminal et libération des réservations.
- Contrôles de syntaxe Node réussis pour les fichiers JavaScript modifiés.
- Contrôles de parsing TypeScript réussis pour les fichiers Shop modifiés et leurs tests.
- Contrôle effectué : aucune réponse KomiPay brute n'est conservée dans `statusResponse` des contrôleurs Membres/Fondateur.

## Limites de validation

- Les dépendances du Shop (`vite`, `vitest`, `zod` et les dépendances du projet) ne sont pas installées dans l'environnement de travail. La suite Vitest complète et la compilation Vite n'ont donc pas pu être exécutées ici. Les contrôles de syntaxe/parse ne remplacent pas un build complet.
- Aucun identifiant KomiPay de production ni compte de paiement de test n'était disponible dans cet environnement. Aucun paiement réel ou appel live à KomiPay n'a été effectué.
- Le déploiement Cloudflare n'a pas été exécuté depuis cet environnement. Les résultats ci-dessus concernent le code et les tests locaux uniquement.

## Déploiement

Depuis Termux/Android, après extraction de l'archive :

### Worker Membres

```sh
cd msdn_commissions/security/msdn-project/member
npx wrangler deploy
```

### Worker Fondateur

```sh
cd msdn_commissions/security/msdn-project/founder
npx wrangler deploy
```

### MS Digital Shop

```sh
cd msdn_commissions/shop/MS_DIGITAL_SHOP
npm install
npm run build
npx wrangler deploy
```

Les secrets KomiPay doivent déjà être configurés sur chaque Worker qui les utilise. Ne pas mettre les valeurs de clés, mots de passe ou KEYPASS dans le code ni dans ce rapport.

- Membres/Fondateur : `KOMIPAY_API_KEY`, `KOMIPAY_LOGIN`, `KOMIPAY_PASSWORD`, `KOMIPAY_KEYPASS` pour la carte, ainsi que `KOMIPAY_ENV` et les variables Sandbox si utilisées.
- Shop : `KOMIPAY_API_KEY`, `KOMIPAY_LOGIN`, `KOMIPAY_PASSWORD`, `KOMIPAY_KEYPASS` pour la carte, `KOMIPAY_ENV`, `KOMIPAY_ALLOW_SANDBOX` et les URLs Live/Sandbox si personnalisées.

Avant de reprendre les paiements en production, effectuer une transaction de faible montant contrôlée, vérifier son statut dans KomiPay et confirmer que la commande MSDN est passée une seule fois à `paid`.
