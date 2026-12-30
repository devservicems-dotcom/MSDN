# Correctif PDF nominatif MS CHOP — 23 décembre 2026

## Problème confirmé

Le téléchargement vérifie que les PDF Cloudinary ont été importés comme ressources `image` avec livraison `authenticated`. Or, la route principale d'enregistrement d'un produit (`shop-product.ts`) enregistrait les PDF comme `raw` et omettait le type de livraison. Le téléchargement refusait donc le PDF avec le message demandant une réimportation. La publication d'e-books par le connecteur MCP utilisait elle aussi `raw/private`.

Le contrôle de l'identifiant public Cloudinary exigeait également une extension `.pdf`, alors que la signature d'import des PDF protégés crée volontairement un `public_id` sans extension.

## Correctifs appliqués

- Enregistrement vendeur : les PDF sont maintenant enregistrés comme `image/authenticated`; les autres fichiers numériques restent `raw/private`.
- Validation : l'identifiant Cloudinary autorise le format PDF avec ou sans suffixe `.pdf`, tout en exigeant le préfixe du vendeur et du produit et un identifiant de fichier généré.
- Route d'enregistrement dédiée : alignée sur la même validation et la même métadonnée de protection.
- E-books générés par le connecteur MCP : envoi Cloudinary en `image/authenticated`, métadonnées enregistrées en conséquence et réponse Cloudinary vérifiée (type de ressource, mode de livraison, format PDF et identifiant public) avant la création du produit.
- E-mails d'achat : les PDF ne sont joints que s'ils sont en `image/authenticated`; le serveur applique alors le même filigrane nominatif signé sur chaque page. Les anciens PDF RAW ne sont jamais envoyés sans protection.
- Tests : assertions spécifiques sur le chemin `publish_ebook` du connecteur, le mode `image/authenticated`, les métadonnées enregistrées et la confirmation de la réponse Cloudinary; mise à jour du test historique qui attendait encore le mode `private`.

## Important pour la commande affichée dans la capture

Le PDF actuellement associé au produit a déjà été importé avec l'ancien mode. Ce correctif ne transforme pas rétroactivement ce fichier. Après déploiement de cette version, le vendeur doit ouvrir **Modifier le produit**, sélectionner à nouveau le PDF original dans « Fichier livré », puis enregistrer. Il faut réimporter le fichier original — pas simplement modifier son nom ou ses métadonnées. Les achats existants restent associés au même `productId`; ils ne nécessitent pas un nouvel achat.

La réclamation ouverte doit rester ouverte jusqu'à ce que l'acheteur puisse télécharger le PDF protégé et que le litige soit résolu.

## Limites de vérification

Les vérifications statiques et de cohérence ciblées sont effectuées dans cette archive. La compilation complète, les tests Vitest complets, l'envoi réel sur Cloudinary, le téléchargement authentifié et le déploiement Cloudflare/Firebase doivent encore être exécutés dans l'environnement de déploiement disposant des dépendances et secrets nécessaires.
