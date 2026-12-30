# MSDN DELIVERY — Worker dédié

Ce Worker isole les routes publiques du portail livreur (`/livreur/*`) et son endpoint API (`/fn/delivery*`). Il réutilise volontairement les Workers MS CHOP et Membres au moyen de bindings Cloudflare :

- `SHOP` (`ms-chop`) sert l'interface React déjà intégrée au projet.
- `MEMBER` (`msdn-membres`) conserve les validations serveur, Firebase Admin, missions, tarifs, preuves et notifications.

Aucun compte distinct n'est créé : l'interface continue d'utiliser Firebase Auth du projet MSDN partagé.

## Déploiement

Depuis `security/msdn-project/delivery/` :

```bash
npx wrangler deploy
```

Vérifier dans Cloudflare les bindings de services `SHOP` et `MEMBER`, puis tester les URLs `/livreur/` et `/fn/delivery` après déploiement. Le routage `/livreur*` et `/fn/delivery*` est plus spécifique que la route générale du Worker Membres. Ne supprimer aucune variable ni bucket du Worker Membres.
