# Corrections
1. `d1-client.ts` : ajout de `db.auth.getUser()` (manquant) -> le formulaire d'agent ne chargeait ni modèles, ni Skills, ni connecteurs, ni projets.
2. `migrations/0001` + nouvelle `0002_fix_builtin_skill_ids.sql` : les 18 Skills intégrés avaient un id NULL -> impossibles à attacher à un agent.
Déploiement : `npm run cf:deploy` (applique 0002 sur la base distante).

# Nouveautés (agent complet)
- Outil `generate_media` (case « Génération d'images et de vidéos ») : image via /images/generations, vidéo via /videos (format OpenAI/Sora). Connexion OpenAI ou compatible OpenAI requise, avec un modèle image_gen/video_gen découvert. Désactiver « gratuit uniquement » pour un compte payant.
- Outil `deliver_zip` : ZIP final du projet dans livraisons/, lien de téléchargement dans le chat.
- Outil `browser_act` : navigation interactive (goto, click, type, scroll, text, screenshot) dans le Runner. Reconstruire l'image : `docker compose up -d --build` (playwright-core ajouté).
- Modèle d'agent « Motion Design Pro » : bouton sur la page Créer un agent (/agents/new?preset=motion).
- Tests : src/test/new-tools.test.ts (92 tests au total, tous passent).
Limites : pas de contrôle de votre Chrome personnel ; vidéo IA non testée avec un vrai fournisseur.

# Terminal sans Docker (Termux / Linux)
`bash runner/start-sans-docker.sh` : installe les outils (Termux), lance le terminal, affiche le jeton et l'adresse https (cloudflared). Sous Termux : terminal + FFmpeg, mais pas de navigateur (Chromium indisponible). Sans Docker, pas d'isolation : appareil sans données sensibles.

---

## Mise à jour — Assistant MS, modèles d'agents, correctifs base de données

**Nouveau : Assistant MS** (menu « Assistant MS », page `/assistant`)
Un chat qui pilote l'application : il crée et configure des agents (à partir de 12 modèles ou de zéro), modifie leurs instructions/outils/Skills/modèle, duplique, archive, supprime (avec confirmation), crée des Skills et des projets, liste modèles/fournisseurs/runners/connecteurs, lit l'usage, modifie les réglages (confirmation avant d'activer l'usage payant) et ouvre une discussion avec l'agent créé (lien cliquable). Il ne demande jamais de clé API (il renvoie vers /providers). L'outil `studio` est réservé à l'Assistant.

**Nouveau : galerie de modèles** sur `/agents/new` (Motion Design, Full-stack, UI/UX, Montage vidéo, Jeux, Recherche, Rédaction, Cloud/DevOps, Android/PWA, Automatisation, Analyse de données, Généraliste). L'ancien `?preset=motion` fonctionne toujours.

**Corrigé (bug de fond)** : D1 renvoie les booléens en 0/1 → le routeur excluait tous les modèles gratuits en mode « gratuit uniquement », et plusieurs écrans affichaient de mauvais états. Les dates SQLite (`CURRENT_TIMESTAMP`) et ISO étaient mélangées (tri/comparaisons faux). Les liens internes dans les réponses du chat ouvrent désormais la page dans l'app.

**Tests** : 120 tests automatiques (D1, chat de bout en bout avec fournisseur simulé, bascule 429, mode gratuit, Assistant, outils médias/ZIP/terminal/navigateur). Vérification navigateur locale de /assistant et de la galerie.

**Limites honnêtes** : les vrais fournisseurs d'IA (clés, quotas), la génération d'images/vidéos réelle et le Runner Docker n'ont été testés qu'avec des simulations/localement. Le contrôle de votre propre Chrome n'est pas possible depuis un Worker Cloudflare.

## Mise à jour — messages simplifiés et tous les modèles essayés
- Le chat n'affiche plus les noms de fournisseurs/modèles, les « changements automatiques » ni les erreurs techniques : un message court et clair à la place. Les détails restent dans le journal (Activité).
- L'état « Bloqué » devient « En pause ».
- Le routage essaie désormais tous les modèles disponibles un par un (jusqu'à 60 par connexion, 200 au total, 200 tentatives) au lieu de 4 par connexion / 12 au total.

## Mise à jour — routage illimité et médias automatiques
- Plus aucune limite : tous les modèles disponibles sont essayés un par un (1000 ou plus) jusqu'à obtenir une réponse. Mode « gratuit uniquement » : seuls les modèles gratuits sont utilisés.
- `generate_media` cherche seul les modèles image/vidéo disponibles chez vos fournisseurs (gratuits d'abord) et les essaie tous, sans nom de modèle imposé.

## Mise à jour — V2 (20 décembre 2026)
- Types : 0 erreur TypeScript (client D1 typé), code reformaté (Prettier).
- Sécurité : abonnements réservés à l'admin/serveur, consommation et audit en ajout seul, origine contrôlée sur /api/chat.
- Documentation : `docs/PRESENTATION.md` (texte de présentation officiel).
