# MSDN — Passe 9 (9 décembre 2026)

## Ce qui a changé

### Boutique MS Digital Shop (`shop/MS_DIGITAL_SHOP`)
- Logo encerclé de bleu partout : écran d’ouverture, en-tête, icône de l’application installée (192, 512 et versions « maskable »), icône iPhone, favicon.
- Logos des boutiques : toujours ronds avec le même cercle bleu ; badge « vérifiée » posé sur le logo.
- Section « Boutiques » de l’accueil : cartes plus larges, nom sur deux lignes complètes, plus de barre de défilement sous les catégories.
- Notifications : liste plus lisible (pastille, date courte, non-lues surlignées).
- Alertes du téléphone : nouveau fichier `/shop/sw.js` (notifications uniquement, aucun cache) ; les alertes s’affichent dans la barre de notifications d’Android avec le titre, le texte et l’icône de la boutique.
- Alertes même quand la boutique est fermée : nouvel abonnement de l’appareil (`/shop/api/public/shop-push`) et envoi à chaque notification de commande, paiement, publication, etc.

### Site des membres (`security/msdn-project/member`)
- Pages À propos, CGU, Confidentialité, Mentions légales et Aide : l’en-tête ne reste plus collé en haut et ne recouvre plus le texte ; le menu tient sur une ligne à faire glisser.
- Écran d’accueil avant connexion : plusieurs photos qui défilent (points de navigation, bouton pause, glissement au doigt).
- Notifications du téléphone : petite icône blanche adaptée à Android (`/icons/badge-96.png`).
- `llms.txt` et données structurées : identité, domaine officiel unique, statut réel, fonctionnement et limites.

### Founder Center (`security/msdn-project/founder`)
- « Écran d’accueil des membres » : ajout de plusieurs photos à la fois (10 au maximum), aperçu de chaque photo et bouton « Supprimer ».

## À faire une seule fois pour les alertes de la boutique (téléphone fermé)

Dans Cloudflare, sur le Worker `ms-chop`, ajouter les trois mêmes valeurs que sur les Workers Membres et Fondateur :

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY` (secret)
- `VAPID_SUBJECT`

Sans ces valeurs, la boutique fonctionne normalement et les alertes s’affichent seulement quand elle est ouverte.
Chaque utilisateur active ensuite les alertes dans la boutique : Notifications → « Activer les alertes ».

## Vérifications faites
- Boutique : construction réussie, types vérifiés, 118 tests réussis (dont chiffrement et signature des alertes, contenu des alertes).
- Membres : construction et suite de tests complète réussies.
- Fondateur : construction et suite de tests complète réussies (dont plusieurs photos, suppression, limite de 10).
- Contrôle à l’écran (format téléphone) : accueil de la boutique, défilement des photos, suppression d’une photo, page À propos.

## Non vérifié ici
- Réception réelle d’une alerte sur un téléphone (nécessite le site publié et les clés ci-dessus).
- Envoi réel de photos depuis le Founder Center (nécessite une connexion fondateur).
- Aucun déploiement Cloudflare n’a été fait depuis cette livraison.

## Publication
Utiliser `DEPLOIEMENT_WRANGLER.sh` ou les commandes de `INSTRUCTIONS_DEPLOIEMENT_WRANGLER.md` (boutique, membres, fondateur).
