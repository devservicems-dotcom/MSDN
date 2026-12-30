# Rapport de correction MSDN — commissions et vérification e-mail

## Barème de commissions
- Starter : abonnement 2 000 FCFA, commission fixe 1 000 FCFA.
- VIP : abonnement 5 000 FCFA, commission fixe 2 000 FCFA.
- Partenaire : abonnement 4 000 FCFA, commission fixe 2 500 FCFA.

La valeur Partenaire a été corrigée de 3 500 à 2 500 FCFA dans le calcul central Fondateur. La commission VIP est explicitement fixée à 2 000 FCFA. Les taux par défaut du module membre sont alignés sur le barème de référence pour éviter les divergences entre modules.

## Vérification e-mail
Le parcours existant utilise le service `/fn/auth-email` avec Firebase Admin pour créer le lien puis Gmail OAuth pour l'envoyer. En cas d'échec de ce service, le navigateur tente déjà l'envoi natif Firebase (`sendEmailVerification`), avec un second essai sans URL de retour personnalisée. Le renvoi respecte la limitation anti-abus et ne contourne pas une réponse 429.

Le cache de l'application membre a été invalidé pour que le navigateur recharge la version du parcours de vérification.

## Tests exécutés
- Calculs de commissions Starter/VIP/Partenaire : OK.
- `member/scripts/test-auth-email-fixes.mjs` : OK (test statique).
- `member/scripts/test-msdn-audit-v68.mjs` : OK (test statique).

## Limite de validation
L'envoi réel dans la boîte de réception ne peut pas être confirmé depuis l'archive : il nécessite les identifiants Gmail OAuth et le projet Firebase déployés. Après déploiement, effectuer un test d'inscription et un test de renvoi, puis contrôler les journaux du Worker `msdn-membres` si aucun message n'arrive. Vérifier également les courriers indésirables et les domaines autorisés dans Firebase Authentication.
