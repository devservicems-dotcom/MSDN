# MSDN Membres — Correctif portefeuille et missions

Cette version conserve le projet Membres séparé et la racine Firebase `msdn/v3`.

## Ce qui change
- Les preuves approuvées créditent `users/{uid}/taskBalance` dans `msdn/v3`, avec `taskRewardIds/{submissionId}` pour empêcher un double crédit.
- Le profil membre est écouté en temps réel ; la récompense apparaît dans « Mon solde tâches ».
- Le solde retirable présenté à l’accueil et au portefeuille additionne `balance + taskBalance`, puis déduit les retraits réservés.
- Une nouvelle demande débite immédiatement les fonds par transaction sur le profil complet ; le détail est conservé dans `withdrawalDebitLedger`.
- Le versement final débite d’abord `balance`, puis `taskBalance`, une seule fois.
- Un retrait `approved` est « approuvé, versement en attente » ; seul `paid` est affiché comme versé.

## Test conseillé sur une base de staging
1. Soumettre une preuve pour un compte test contrôlé.
2. Approuver la preuve dans Founder Center.
3. Vérifier `msdn/v3/users/{uid}/taskBalance` et `msdn/v3/users/{uid}/taskRewardIds/{submissionId}`.
4. Ouvrir l’application membre et vérifier « Mon solde tâches » et « Solde retirable ».
5. Faire une demande de retrait de test ; vérifier `withdrawalReserved`.
6. Faire le transfert réel uniquement en staging/sandbox, puis confirmer `paid` avec la référence.

Une approbation de mission ne déclenche pas automatiquement un transfert Mobile Money. Elle crédite le portefeuille interne. Le versement externe est effectué séparément par le fondateur après demande de retrait.


En cas de refus ou d’annulation, le système restaure automatiquement la répartition débitée. Les anciens retraits qui portent `reserved: true` restent compatibles avec la libération idempotente de leur réservation.
