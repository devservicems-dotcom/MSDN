# Règles Realtime Database pour MSDN AI GROWTH

Toutes les données de la plateforme sont sous le nœud `msdn_ai_growth` de la Realtime Database
(`ms-digital-network-default-rtdb`). Elles ne sont lues et écrites que par le serveur, avec le compte de
service (qui ignore les règles) après contrôle du compte Fondateur.

Les règles actuelles du projet ferment déjà la racine (`".read": false, ".write": false`) : **rien à ajouter**,
`msdn_ai_growth` est donc fermé aux navigateurs. Ne donne jamais de droit de lecture ou d'écriture sur ce nœud.

Si tu veux l'écrire noir sur blanc dans tes règles, ajoute seulement :

```json
"msdn_ai_growth": { ".read": false, ".write": false }
```

Les fichiers (PDF, ZIP, DOCX, images, vidéos) ne sont plus dans Firebase Storage : ils sont dans Cloudinary.
