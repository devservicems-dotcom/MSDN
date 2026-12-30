# MSDN — Founder Center (audit et corrections du 31 octobre 2026)

Ce ZIP contient uniquement le portail Fondateurs. L'application Membres est livrée dans une archive séparée. Les deux sites utilisent le même projet Firebase MSDN, mais des domaines Cloudflare distincts.

## Déploiement Cloudflare
1. Ouvrir le site Cloudflare réservé au Founder Center.
2. Déployer le contenu de cette archive en conservant `wrangler.toml`.
3. Laisser Cloudflare installer les dépendances avec `npm ci`, puis exécuter `npm run build`.
4. Vérifier les variables serveur `FIREBASE_DATABASE_URL` et `FIREBASE_SERVICE_ACCOUNT_JSON`.
5. Configurer les autres variables utilisées (Cloudinary, Google Gemini, Agora, VAPID, `MSDN_MEMBER_URL`) selon les modules activés.
6. Ajouter le domaine du portail aux origines autorisées selon la configuration Firebase/Cloudflare.

## Invitations cofondateurs
- Les invitations sont recherchées par e-mail normalisé, même si elles ont été enregistrées sous une ancienne clé Firebase.
- La création d'une invitation détecte les invitations historiques en attente ou déjà utilisées afin d'éviter les doublons.
- Dans « Équipe fondatrice », le fondateur principal dispose de l'action « Associer compte Firebase existant ». Le serveur exige que l'adresse du compte Firebase existe et soit vérifiée.
- Les permissions d'un accès actif existant sont préservées. Un UID déjà associé à une autre adresse, un compte suspendu ou une invitation rattachée à un autre UID est refusé sans écrasement.
- Pour une personne qui n'a pas encore de compte, l'inscription depuis le portail reste possible avec l'adresse de l'invitation, puis la vérification de l'adresse et la réclamation automatique de l'invitation.

L'envoi automatique d'e-mails d'invitation n'est pas activé sans fournisseur e-mail configuré. Le fondateur doit transmettre le lien d'accès au cofondateur.

## Contenus
Les chemins publics V63 et historiques sont conservés. Les fiches `pending`, `processing`, `unapproved`, brouillon, archivées ou retirées ne sont pas republiées par la synchronisation. Les contenus publiés restent consultables et gérables selon les permissions individuelles.

## Vérifications effectuées
- Suite `npm test` : réussie.
- `node scripts/prebuild-founder.mjs` : réussi.
- Contrôle syntaxique des fichiers JavaScript/MJS : réussi.
- Références locales HTML/CSS : aucun fichier manquant détecté.

Le bundle complet avec esbuild doit encore être confirmé par Cloudflare après installation des dépendances. Les comptes Firebase réels, les règles installées et les secrets de production ne sont pas accessibles depuis cet environnement ; aucun compte ni aucune donnée réelle n'ont été créés, supprimés ou modifiés pendant cet audit.
