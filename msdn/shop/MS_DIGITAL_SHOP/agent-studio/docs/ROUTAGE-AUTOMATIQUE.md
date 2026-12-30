# Routage automatique des modèles

## Principe

Chaque agent peut utiliser le routage automatique. Tous les modèles synchronisés dans le catalogue du membre sont examinés, quelle que soit la connexion fournisseur : OpenRouter, OpenAI, Anthropic, Gemini, Groq, NVIDIA, Mistral, DeepSeek, Cloudflare, Hugging Face ou API personnalisée.

Le routeur n'impose pas de plafond fixe de 6, 12 ou 20 modèles. Il conserve tous les candidats admissibles du catalogue récupéré (jusqu'à 6 000 lignes par utilisateur dans la récupération d'une mission). Les listes paginées prises en charge par Gemini, Anthropic et Cloudflare sont parcourues page par page.

## Ordre de passage

1. Le modèle préféré de l'agent, s'il est autorisé par la politique de dépense.
2. Les modèles de secours prioritaires choisis en mode avancé.
3. Le catalogue automatique, trié par niveau de facturation : modèles gratuits confirmés en premier, offres déclarées gratuites ensuite, modèles payants avec tarif connu après, puis modèles payants dont le fournisseur n'expose pas le prix mais dont la facturation a été déclarée payante.
4. À l'intérieur des niveaux tarifaires, les candidats sont alternés entre les connexions pour éviter de dépendre uniquement d'un fournisseur.

**Secours Groq → Gemini 2.5 Flash :** lorsqu'un agent utilise un modèle Groq comme modèle principal et que sa stratégie est réglée sur « automatique », le routeur place en premier secours le modèle `gemini-2.5-flash` trouvé dans les connexions Gemini du membre. Il n'est ajouté que si la connexion est active, le modèle disponible, les capacités requises présentes et les règles de dépense satisfaites. Le catalogue automatique normal poursuit ensuite avec les autres candidats. En stratégie « manuelle », aucun secours n'est ajouté automatiquement : seuls le modèle principal et les `fallbackIds` choisis par le membre sont utilisés. Aucun compte Gemini ni aucune clé API n'est créé automatiquement.

Un modèle qui ne répond pas aux exigences de la demande est écarté : pas de texte, outils non pris en charge lorsque des outils sont nécessaires, ou vision requise et absente. Les modèles dont les capacités sont inconnues peuvent être testés si le fournisseur ne donne pas l'information.

## Lots de six

Six est uniquement la taille d'un lot d'essais et de suivi. Ce n'est pas une limite du catalogue.

Exemple : 20 candidats admissibles donnent 4 lots (6 + 6 + 6 + 2). Un catalogue de 400 candidats peut donner environ 67 lots. Le passage au lot suivant est automatique après les échecs du lot précédent ; il n'est pas nécessaire de cliquer sur « reprendre » ou de choisir manuellement les modèles suivants.

Les modèles déjà mis en échec pendant la mission ne sont pas réessayés inutilement. Certaines erreurs réseau/serveur peuvent donner lieu à un unique second essai. Le contrôle des dépenses est refait avant chaque appel.

## Dépenses : gratuit uniquement ou mode mixte

Dans **Paramètres → Dépenses chez vos fournisseurs** :

- **Gratuit uniquement activé** : les modèles payants sont bloqués. Le routeur ne peut utiliser que les modèles dont la gratuité est connue ou les connexions que le membre a explicitement déclarées en offre gratuite.
- **Mode mixte** (désactiver « gratuit uniquement ») : les modèles gratuits restent prioritaires, puis les modèles payants autorisés peuvent être essayés comme secours ou suivant le modèle préféré. Il faut définir un plafond mensuel supérieur à 0 USD.
- **Plafond à 0 USD** : aucun appel payant n'est envoyé, même si le mode mixte est activé.
- La limite individuelle de dépense de l'agent est également respectée.

Le coût des modèles sans tarif public ne peut pas être estimé. Dans ce cas, le membre doit déclarer correctement la facturation de la connexion (offre gratuite ou compte payant) et contrôler le solde auprès du fournisseur. Ne déclarez pas une connexion comme gratuite si les appels peuvent être facturés.

## Comprendre le compteur

Le message de routage distingue :
- modèles enregistrés dans le catalogue ;
- modèles disponibles pour le texte ;
- candidats admissibles après filtres ;
- connexions utilisées et connexions actives ;
- taille du premier lot et nombre total de lots.

Par exemple, « 20 candidats sur 400 modèles du catalogue » ne signifie pas qu'un plafond de 20 existe. Cela signifie que 380 modèles n'ont pas passé un ou plusieurs filtres. Le journal explique les exclusions : modèle indisponible, connexion désactivée, capacité absente, gratuit uniquement, plafond atteint ou tarif non déclaré.

Si le catalogue ne montre que 20 modèles au total, synchronisez chaque connexion depuis **Fournisseurs IA → Tester**. Certains fournisseurs peuvent avoir une pagination ; les réponses paginées prises en charge sont parcourues automatiquement.

## Classification des erreurs

| Erreur | Réaction |
|---|---|
| 429 générique ou quota global de connexion | Met la connexion fournisseur en pause pour la mission, puis bascule vers d'autres fournisseurs. |
| 429 explicitement « upstream », « per-model » ou lié à un endpoint | Écarte le modèle concerné et continue avec les autres modèles. |
| 401 / clé invalide / crédit du compte épuisé | Écarte toute la connexion pour la mission. |
| 404 / modèle retiré / fonction outils ou vision non prise en charge | Écarte uniquement le modèle. |
| `Function id … DEGRADED` | Classé comme incompatibilité de l'appel d'outil du modèle ; le routeur poursuit avec un autre candidat. |
| 400/422 générique de format | Compare avec un autre fournisseur, puis arrête si la même demande est rejetée, afin d'éviter des appels répétés et inutiles. |
| 5xx / réseau / délai | Un nouvel essai limité peut être effectué, puis le routeur passe au candidat suivant. |

Le routeur ne contourne pas les quotas. Plusieurs modèles d'une même connexion peuvent partager une seule clé, le même solde et la même limite fournisseur.

## Fichiers principaux

- `src/lib/core/router.ts` : sélection des candidats, niveaux tarifaires et lots de six.
- `src/lib/core/failover.ts` : classification des erreurs.
- `src/lib/core/discovery.ts` : découverte et pagination des modèles.
- `src/lib/chat-run.server.ts` : intégration du routage dans une mission.
- `src/routes/_authenticated/settings.tsx` : mode gratuit ou mixte et plafond mensuel.
