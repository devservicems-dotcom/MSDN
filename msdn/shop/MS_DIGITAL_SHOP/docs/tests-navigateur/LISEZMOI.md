# Contrôles dans un navigateur (Playwright, Python)

Ces scripts ont servi à vérifier la refonte de MS Shop et de MSDN Delivery le 13 décembre 2026.
Ils ne modifient aucune donnée réelle.

Préparation : `cd shop/MS_DIGITAL_SHOP && bun install && bunx vite dev --port 5199`, puis
`pip install playwright pillow && playwright install chromium`.

| Script | Ce qu'il vérifie |
| --- | --- |
| `accueil-menu-produit-livreur.py` | Accueil, menu, fiche produit, page d'accueil Delivery (téléphone 390 px et ordinateur 1280 px). Lit le catalogue public réel en lecture seule. |
| `menu-shop-mode-sombre-pages.py` | Tiroir du menu sans chevauchement (mesure des deux lignes « Espace livreur » et « Espace MSDN »), lien `/livreur/`, mode sombre, produit inexistant, panier, boutiques, assistance, absence de défilement horizontal à 360 px. |
| `espace-livreur-connecte-simule.py <approved\|none\|pending\|error>` | Espace livreur connecté. **La connexion Firebase et l'API `/fn/delivery` sont simulées dans le navigateur** : ce script prouve le comportement de l'interface, pas celui du serveur en production. |
