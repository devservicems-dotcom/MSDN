# Déploiement MSDN — procédure finale

## Prérequis locaux
- Node.js 24.12 ou plus récent.
- npm et Bun installés.
- Session Wrangler authentifiée au compte qui héberge les Workers MSDN.
- Accès aux variables/secrets Cloudflare et aux comptes Firebase, Cloudinary, Agora et prestataires de paiement.

## Précontrôles à effectuer avant le déploiement
1. Lire `LIVRAISON_FINALE_MSDN_2026-12-22.md`.
2. Vérifier dans Cloudflare les Workers et les services bindings existants. Le script utilise `--keep-vars` pour conserver les variables, mais il faut vérifier les noms des services et bases D1/R2 avant lancement.
3. Confirmer que les secrets Firebase sont toujours présents pour Membres, Fondateur et MS CHOP.
4. Configurer côté Worker Membres `AGORA_APP_ID` et `AGORA_APP_CERTIFICATE` avant d'ouvrir la bêta Agora.
5. Configurer les trois secrets Cloudinary sur MS CHOP ; activer la livraison PDF authentifiée et les transformations PDF dans le compte.
6. Ne publier les règles Firebase synchronisées qu'après comparaison avec les règles actuellement en production et sauvegarde des règles existantes.

## Lancement depuis la racine de l'archive
```bash
chmod +x DEPLOIEMENT_WRANGLER.sh
./DEPLOIEMENT_WRANGLER.sh
```
Le script installe les dépendances verrouillées, exécute les tests et builds disponibles, puis déploie les Workers listés. Il s'arrête à la première erreur. N'exécute pas le script tant que les prérequis ci-dessus ne sont pas satisfaits.

## Tests de recette après déploiement
- Membres : inscription, connexion, Pass, portefeuille, seuil Niger 1 000 FCFA, UEMOA 2 000 FCFA, autres zones 3 000 FCFA ; tenter un pays sans méthode autorisée et vérifier le refus avant débit.
- MS CHOP : acheter un nouveau PDF et vérifier le filigrane sur plusieurs pages ; réimporter tout ancien PDF `raw` ; acheter une formation avec billets ; contrôler le QR avec le compte vendeur ; rescanner le même QR et vérifier son refus.
- MS Live : tant que les tests Agora ne sont pas terminés, laisser l'interface « Bientôt disponible ». Une fois configuré, créer un direct privé de test, joindre depuis un second appareil, inviter un co-animateur et arrêter le direct. Vérifier que le classement mensuel ne compte que les cadeaux confirmés du mois courant ; les récompenses sont encore manuelles.
- Paiements : faire un test faible montant via le portail officiel de chaque fournisseur activé et vérifier le webhook/la vérification serveur, le reçu et l'absence de double débit.
- Retraits : commencer au Niger puis valider corridor par corridor ; ne pas activer tous les pays sur la seule base du code pays.

## Limites importantes
- Le script ne publie pas les règles Firebase automatiquement.
- Les paiements et retraits réels ne sont pas simulés par les tests statiques.
- L'ouverture MS Live à tous les utilisateurs doit rester bloquée jusqu'à la recette Agora et monétisation.
