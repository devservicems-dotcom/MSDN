# MSDN — Passe 7 (9 décembre 2026)

## Fait et vérifié
- MS CHOP, accueil allégé : grande grille de catégories et bouton « Promos » en double remplacés par une seule rangée de filtres (Tout, E-books, Formations, Numérique, Services, Produits, Promos). « Nouveautés » renommé « Tous les produits » (c'était la même liste que le catalogue). Bannière plus compacte.
- Aide intelligente : l'assistant répond à partir des informations de l'app et du catalogue via Lovable AI Gateway (modèle openai/gpt-6-astra), avec repli sur Groq/Gemini/Cloudflare si la clé n'est pas présente. Nouveau bouton « Transmettre au support » : la conversation est envoyée comme demande dans « Assistance » (shop/support), visible par l'équipe dans Administration.
- Tests : Vitest 114/114 OK. Growth Engine : test de connexion OK. Test navigateur connecté avec le compte fondateur : question posée, réponse reçue, bouton support affiché.

## À faire de ton côté
- Déployer : `npx wrangler deploy` dans shop/MS_DIGITAL_SHOP et security/msdn-project/founder (Growth Engine).
- Ajouter le secret LOVABLE_API_KEY au Worker ms-chop pour que l'aide utilise AI Gateway en ligne.
- Change le mot de passe du compte fondateur : il a été partagé dans le chat.

## Pas encore fait
- Refonte écran par écran des pages Membres et Fondateur (Workers Cloudflare, non exécutables dans cet aperçu).
