# Variables et secrets attendus par le code (relevé automatique du 6/12/2026)

Noms exacts lus dans le code. Les valeurs ne sont jamais dans l'archive : à saisir avec
`npx wrangler secret put NOM` dans le dossier de chaque Worker.

## Boutique — shop/MS_DIGITAL_SHOP
Secrets : FIREBASE_SERVICE_ACCOUNT_JSON, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, GROQ_API_KEY,
KOMIPAY_API_KEY, KOMIPAY_LOGIN, KOMIPAY_PASSWORD, KOMIPAY_KEYPASS (paiement carte), SETTINGS_ENCRYPTION_KEY,
VAPID_PRIVATE_KEY (notifications push)
Variables : CLOUDINARY_CLOUD_NAME, GROQ_MODEL, KOMIPAY_ENV, KOMIPAY_ALLOW_SANDBOX,
KOMIPAY_LIVE_BASE_URL, KOMIPAY_LIVE_TOKEN_URL, KOMIPAY_SANDBOX_BASE_URL, KOMIPAY_SANDBOX_TOKEN_URL,
MONEYFUSION_API_URL, VAPID_PUBLIC_KEY, VAPID_SUBJECT

## Membres — security/msdn-project/member
Secrets : FIREBASE_SERVICE_ACCOUNT_JSON, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, GEMINI_API_KEY ou GEMINI_API_KEYS,
GROQ_API_KEY, XAI_API_KEY, CHARIOW_API_KEY, AGORA_APP_CERTIFICATE, GOOGLE_OAUTH_CLIENT_SECRET,
GMAIL_TOKEN_ENCRYPTION_KEY, MEMBER_TOTP_ENCRYPTION_KEY, SETTINGS_ENCRYPTION_KEY, TELEGRAM_BOT_TOKEN,
TELEGRAM_WEBHOOK_SECRET, VAPID_PRIVATE_KEY
Variables : ADMIN_UID, FOUNDER_UID, FOUNDER_OWNER_UID, FIREBASE_DATABASE_URL, CLOUDINARY_CLOUD_NAME, AGORA_APP_ID,
GOOGLE_OAUTH_CLIENT_ID, GEMINI_MODEL, GEMINI_IMAGE_MODEL, GEMINI_TTS_MODEL, GEMINI_VIDEO_MODEL, GROQ_MODEL, XAI_MODEL,
MAIL_SEND_AS, MONEYFUSION_API_URL, MSDN_ALLOWED_ORIGINS, CANONICAL_REDIRECT, DEVICE_TRUST_ENFORCE,
TELEGRAM_BOT_USERNAME, VAPID_PUBLIC_KEY, VAPID_SUBJECT
Liaisons : GROWTH_DB (D1), MSDN_VCF_BUCKET (R2), ASSETS

## Fondateur — security/msdn-project/founder
Secrets : les mêmes que Membres + FOUNDER_TOTP_SECRET, GROWTH_ADMIN_PASSWORD, GROWTH_SESSION_SECRET, MSDN_WORKER_INTERNAL_TOKEN
Variables : + FOUNDER_ALLOWED_ORIGIN, FOUNDER_OWNER_NAME, FOUNDER_URL, MSDN_MEMBER_URL, MSDN_SHOP_URL, TELEGRAM_CHAT_ID,
AI_STUDIO_DAILY_MEDIA_LIMIT_FOUNDER
Liaisons : GROWTH_DB (D1), MSDN_VCF_BUCKET (R2), ASSETS

## Gestionnaire IA — security/msdn-project/msdn-ai-manager
Secrets : TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON
Variables : TELEGRAM_CHAT_ID, GOOGLE_DRIVE_FOLDER_ID ; liaisons de service FOUNDER, MEMBER

## Founder MCP — security/msdn-project/founder-mcp
Variables : FOUNDER_API_BASE_URL, MEMBER_API_BASE_URL

## Notes
- MoneyFusion : le code n'utilise qu'une URL d'API (MONEYFUSION_API_URL), pas de clé séparée.
- IA gratuite : GEMINI (quota gratuit Google AI Studio) et GROQ (quota gratuit) suffisent ; XAI est payant, laisser vide.
- Web Push : utiliser exactement la même paire VAPID sur Membres, Fondateur et Boutique pour maintenir les abonnements de notifications. La clé privée ne doit pas être ajoutée au Founder MCP ni au Gestionnaire IA, qui ne l'utilisent pas.
- La paire VAPID existante est gérée comme secret par Cloudflare et sa clé privée n'est pas lisible via l'API. La boutique doit recevoir cette même valeur depuis une source sécurisée avant que ses notifications push soient actives.

## Ajouts du 6 décembre 2026 (passe Lovable)
- Boutique : secrets facultatifs GEMINI_API_KEY ou GEMINI_API_KEYS, CLOUDFLARE_AI_API_TOKEN ; variables facultatives
  GEMINI_MODEL, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_MODEL, AI_PROVIDER_ORDER. Sans elles, seul Groq est utilisé.
- Gestionnaire IA : secrets facultatifs GEMINI_API_KEY, GROQ_API_KEY ; variables GEMINI_MODEL, GROQ_MODEL ; liaison AI (Workers AI).
- Fondateur : nouvelle tâche planifiée « 0 7 * * * » (briefing du CEO IA, désactivé tant que le Fondateur ne l'active pas).

## MSDN AI GROWTH — growth/MSDN_AI_GROWTH (file D1 + Cron Cloudflare)
Base métier : Firebase Realtime Database (nœud `msdn_ai_growth`) et Firebase Authentication pour l’accès Fondateur.
Planification : Cloudflare D1 (`DB`, base `msdn-growth-engine`) + Cron Trigger `*/5 * * * *` déjà actif dans le Worker Fondateur, relié à Growth via le service binding `GROWTH`. Aucun sixième Cron n’est ajouté au compte.
Stockage des nouveaux fichiers de formation : Cloudflare R2 (`GROWTH_ASSETS_BUCKET`, bucket `msdn-growth-assets`), envoi multipart par morceaux de 8 Mio, limite applicative 200 Mio. L’extraction automatique du texte est limitée à 20 Mio.
Secrets Cloudflare : `FIREBASE_SERVICE_ACCOUNT_JSON`, `TELEGRAM_BOT_TOKEN`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `MSDN_WORKER_INTERNAL_TOKEN` (voix des leçons, facultatif jusqu’à utilisation), `GEMINI_TTS_MODEL` (facultatif ; valeur par défaut dans le code), `SETTINGS_ENCRYPTION_KEY` (facultatif).
Variables : `FIREBASE_DATABASE_URL` (facultative), `FOUNDER_UID`, `GROQ_MODEL`, `AI_PROVIDER`, `LOVABLE_API_KEY` et `LOVABLE_MODEL` si le fournisseur Lovable existant est activé.
Liaisons : D1 binding `DB`, R2 binding `GROWTH_ASSETS_BUCKET`.
Aucune dépendance Firebase Cloud Tasks : ne configure ni `FIREBASE_TASKS_URL`, ni `GROWTH_TASK_SECRET`, ni les anciennes fonctions Firebase de programmation.
Migrations D1 : `npx wrangler d1 migrations apply msdn-growth-engine --remote`.
Guide complet : `growth/MSDN_AI_GROWTH/deploy/LISEZMOI_DEPLOIEMENT.md`.

## KomiPay carte (correctif du 11 décembre 2026)
Aucune nouvelle variable. Rappels pour la carte : KOMIPAY_API_KEY, KOMIPAY_LOGIN, KOMIPAY_PASSWORD, KOMIPAY_KEYPASS,
KOMIPAY_ENV=live, et côté Membres KOMIPAY_BANK_CARD_ENABLED=true.

## Notifications par application
- `MSDN_MEMBER_URL` : URL HTTPS de l’application Members.
- `MSDN_SHOP_URL` : URL HTTPS de MS Digital Shop (facultatif, défaut `https://msdigitalnetwork.site/shop/`).
