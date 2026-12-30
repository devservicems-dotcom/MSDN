# Livraison finale MSDN — vérification e-mail et déploiement

Date : 9 décembre 2026

## Correction appliquée

Le parcours de vérification e-mail essayait d’abord l’envoi Gmail OAuth. Lorsque la messagerie officielle ou l’URL de retour Firebase n’était pas acceptée, le second essai Firebase pouvait échouer à son tour et afficher un message générique.

Le navigateur essaie maintenant Firebase avec l’URL officielle `https://msdigitalnetwork.site/utilisateur/`, puis le lien sécurisé Firebase par défaut. Gmail OAuth reste le second canal si Firebase ne peut pas envoyer. Les erreurs Firebase les plus utiles sont maintenant affichées clairement, notamment fournisseur e-mail désactivé, domaine non autorisé et limitation temporaire.

La page « Vérifie ton e-mail » a été redessinée pour Android et ordinateur. Elle affiche l’adresse concernée, l’état d’envoi, les trois étapes, les boutons d’action et le contact du support. Le cache JavaScript a été renouvelé avec `email-verification-redesign2`.

## Tests

- Test statique `test-auth-email-fixes.mjs` : OK.
- Syntaxe JavaScript de l’application Membres et des handlers e-mail : OK.
- Build de la Boutique : OK.
- Vérifications HTTP des cinq Workers et des routes publiques : HTTP 200.
- Le HTML public charge la version `email-verification-redesign2` et le JavaScript publié contient le nouveau repli Firebase et le nouvel écran.

## Versions publiées

| Worker | Version | URL de contrôle |
|---|---|---|
| `ms-chop` | `1932332b-3647-409c-b5aa-1e28013d89cd` | `https://ms-chop.msdigitalnetwork.workers.dev/shop/` |
| `msdn-membres` | `245c647e-b1e4-4782-b56e-76e2030e4bf7` | `https://msdn-membres.msdigitalnetwork.workers.dev/utilisateur/` |
| `msdn-fondateur` | `c15ed067-882e-48fd-980d-c0b0f2b1799f` | `https://msdn-fondateur.msdigitalnetwork.workers.dev/fondateur/` |
| `msdn-founder-mcp` | `cd626806-a159-44c7-badd-ebf2b83d6f8d` | `https://msdn-founder-mcp.msdigitalnetwork.workers.dev/health` |
| `msdn-ai-manager` | `2143db12-eab8-440e-8f17-e755f95dd093` | `https://msdn-ai-manager.msdigitalnetwork.workers.dev/` |

Les variables et secrets Cloudflare ont été conservés avec `--keep-vars`. L’archive ne contient aucun secret de production, aucun `node_modules`, aucun cache de build et aucun dossier `.output`.

## Action Firebase à vérifier

Si Firebase refuse encore l’envoi, le projet Firebase doit autoriser `msdigitalnetwork.site` dans Authentication → Settings → Authorized domains et activer le fournisseur E-mail/Mot de passe. Le test réel doit être fait avec une inscription ou un renvoi depuis la page publiée, puis en contrôlant la boîte de réception et les courriers indésirables.
