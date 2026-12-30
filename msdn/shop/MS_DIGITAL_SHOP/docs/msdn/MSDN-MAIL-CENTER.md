# MSDN MAIL CENTER
Accès : Founder Center → Messagerie et alertes → MSDN MAIL CENTER (Fondateur principal).

## Déploiement (depuis security/msdn-project)
    cd member && npm install && npx wrangler deploy
    cd ../founder && npm install && npx wrangler deploy

## Secrets (identiques sur msdn-membres et msdn-fondateur)
    npx wrangler secret list
    npx wrangler secret put GOOGLE_OAUTH_CLIENT_ID
    npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET
    npx wrangler secret put GMAIL_TOKEN_ENCRYPTION_KEY
Ne remplacez pas une clé de chiffrement existante : le jeton enregistré deviendrait illisible.

## Google Cloud
- API Gmail activée.
- URI de redirection : https://msdn-membres.msdigitalnetwork.workers.dev/fn/gmail-oauth/callback
- Écran de consentement : openid, email, gmail.send ; gmail.readonly pour l'onglet « Reçus ».
- Compte autorisé : msdigitalnetworkofficiel@gmail.com
- En mode « Test », l'autorisation expire au bout de 7 jours.
