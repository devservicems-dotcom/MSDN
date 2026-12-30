# MS DIGITAL NETWORK — Correctif final du parcours de paiement

Date : 22 décembre 2026

## Modifications intégrées

### 1. Récupération après « Failed to fetch »
- La page de suivi n'interprète plus une coupure réseau comme un refus de paiement.
- Elle affiche une vérification en cours et explique clairement de ne pas relancer un deuxième paiement.
- Un nouvel endpoint authentifié `POST /fn/payment-recover` recherche la commande dans l'espace de paiement du compte Firebase connecté uniquement.
- La recherche est limitée au compte de l'utilisateur, protégée par une limitation de fréquence et renvoie les informations minimales nécessaires au suivi.
- Le suivi réessaie la recherche automatiquement pendant une courte période puis conserve un bouton de nouvelle recherche.
- La récupération ne relance jamais un paiement et ne provoque aucun nouveau débit.
- Le cas d'une référence déjà reçue (dont une réponse HTTP 409 « paiement déjà en cours ») est conservé dans le suivi.
- Les commandes carte/OTP historiques restent récupérables ; la carte n'est cependant pas proposée pour l'achat d'un Pass dans l'espace Membres.

### 2. MyNITA et AmanaTa avec KomiPay
- Ajout des choix séparés MyNITA et AmanaTa dans la fenêtre de paiement des Pass et de l'Espace Partenaire.
- Ajout des deux logos dans les cartes Starter/VIP et dans la fenêtre de sélection.
- Les fichiers graphiques utilisés sont les mêmes que ceux de MS Digital Shop : comparaison SHA-256 identique pour les deux logos.
- Codes KomiPay utilisés : `nita_transfert` et `amana_transfert`, comme dans l'intégration Fondateur existante.
- Numéro nigérien obligatoire pour ces deux canaux : indicatif `+227` et exactement 8 chiffres locaux. Le serveur refait cette validation.
- Les deux choix ne sont activés que si les identifiants KomiPay côté serveur sont présents et que le canal n'est pas désactivé dans la configuration du Centre Fondateur.
- Les autres Mobile Money restent proposés via MoneyFusion. Les logos crypto ne sont pas montrés comme moyens de paiement du Pass.

### 3. Cache et continuité
- Le numéro de version des scripts Membres et Suivi de paiement est passé à `20261222-komipay-recovery-v3` pour éviter le maintien d'un ancien JavaScript sur téléphone.
- La page de suivi conserve une navigation explicite vers le portail fournisseur, et la page MSDN reste disponible pour vérifier le statut.
- Les identifiants fournisseur restent côté serveur. Aucun statut « payé » n'est déduit d'une simple redirection.

## Contrôles effectués

- Vérification syntaxique Node.js réussie pour `payment-initiate.js`, `payment-recover.js`, `payment-status.js`, `worker.js`, `app.js` et `paiement.js`.
- 134 scripts de test détectés ; 131 exécutés avec succès.
- Trois scripts (`test-founder-totp-bridge.mjs`, `test-health-auth.mjs`, `test-seo-2027.mjs`) n'ont pas pu s'exécuter car leur dépendance `firebase-admin` n'était pas disponible dans l'environnement. L'installation `npm ci` a dépassé le délai imparti et a été supprimée avant la création de l'archive.
- Les tests ciblés du paiement, de la récupération, des logos, de la sécurité des redirections, de KomiPay et de MoneyFusion passent.

## À configurer / vérifier avant production

1. Déployer le Worker mis à jour pour rendre la route `/fn/payment-recover` disponible.
2. Vérifier dans Cloudflare les secrets KomiPay : `KOMIPAY_API_KEY`, `KOMIPAY_LOGIN`, `KOMIPAY_PASSWORD`, `KOMIPAY_ENV=live` et les variables d'environnement requises par la configuration du projet. Ne jamais mettre ces valeurs dans le JavaScript public.
3. Vérifier dans le Centre Fondateur que MyNITA et AmanaTa sont actifs dans `publicConfig/paymentMethods`.
4. Effectuer une transaction de faible montant avec un vrai numéro MyNITA, puis une autre avec AmanaTa, et confirmer le statut directement côté fournisseur et dans MSDN.
5. Vérifier sur un téléphone que la page de suivi reste ouverte, y compris après une coupure Internet ou un retour depuis le portail de paiement.

## Limites de cette livraison

Cette archive contient le code modifié et les tests locaux. Aucun déploiement Cloudflare ni paiement réel n'a été exécuté depuis cet environnement. Les 131 tests réussis ne remplacent pas une transaction de bout en bout avec les identifiants actifs du compte KomiPay. Le build complet n'a pas pu être certifié ici car l'installation des dépendances n'a pas abouti ; l'environnement Node disponible était également inférieur aux exigences de plusieurs dépendances présentes dans le verrouillage npm.
