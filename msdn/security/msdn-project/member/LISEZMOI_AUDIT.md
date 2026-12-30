# MSDN — Application Membres (audit et corrections du 31 octobre 2026)

Ce ZIP contient uniquement l'application destinée aux membres. Le Founder Center est livré dans une archive séparée.

## Déploiement Cloudflare
1. Créer ou ouvrir le site Cloudflare réservé à l'application Membres.
2. Déployer le contenu de cette archive en conservant la configuration `wrangler.toml`.
3. Laisser Cloudflare installer les dépendances avec `npm ci`, puis exécuter `npm run build`.
4. Vérifier les variables Firebase côté Cloudflare et la configuration Firebase Web dans `public/utilisateur/firebase-config.js`.
5. Après déploiement, tester la connexion d'un compte de test, la lecture des formations/e-books/tutoriels et une tâche de test sur une base de staging.

## Firebase partagé
L'application utilise le projet Firebase MSDN existant et les chemins `msdn/v3` ainsi que certains chemins historiques. Ne remplacez pas la base par un jeu de démonstration. Ne publiez pas les règles `database.rules.json` en production sans comparer d'abord les règles actuellement installées.

## Portefeuille et missions
L'application affiche séparément le solde principal et les récompenses de tâches, et calcule le montant retirable à partir des deux compartiments, moins les réservations en cours. Une approbation de tâche crédite le portefeuille MSDN ; elle n'effectue pas elle-même un transfert Mobile Money.

## Vérifications effectuées
- Suite `npm test` : réussie.
- `node scripts/prebuild.mjs` : réussi.
- Contrôle syntaxique des fichiers JavaScript/MJS : réussi.
- Références locales HTML/CSS : aucun fichier manquant détecté.

Le bundle complet avec esbuild doit encore être confirmé par Cloudflare après installation des dépendances. Les règles Firebase réellement actives et les variables de production ne sont pas lisibles depuis cet environnement.
