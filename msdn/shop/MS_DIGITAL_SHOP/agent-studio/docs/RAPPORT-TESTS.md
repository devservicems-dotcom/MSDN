# Rapport de vérification — migration Cloudflare / Cloudinary

## Contrôles exécutés dans l'environnement de préparation

| Contrôle                                                             | Résultat                                                                               |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Conversion du schéma en SQLite compatible D1                         | Réussi                                                                                 |
| Analyse syntaxique TypeScript/TSX des sources (sans compilation)     | 147 fichiers lus, 0 erreur de syntaxe                                                  |
| Exécution de `migrations/0001_initial.sql` avec SQLite               | Réussi                                                                                 |
| Vérification des tables et colonnes                                  | 36 tables détectées; colonnes comparées au registre JSON sans écart                    |
| Présence des Skills intégrés                                         | 18 Skills dans la migration                                                            |
| Dépendances historiques Supabase/Lovable supprimées du manifeste npm | Vérifié dans `package.json`                                                            |
| Vérification des imports locaux relatifs et alias `@/`               | 0 import manquant                                                                      |
| Vérification complète TypeScript / bundle Vite                       | Non exécutée : les dépendances npm n'ont pas pu être installées dans cet environnement |
| Test sur un compte Cloudflare réel                                   | Non effectué                                                                           |
| Test réel Cloudinary et Resend                                       | Non effectué                                                                           |
| Parcours complet d'inscription, session et stockage en production    | À effectuer après déploiement                                                          |

## À tester après déploiement

1. Inscription, connexion, déconnexion et rôle administrateur du premier compte.
2. Isolation entre deux comptes différents.
3. Création d'un agent, d'un projet et d'une conversation.
4. Téléversement/téléchargement/suppression d'un fichier privé via R2.
5. Téléversement et suppression d'un média non confidentiel via Cloudinary dans `public-media/`.
6. Réinitialisation du mot de passe via Resend.
7. Connexion MSDN Firebase et ajout d'un fournisseur IA personnel.

**Important :** ce rapport ne prétend pas que le Worker a été déployé ou testé sur votre compte Cloudflare. Les contrôles indiqués comme réussis portent sur le schéma et les fichiers du projet dans l'environnement de préparation.

## Mise à jour du 20 décembre 2026 — vérifications exécutées

| Contrôle | Résultat |
| --- | --- |
| `npm ci` | Réussi |
| `npx tsc --noEmit` | 0 erreur (191 avant correction) |
| `npx vitest run` | 14 fichiers, 125 tests réussis |
| `npx vite build` | Réussi |
| `npx eslint .` | 0 erreur (avertissements « any » conservés) |

### Correctifs de sécurité
- **Facturation** : un membre pouvait modifier sa propre ligne `subscriptions` (changer de formule sans paiement). Écriture désormais réservée à l'administrateur ou au code serveur.
- **Consommation et journal** : `usage_events` et `audit_logs` sont en ajout seul depuis le client (plus de suppression ni de modification par le membre).
- **/api/chat** : contrôle de l'origine des requêtes ajouté, comme sur les autres routes d'écriture.
- Nouveau fichier de tests : `src/test/security-billing.test.ts`.

### Toujours non testé
Fournisseurs IA réels, génération d'images/vidéos réelle, Runner Docker, déploiement sur un vrai compte Cloudflare.
