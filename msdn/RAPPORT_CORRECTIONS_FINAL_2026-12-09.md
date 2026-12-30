# Livraison MSDN — WORK & EARN

Date : 9 décembre 2026

## Fonctionnalités ajoutées

Le Founder Center comprend la rubrique **MSDN WORK & EARN**. Elle est accessible aux membres actifs du Founder Center et utilise une nouvelle API privée `/fn/work-earnings`.

Le fondateur principal dispose d’un catalogue de 13 catégories. Les catégories sont désactivées par défaut et leur tarif initial est de 0 FCFA. Il peut fixer le tarif, les conditions de validation et un plafond journalier, puis activer le travail. Les autorisations requises sont associées à chaque catégorie et vérifiées côté serveur avant l’affichage et la soumission.

Un membre autorisé décrit le travail et fournit une preuve textuelle ou un lien HTTPS. La soumission passe en attente. Un responsable actif disposant de `msdn.tasks.review` ou le fondateur principal peut l’approuver ou la refuser. Un responsable ne peut pas approuver sa propre soumission. Le fondateur principal confirme séparément un paiement réellement effectué.

Les revenus encaissés et dépenses professionnelles validées sont saisis dans un journal financier réservé au fondateur principal. Le serveur calcule les revenus nets comme revenus encaissés moins dépenses validées, puis fixe l’enveloppe à 20 % des revenus nets, avec un plancher de zéro. Une approbation réserve le montant dans une transaction Firebase. Elle est refusée si elle dépasse le budget disponible. Les gains en attente ne sont pas considérés comme engagés ou disponibles. Les paiements restent distincts des gains approuvés.

Le tableau de bord montre les revenus, dépenses, revenus nets, enveloppe de 20 %, montants engagés et disponibles, travaux par statut et total payé. Chaque membre voit ses gains validés du jour et du mois, ses soumissions en attente, ses paiements et son historique. Les demandes et écritures financières utilisent une clé d’idempotence. Les soumissions identiques actives sont refusées. Les changements sont journalisés.

## Bascule depuis l’ancien mécanisme

Les nouveaux crédits automatiques de l’ancien barème et son règlement mensuel automatique sont suspendus. Les soldes, historiques et données déjà enregistrés ne sont pas supprimés ni modifiés. L’ancien écran de barème indique maintenant d’utiliser WORK & EARN. Les anciennes données ne sont pas transférées dans le nouveau registre et restent consultables dans l’espace historique existant.

## Fichiers modifiés et ajoutés

- `security/msdn-project/founder/server/work-earnings.js` : authentification, permissions, catalogue, écritures financières, soumissions, validation, paiement et journalisation.
- `security/msdn-project/founder/server/work-earnings-core.mjs` : calculs purs de budget, engagement et totaux par membre.
- `security/msdn-project/founder/src/worker.js` : route `/fn/work-earnings`.
- `security/msdn-project/founder/public/fondateur/assets/js/app.js` : profils de permissions et interface WORK & EARN responsive.
- `security/msdn-project/founder/server/_work-credit.js` : suspension des nouveaux crédits automatiques et règlements de l’ancien modèle.
- `security/msdn-project/founder/server/founder/msdn-operations.mjs` : refus de l’enregistrement de l’ancien barème.
- `security/msdn-project/founder/scripts/test-work-earnings.mjs` et `package.json` : tests WORK & EARN inclus dans la suite.

Aucune migration Firebase destructive n’est nécessaire. La nouvelle structure `msdn/v3/workEarn/state` est créée au premier usage par le Worker avec ses identifiants serveur. Les règles Firebase, comptes fondateurs et profils n’ont pas été modifiés.

## Tests exécutés

- `npm run build` dans le Worker Fondateur : réussi.
- `npm test` : suite complète réussie, y compris le nouveau contrôle WORK & EARN.
- Contrôles syntaxiques Node.js sur les fichiers JavaScript/MJS modifiés : réussis.
- Le test du modèle financier confirme l’exemple officiel : 100 000 FCFA de revenus moins 30 000 FCFA de dépenses = 70 000 FCFA nets et 14 000 FCFA de budget.
- Les tests vérifient aussi le blocage d’un budget dépassé, l’exclusion des travaux en attente du budget engagé, les totaux personnels, la transaction Firebase, l’anti-auto-validation, l’idempotence et la route Worker.

Les tests ont porté sur les calculs et le code. Les parcours réels Firebase avec les comptes de production et les mouvements de paiement n’ont pas été exécutés. Aucun déploiement Cloudflare n’a été effectué depuis cette livraison.

## Mise en service depuis Android

Après téléchargement et extraction de l’archive dans Termux ou un terminal Linux, ouvrir le dossier du Worker Fondateur :

```bash
cd security/msdn-project/founder
npm ci
npx wrangler@4.172.1 deploy --keep-vars
```

Le terminal doit disposer de l’authentification Cloudflare. Le Worker doit conserver les secrets Firebase existants. Après publication, ouvrir Founder Center, vérifier que la rubrique WORK & EARN est visible pour les profils autorisés, puis configurer les tarifs et inscrire des revenus réellement encaissés et dépenses validées. Les nouveaux types de travail restent désactivés tant que le fondateur ne les a pas tarifés et activés.
