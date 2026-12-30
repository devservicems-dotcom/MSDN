# Achat d’e-book sans compte et connecteur Claude

## Achat invité (e-books uniquement)

L’acheteur peut mettre un e-book dans son panier, choisir **Acheter un e-book sans créer de compte**, saisir son adresse e-mail, son numéro de paiement, accepter les conditions et payer. Aucun mot de passe ni formulaire d’inscription MSDN n’est demandé. Le reçu et le lien de téléchargement sécurisé sont envoyés à l’adresse saisie.

Le mode invité utilise techniquement une session Firebase anonyme pour sécuriser le paiement et rattacher temporairement la commande à son acheteur. Cette session ne crée pas de compte MSDN avec identifiant et mot de passe. Le téléchargement sécurisé vérifie la session, le paiement confirmé et la présence exacte de l’e-book dans la commande; pour un PDF protégé, l’adresse de réception est aussi utilisée dans le filigrane. Ouvrez le lien « Mes achats » depuis le même navigateur/appareil que celui utilisé pour payer afin de retrouver la session invitée. Ne videz pas les données du navigateur avant d’avoir téléchargé le livre : la session temporaire ne peut pas être récupérée comme un compte classique. L’e-mail reste indispensable pour le reçu et les communications d’achat.

**Configuration Firebase requise une seule fois :**

1. Ouvrir le projet Firebase `ms-digital-network`.
2. Aller dans **Authentication → Sign-in method**.
3. Activer le fournisseur **Anonymous / Anonyme** et enregistrer.
4. Déployer la version mise à jour de MS CHOP.
5. Vérifier que la connexion Gmail de MS DIGITAL NETWORK est active dans Fondateur (les reçus et liens d’achat utilisent le service Gmail déjà configuré).
6. Faire un essai avec un e-book de test et une adresse e-mail que l’on peut consulter.

Si le fournisseur Anonyme est désactivé, l’écran explique qu’il faut l’activer. Le serveur refuse systématiquement un achat invité si le panier ne contient pas exclusivement des articles de type `ebook`. Le téléchargement invité est lui aussi bloqué si le paiement n’est pas confirmé ou si le produit ne figure pas dans la commande. Les formations, fichiers génériques, services et produits physiques continuent de demander une connexion normale.

Le paiement conserve les moyens réellement disponibles et les validations existantes. Le serveur recalcule les produits et prix depuis le catalogue; le navigateur ne décide pas du montant payé.

## Autorisations Claude (MCP)

Le panneau **Connecter Claude** utilise maintenant des cases Radix uniformes, avec une zone cliquable cohérente, pour chaque autorisation. Les permissions sont indépendantes et sont contrôlées à chaque appel par le serveur MCP.

- `store.archive` / **Archiver ma boutique** : mise en pause réversible; les commandes et historiques restent.
- `store.delete` / **Supprimer définitivement ma boutique** : permet à Claude d’appeler `delete_store`, qui supprime uniquement la boutique sélectionnée du vendeur authentifié et retire ses fiches produits des listes publiques.
- `products.delete` : concerne les produits, pas la boutique entière.
- `withdrawals.request` : prépare une demande de retrait en attente; ne déclenche jamais un paiement automatique.

La suppression définitive exige deux éléments à chaque appel : le nom actuel exact de la boutique et la phrase littérale `SUPPRIMER MA BOUTIQUE`. La simple coche n’exécute rien. Les commandes déjà payées, remboursements, preuves, historiques financiers et fichiers nécessaires aux commandes passées sont conservés. Les actions MCP sont journalisées.

Après modification des autorisations, générer une nouvelle clé MCP depuis le panneau puis remplacer l’ancienne clé dans Claude et reconnecter le serveur (ou ouvrir une nouvelle conversation). La génération d’une clé remplace et invalide immédiatement la clé précédente.
