# Rapport consolidé — bascule Groq → Gemini 2.5 et audit MSDN

**Date : 23 décembre 2026**  
**Base :** archive corrigée `MSDN-8-WORKERS-APPLICATIONS-CORRIGE-2026-12-23.zip`, issue de l'archive originale du 22 décembre 2026.

## 1. Bascule Groq → Gemini 2.5 Flash

La règle demandée est intégrée aux routeurs de texte suivants :

- **MSDN Growth AI** : Groq est le fournisseur principal lorsque `AI_PROVIDER=groq`. En cas de quota, limite de débit, clé refusée ou indisponibilité fournisseur, le routeur essaie Gemini 2.5 Flash, puis le fournisseur Lovable facultatif. Les outils/appels de fonction sont convertis entre le format OpenAI et le format Gemini pour préserver les appels d'outils.
- **MS Members** : Groq en premier, puis les clés Gemini configurées, avec le modèle de secours `gemini-2.5-flash` par défaut. Rotation des clés Gemini ; les informations affichées et les brouillons enregistrent le fournisseur réellement utilisé.
- **Centre Fondateur** : même ordre Groq → Gemini 2.5 Flash, avec rotation des clés Gemini. Les messages d'erreur et journaux identifient le fournisseur réellement utilisé.
- **MSDN AI Manager** : Groq → Gemini 2.5 Flash → Cloudflare Workers AI (si le binding `AI` existe). Rotation des clés Gemini.
- **MS CHOP / Boutique** : ordre par défaut Groq → Gemini 2.5 Flash → Cloudflare Workers AI. `AI_PROVIDER_ORDER` reste un paramètre de surcharge volontaire.
- **MS Agent Studio** : en stratégie **automatique**, si le modèle principal sélectionné utilise Groq, Gemini 2.5 Flash devient le premier secours lorsqu'un modèle Gemini correspondant existe dans le catalogue. Il doit être connecté, actif, disponible, compatible avec les capacités requises et autorisé par la politique de dépense. En stratégie **manuelle**, seuls le modèle principal et les secours choisis dans les paramètres du membre sont conservés. Les plafonds et le mode « gratuit uniquement » ne sont pas contournés.

La bascule ne contourne pas les quotas. Elle ne peut continuer que si une clé Gemini valide, un modèle accessible et un quota disponible existent. Plusieurs modèles d'un même compte ou plusieurs clés d'un même projet peuvent partager le même quota fournisseur.

## 2. Réparations déjà conservées dans cette archive

### Growth AI — formations

- Correction du nettoyage des documents, qui pouvait cibler les éléments d'autres formations.
- La reprise ordinaire conserve les modules déjà enregistrés et ne génère que les modules manquants.
- Chaque module suit un état de progression ; les leçons terminées ne sont pas remplacées.
- Sauvegarde du brouillon du module avant l'écriture de ses leçons afin de reprendre après interruption.
- Identifiants déterministes des leçons pour éviter les doublons lors d'une relance.
- Bouton « Continuer » distinct de « Recréer » ; la recréation est limitée à la formation sélectionnée et demande confirmation.

### MS Members — profil et Studio IA

- Le téléversement d'une photo de profil est dissocié du téléversement des preuves de tâches.
- Une même image peut être utilisée sur plusieurs comptes ; les règles anti-doublon des preuves de tâches restent actives.
- Le membre peut remplacer sa photo depuis son profil ; l'accès à « Mon profil » ne dépend pas du Pass.
- Les clés Gemini du Studio IA sont parcourues en cas de clé refusée ou de limite ; une demande IA échouée est remboursée selon le circuit existant.

### Documentation et contrôles d'interface

- Mise à jour des consignes de déploiement pour utiliser les chemins et commandes réellement présents dans l'archive.
- Actualisation de tests devenus obsolètes par rapport au texte ou au comportement actuel des pages, sans changer artificiellement le contenu produit.
- Documentation de la règle Groq → Gemini dans Growth, Members, Fondateur, AI Manager, Shop et Agent Studio.

## 3. Audit des pages et projets

L'archive regroupe huit Workers : `ms-chop`, `ms-agent-studio`, `msdn-delivery`, `msdn-founder-mcp`, `msdn-fondateur`, `msdn-ai-growth`, `msdn-membres` et `msdn-ai-manager`.

Les pages et flux recensés dans les tests ont été contrôlés pour les routes, préfixes, menus, navigation, accès, états de disponibilité, messages de statut, règles Firebase, SEO public, flux boutique/paiement, parcours IA, profil et photos. Les corrections ont été limitées aux anomalies confirmées par le code ou par un test reproductible. Les projets Delivery et Founder MCP restent sans changement fonctionnel majeur ; leurs contrôles de routage et d'accès sont passés.

**Limite importante :** il s'agit d'un audit statique et automatisé du code et des parcours couverts par les tests. Toutes les pages n'ont pas été ouvertes dans un navigateur réel avec une session de production ; l'apparence visuelle à chaque taille d'écran et tous les services externes ne peuvent donc pas être certifiés ici.

## 4. Vérifications exécutées

- **1 021 fichiers** JavaScript, MJS, CJS, JSX, TypeScript et TSX analysés par le parseur : **0 erreur de syntaxe**.
- **37 fichiers JSON** valides.
- **9 fichiers TOML** valides.
- Audit d'intégrité Members : **294 fichiers JavaScript**, imports locaux, JSON et routes contrôlés : OK.
- Audit d'intégrité Fondateur : **195 fichiers JavaScript**, imports locaux, JSON et routes contrôlés : OK.
- Tests scripts exécutables : **198 réussis sur 205** ; les **7 autres** sont bloqués avant exécution par l'absence de `firebase-admin` dans l'environnement (4 tests Members, 3 Fondateur).
- Tests de scripts par projet : Growth **2/2**, AI Manager **3/3**, Shop **6/6**, Delivery **1/1** ; tests exécutables Members **139/143**, Fondateur **47/50**.
- Tests partagés : **4/4** réussis.
- Founder MCP : smoke tests de santé, outils, allowlist publique, validation et accès propriétaire : OK.
- Tests ciblés additionnels : reprise de formation, conversion des appels d'outils Growth, bascule Groq 429 → Gemini, rotation de clés, Studio IA, profil/photo, parcours boutique et SEO : OK.
- MS Agent Studio : test d'exécution isolé du routeur vérifiant Groq → Gemini 2.5 Flash en mode auto et absence de modification du mode manuel : OK.

## 5. Limites de validation

- Les dépendances `node_modules` ne sont pas incluses dans l'archive fournie. Sept tests Members/Fondateur ne peuvent pas importer `firebase-admin`. Les tests Vitest de Growth et Agent Studio ainsi que les tests unitaires Vite/React n'ont pas pu être exécutés dans leur environnement de test complet.
- Le contrôle de parsing ne remplace pas une compilation TypeScript complète ni un build Vite.
- Les appels réels aux fournisseurs IA, Firebase, Cloudinary, paiements, notifications et autres services nécessitent les secrets et comptes de production ; ils ne sont pas simulés comme s'ils étaient réellement connectés.
- Aucun Worker n'a été déployé sur Cloudflare depuis cette session et aucune donnée de production n'a été modifiée.

## 6. Configuration nécessaire avant déploiement

Les clés doivent être placées dans les **secrets côté serveur Cloudflare**, jamais dans le code client :

| Worker / plateforme | Variables nécessaires à la bascule |
|---|---|
| `msdn-ai-growth` | `GROQ_API_KEY`, `GEMINI_API_KEY` ou `GEMINI_API_KEYS`, optionnel `GEMINI_FALLBACK_MODEL` ; garder `AI_PROVIDER=groq` |
| `msdn-membres` | `GROQ_API_KEY`, `GEMINI_API_KEY` ou `GEMINI_API_KEYS`, optionnel `GEMINI_FALLBACK_MODEL` |
| `msdn-fondateur` | `GROQ_API_KEY`, `GEMINI_API_KEY` ou `GEMINI_API_KEYS`, optionnel `GEMINI_FALLBACK_MODEL` |
| `msdn-ai-manager` | `GROQ_API_KEY`, `GEMINI_API_KEY` ou `GEMINI_API_KEYS`, optionnel `GEMINI_FALLBACK_MODEL` ; le binding `AI` est le dernier secours |
| MS CHOP | `GROQ_API_KEY`, `GEMINI_API_KEY`, optionnel `GEMINI_FALLBACK_MODEL` ; `AI_PROVIDER_ORDER=groq,gemini,cloudflare` si un ordre personnalisé existe |
| MS Agent Studio | Le membre doit connecter son fournisseur Gemini, synchroniser le catalogue et disposer du modèle `gemini-2.5-flash` ; sélectionner la stratégie automatique pour le secours automatique après Groq |

`GEMINI_API_KEYS` accepte les clés séparées par des retours à la ligne, virgules ou points-virgules. `GEMINI_API_KEY` reste accepté pour une clé unique. Le modèle de secours est `gemini-2.5-flash` par défaut et peut être changé avec `GEMINI_FALLBACK_MODEL`.

**Génération de médias :** la génération d'images, vidéos et audio reste dépendante du fournisseur média compatible (Gemini dans les studios concernés). Groq est utilisé pour le texte et ne peut pas se substituer à une API de génération vidéo ou image.

Après configuration des secrets, déployer chaque Worker avec son `wrangler.toml`/`wrangler.jsonc` et le guide inclus. Conserver les secrets existants Firebase, Cloudinary, paiements, Telegram, VAPID et autres intégrations.
