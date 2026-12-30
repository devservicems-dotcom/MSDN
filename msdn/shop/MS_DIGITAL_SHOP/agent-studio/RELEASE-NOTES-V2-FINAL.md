# MS AGENT STUDIO V2 — Correctifs et documentation finale

## Catalogue et modèles gratuits/payants
- Aucune limite de 20 modèles dans le routeur.
- Récupération de tous les modèles enregistrés pour un utilisateur, jusqu'à la limite de sécurité de 6 000 lignes par mission.
- Découverte paginée pour Gemini, Anthropic et Cloudflare (jusqu'à 50 pages par connexion).
- En mode mixte, les modèles gratuits confirmés passent avant les modèles payants.
- Les modèles payants ne peuvent être appelés que si « gratuit uniquement » est désactivé, que le plafond mensuel est positif et que le plafond de l'agent n'est pas atteint.
- Les modèles dont la tarification n'est pas exposée ne sont pas estimables : l'application affiche un avertissement et le membre doit surveiller son compte fournisseur.

## Routage par lots
- `ROUTING_BATCH_SIZE = 6`.
- Six est la taille de chaque lot, pas un plafond total.
- Après six échecs, passage automatique au lot suivant jusqu'à réussite ou épuisement des candidats autorisés.
- Les connexions sont alternées au sein des niveaux tarifaires.
- HTTP 429 générique, 429 upstream, erreur `Function id … DEGRADED` ont un traitement distinct.

## Interface et documentation
- Nouvelle page Documentation dans le menu de l'application.
- Guides détaillés du routage et des dépenses.
- Guide Termux complet A à Z, accessible dans la page Documentation et fourni dans le ZIP Runner séparé.
- Téléchargement du Runner Android depuis Outils et intégrations ; le paquet Runner n'inclut pas le code source de l'application.

## Runner Termux
- Scripts d'installation, connexion HTTPS, statut, arrêt et guide A à Z.
- Services supervisés par Runit, écoute locale sur 127.0.0.1:8787, tunnel Cloudflare Quick Tunnel.
- Android peut encore interrompre Termux ; l'adresse Quick Tunnel peut changer.
- La variante native Termux n'est pas isolée par Docker et doit être réservée au téléphone personnel et à des agents de confiance.

## Vérifications dans cette session
- Syntaxe des fichiers TypeScript/TSX modifiés : vérifiée via TypeScript transpile.
- Syntaxe Node.js du Runner : vérifiée.
- Syntaxe Bash des quatre scripts Termux : vérifiée.
- Tests ciblés d'exécution : catalogue de 400 modèles, ordre gratuit avant payant, blocage des payants à budget nul, lots de six, classifications d'erreurs et pagination Gemini simulée.
- La suite Vitest complète, le lint complet et le build Cloudflare n'ont pas été exécutés faute d'installation des dépendances du projet dans cet environnement. Ne pas publier en production avant ces contrôles sur un environnement avec `npm ci`.
