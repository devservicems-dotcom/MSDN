# MSDN Auto-Retrait — plan d'intégration sécurisé

## Configuration décidée
- Déclenchement : automatique dès que le solde retirable atteint 2 000 FCFA.
- Moyens : tous les moyens compatibles avec un véritable versement sortant vers le bénéficiaire.
- Portée : portefeuille membre dans `msdn/v3`.
- État initial : `disabled` (aucun prestataire de payout n'est configuré).
- Frais actuels : le moteur de retrait existant calcule 10 % (`WD_FEE_PCT = 15`). Ne pas modifier sans décision produit explicite.

## État du code existant (dossier member)
- `server/_withdrawal.js` : minimum 2 000 FCFA, validation, transitions, frais de 10 %, rôles de revue.
- `server/_wallet-balance.js` : solde principal + récompenses de tâches, réservation atomique, débit/restauration.
- `server/withdrawal-action.js` : soumission idempotente, réservation du solde, examen fondateur, action manuelle `pay` qui débite le solde après saisie d'une référence.
- `src/worker.js` : tâches planifiées déjà exécutées.
- `wrangler.toml` : cron existant toutes les 5 minutes (`*/5 * * * *`).

## Règle de sécurité essentielle
Ne jamais appeler une API de versement avant d'avoir une capacité de payout documentée et activée par le prestataire. Un endpoint d'encaissement B2C n'est pas un endpoint de décaissement vers le membre. Une réponse HTTP 200 ou une demande acceptée ne signifie pas que le bénéficiaire a reçu l'argent.

Le mode automatique restera désactivé tant que :
1. le compte marchand/agrégateur n'est pas ouvert et KYC approuvé ;
2. le prestataire n'a pas confirmé par écrit le droit d'effectuer des transferts sortants vers les numéros des membres au Niger ;
3. les clés API et secrets ne sont pas configurés comme secrets Cloudflare ;
4. le sandbox et les scénarios de rapprochement ne sont pas testés.

## Architecture cible

### 1. Orchestrateur planifié
Ajouter un module `server/auto-withdrawal-runner.js`, appelé depuis le `scheduled()` existant. Il doit :
- lire le réglage serveur `msdn/v3/settings/autoWithdrawal` ;
- sortir immédiatement si `enabled !== true` ou si le prestataire est `none` ;
- sélectionner un lot borné de demandes éligibles et vérifier le solde retirable via `walletTotals` ;
- créer une demande de retrait idempotente par membre et période/solde, sans dupliquer une demande déjà ouverte ;
- réserver le montant par transaction RTDB avant toute tentative de versement ;
- ne jamais traiter un compte bloqué, un bénéficiaire non vérifié ou une demande déjà en cours.

### 2. Adaptateur prestataire
Ajouter `server/_payout-provider.js` avec un contrat commun :
- `getPayoutCapabilities()` : indique si le fournisseur autorise réellement les payouts au Niger, les réseaux supportés, les devises, les limites et le statut sandbox/live ;
- `createPayout({ amount, currency, recipient, externalReference })` ;
- `getPayoutStatus({ providerReference, externalReference })`.

Le contrat doit renvoyer uniquement `accepted`, `pending`, `succeeded`, `failed` ou `unknown`. Aucun fournisseur non configuré ne doit simuler un succès. Sans adaptateur actif, retourner `PAYOUT_PROVIDER_NOT_CONFIGURED`.

### 3. Cycle de vie et rapprochement
Utiliser des états distincts du circuit de demande :
- `queued` : seuil atteint et bénéficiaire éligible ;
- `reserved` : montant réservé atomiquement ;
- `sending` : requête prestataire lancée avec une référence externe unique ;
- `pending` : fournisseur a accepté mais le règlement n'est pas confirmé ;
- `succeeded` : confirmation fiable du fournisseur ; débit du portefeuille une seule fois ;
- `failed` : échec définitif confirmé ; libération de la réservation ;
- `review_required` : résultat ambigu, timeout ou incohérence ; réservation conservée jusqu'au rapprochement.

Ne jamais libérer une réservation sur un timeout réseau : le prestataire peut avoir exécuté le paiement malgré la perte de réponse. Ne jamais relancer une transaction avec une nouvelle référence si l'ancienne est encore `pending/unknown`.

### 4. Idempotence et sécurité
- Référence externe unique et immuable par payout.
- Verrou RTDB transactionnel pour empêcher deux workers de payer le même retrait.
- Montant, devise, UID, bénéficiaire et référence figés avant l'appel externe.
- Vérification serveur du statut avant débit.
- Débit atomique du portefeuille uniquement après succès confirmé, une seule fois.
- Journal d'audit sans secrets, sans données de carte et sans tokens.
- Limites par membre, plafond journalier, allowlist de réseaux et bouton d'arrêt global.
- Aucun secret dans le frontend, les assets publics ou Git.

## KomiPay : constat documentaire à vérifier avec leur support
La documentation publique décrit :
- B2C Standard pour les paiements de l'entreprise vers le marchand/encaissement client ;
- B2B Standard comme API réservée au profil Agrégateur, avec numéro et pays du bénéficiaire, frais et référence externe ;
- génération de token nécessitant login, mot de passe et clé API ;
- base API Live et Sandbox.

La documentation ne suffit pas à confirmer les conditions commerciales, les limites, les délais, la finalité du payout, les réseaux actifs au Niger, les frais, ni les exigences d'approvisionnement du compte agrégateur. Ne pas considérer l'API B2B comme autorisée pour MSDN avant confirmation écrite de KomiPay. Ne pas utiliser B2C comme substitut de payout.

Questions à adresser à KomiPay :
1. Un compte Agrégateur peut-il verser des gains à des membres tiers au Niger via `b2b_standard` ?
2. Quels réseaux destinataires restent nécessaires pour consulter ou traiter les opérations historiques, et lesquels sont réellement autorisés pour les versements sortants ? Les anciens canaux Airtel Money, Zamani, Moov, MyNITA et Amanata ne doivent pas être proposés comme moyens de paiement MSDN sans activation et validation explicites.
3. Quel est le modèle de financement : solde préfinancé, compte marchand, débit bancaire ou autre ?
4. Quels sont les frais, minimums, maximums, limites journalières et délais de règlement ?
5. Existe-t-il un endpoint de consultation de statut et des webhooks signés pour les transferts B2B ?
6. Quelles procédures KYC/agrément et conditions d'utilisation s'appliquent à une plateforme qui redistribue les gains de ses membres ?
7. Peut-on obtenir des identifiants Sandbox et des cas de test de payout ?

Support public KomiPay : support@komipay.com ; +227 80 60 30 30.

## Plan de test avant activation
- Solde inférieur à 2 000 FCFA : aucun retrait automatique.
- Solde exactement égal à 2 000 FCFA : une seule demande créée.
- Solde supérieur au seuil : appliquer une règle explicite de montant (solde entier ou plafond configuré) ; ne pas inventer de règle silencieuse.
- Deux cron concurrents : un seul payout.
- Timeout après envoi : état `review_required`, pas de deuxième envoi.
- Statut fournisseur `pending` : réservation conservée, pas de débit.
- Succès confirmé : débit atomique unique et notification.
- Échec définitif : réservation libérée et notification.
- Profil bloqué, numéro invalide ou réseau non supporté : aucun appel fournisseur.
- Prestataire absent ou désactivé : aucun appel externe et aucun débit.

## Décision restant à confirmer
Le seuil de 2 000 FCFA est validé. Il reste à décider si le payout porte sur le solde entier disponible ou sur un montant fixe de 2 000 FCFA à chaque déclenchement. Le mode actuel ne doit pas être activé en production avant cette décision et l'approbation du prestataire.
