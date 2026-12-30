# Routage multi-fournisseurs, modèles gratuits et payants

## Catalogue
Le routeur lit toutes les lignes du catalogue de l'utilisateur jusqu'à la limite de récupération interne de 6 000 lignes. Il n'impose aucun plafond de 20 modèles ni de 6 modèles. Les candidats non disponibles, non textuels, incompatibles avec les capacités demandées, rattachés à une connexion désactivée ou non autorisés par le budget sont écartés.

Le message du chat distingue maintenant :
- le nombre total de modèles stockés dans le catalogue ;
- le nombre de modèles disponibles pour le texte ;
- le nombre de candidats admissibles après filtres ;
- les connexions effectivement utilisées et les connexions activées ;
- le nombre de modèles du premier lot (six maximum).

Si le total admissible est inférieur au nombre de modèles que vous pensez avoir, ouvrez la page Catalogue des modèles, synchronisez chaque connexion active, vérifiez les modèles marqués indisponibles et contrôlez les connexions désactivées.

## Mode gratuit uniquement
Dans **Paramètres → Dépenses chez vos fournisseurs**, si « gratuit uniquement » est activé :
- modèles gratuits confirmés : autorisés ;
- modèles payants : bloqués ;
- le plafond mensuel ne débloque pas les modèles payants tant que ce mode reste activé.

## Mode mixte : gratuits puis payants
Pour autoriser les deux catégories :
1. Désactivez « gratuit uniquement ».
2. Définissez un plafond mensuel estimé supérieur à 0 USD.
3. Vérifiez aussi le plafond individuel de l'agent.
4. Vérifiez la facturation déclarée sur chaque connexion fournisseur.

En mode mixte, les modèles gratuits connus sont classés avant les modèles payants. Si les modèles gratuits sont en erreur ou ne peuvent pas terminer la demande, le routeur peut poursuivre automatiquement avec les modèles payants admissibles. Les modèles payants ne sont jamais appelés lorsque le plafond est nul, déjà atteint, ou que le mode gratuit uniquement est activé.

Les fournisseurs ne publient pas tous les prix modèle par modèle. Pour une connexion payante dont le tarif est absent de l'API, indiquez correctement « compte payant » ; l'application peut permettre l'essai si le budget est autorisé, mais le coût exact ne peut pas être estimé dans le suivi. Surveillez le compte fournisseur. N'indiquez pas « offre gratuite » si cette connexion peut facturer les appels.

## Lots de six — pas un plafond
Le lot contient au maximum six tentatives de modèles. Après six échecs, le routeur annonce le lot suivant et continue avec les modèles admissibles non encore essayés. Exemple :
- 20 candidats : lots 1-6, 7-12, 13-18, 19-20 ;
- 400 candidats : lots de six jusqu'à épuisement ou réussite.

Le routage alterne entre connexions lorsque plusieurs fournisseurs ont des candidats admissibles. Un 429 générique met la connexion fournisseur en pause pour la mission ; un 429 explicitement « upstream » peut ne toucher qu'un modèle. Une erreur `Function id … DEGRADED` est classée comme incompatibilité des outils de ce modèle.

## Limites réelles
Le nombre de modèles n'est pas le nombre de quotas : 100 modèles d'une même connexion peuvent partager une clé, une limite de débit et un solde. Le routeur ne contourne pas les quotas. Il passe à d'autres modèles ou fournisseurs qui sont réellement accessibles et autorisés.

La récupération locale du catalogue lit jusqu'à 6 000 lignes de modèles par utilisateur par mission. Les listes officielles paginées Gemini, Anthropic et Cloudflare sont suivies page par page, avec un maximum de sécurité de 50 pages par connexion.
