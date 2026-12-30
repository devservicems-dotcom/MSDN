# MSDN Founder — Profils Realtime Database

## Fonctionnement

La nouvelle page se trouve dans **GOUVERNANCE → Profils Realtime Database**. Elle est réservée au compte Fondateur principal, côté interface et côté serveur.

Elle lit les profils dans les deux emplacements utilisés par l’application :
- `msdn/v3/users` (schéma courant)
- `users` (schéma historique)

Les profils sont chargés par pages de 100, triées par clé Realtime Database, pour éviter de charger toute la base en mémoire. Un même UID peut apparaître dans les deux onglets si le profil est présent dans les deux chemins. La suppression depuis l’un ou l’autre chemin retire l’ensemble des données Realtime associées à cet UID, pas uniquement la ligne actuellement affichée.

La suppression tente également de supprimer le compte Firebase Authentication associé. Si aucun compte Auth n’existe pour cet UID mais qu’un profil Realtime existe, les données Realtime sont quand même nettoyées.

## Protection de la suppression

Chaque opération exige :
1. Session Fondateur récente (moins de 5 minutes).
2. Code Google Authenticator à 6 chiffres.
3. Code fondateur personnel d’au moins 16 caractères, stocké uniquement sous forme SHA-256.
4. Saisie exacte de `SUPPRIMER` et répétition exacte de l’UID.
5. Vérification qu’il ne reste pas de solde, retrait, commande, mission ou réclamation active.

Le code TOTP utilisé est protégé contre le rejeu et les tentatives sont limitées à cinq par fenêtre de quinze minutes. Le compte cible est désactivé et ses jetons de rafraîchissement révoqués avant le nettoyage Realtime ; Firebase Authentication est supprimé en dernier. Si une étape échoue, l’API ne renvoie pas un succès et l’action peut être reprise par le Fondateur.

## Configuration requise dans Cloudflare

Dans le dossier `security/msdn-project/founder`, définir les secrets dans le Worker Fondateur :

```bash
npx wrangler secret put FOUNDER_TOTP_SECRET --config wrangler.toml
npx wrangler secret put FOUNDER_DELETE_CODE_HASH --config wrangler.toml
```

`FOUNDER_TOTP_SECRET` doit être le secret Base32 du Google Authenticator déjà enrôlé pour le Fondateur. Pour générer une nouvelle valeur et une URI d’enrôlement :

```bash
node --input-type=module -e "import('./server/_totp.js').then(m=>{const s=m.generateSecret(); console.log('FOUNDER_TOTP_SECRET='+s); console.log('URI='+m.otpauthUri(s,'Fondateur MSDN','MS Digital Network'));})"
```

Le code fondateur personnel doit être unique, aléatoire et d’au moins 16 caractères. Calculer son SHA-256 sans mettre le code en clair dans le projet :

```bash
read -rsp 'Code fondateur personnel: ' CODE; echo
printf %s "$CODE" | sha256sum | awk '{print $1}'
unset CODE
```

Copier uniquement l’empreinte hexadécimale de 64 caractères dans le secret `FOUNDER_DELETE_CODE_HASH`.

Si l’un des deux secrets manque, la suppression échoue volontairement avec un message de configuration ; aucune voie de contournement n’est prévue.

## Limites

Cette page liste les profils des deux nœuds `users` et `msdn/v3/users`, pas chaque référence de UID contenue dans tous les autres nœuds Firebase. La suppression balaie les références UID reconnues par le nettoyeur existant. Les médias hébergés dans Cloudinary ou d’autres stockages externes ne sont pas supprimés par cette page ; ils nécessitent leur propre nettoyage et vérification. Les documents financiers ou légaux soumis à une obligation de conservation doivent être traités conformément aux règles applicables.

## Déploiement

Après avoir configuré les deux secrets ci-dessus, depuis `security/msdn-project/founder` :

```bash
npx wrangler deploy --config wrangler.toml
```

Recharge ensuite le Centre Fondateur. La nouvelle entrée apparaît dans **GOUVERNANCE** uniquement sur le compte Fondateur principal.
