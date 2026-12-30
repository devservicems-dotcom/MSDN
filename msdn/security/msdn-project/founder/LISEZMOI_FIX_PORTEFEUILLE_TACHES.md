# MSDN Founder Center — Correctif missions et retraits

Cette version conserve le portail Fondateurs séparé, les rôles/cofondateurs et la racine Firebase commune `msdn/v3`.

## Ce qui change
- La revue d’une preuve crédite `taskBalance` et inscrit l’identifiant dans `taskRewardIds` dans la même transaction. Une preuve déjà créditée ne peut pas donner une seconde récompense.
- La récompense est visible dans l’application membre et compte dans le total retirable.
- Les deux routes de retrait disponibles dans le projet utilisent désormais le même calcul de portefeuille combiné.
- Un retrait est débité du solde principal puis du solde tâches, avec réservation et journalisation.
- `approved` signifie « approuvé, en attente de versement » ; `paid` signifie que le fondateur a réellement effectué le transfert et saisi une référence.
- Les règles de cadeaux virtuels des lives ne sont pas modifiées.

## Test conseillé sur une base de staging
1. Se connecter au Founder Center avec le compte autorisé.
2. Examiner une preuve test et approuver une seule fois.
3. Vérifier la nouvelle valeur de `msdn/v3/users/{uid}/taskBalance`, l’entrée `taskRewardIds/{submissionId}`, le statut de la soumission et le journal `adminLogs`.
4. Confirmer que la fiche membre montre la récompense dans « Mon solde tâches » et le total dans « Solde retirable ».
5. Traiter une demande de retrait test. Ne choisir « Confirmer le versement » qu’après le transfert externe effectif et avec sa référence.

Ne pas modifier directement les soldes de production pour tester.
