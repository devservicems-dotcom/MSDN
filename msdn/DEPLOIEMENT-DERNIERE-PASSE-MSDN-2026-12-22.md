# Déploiement de la dernière passe MSDN

- **MS Digital Shop** : `cd shop/MS_DIGITAL_SHOP && npm ci && npm run build && npx wrangler deploy`
- **Worker Membres** : `cd security/msdn-project/member && npm ci && npm test && npx wrangler deploy`

La dernière passe utilise une route `/s/*` et le Cron existant du Worker Membres (`*/5 * * * *`). Déployer seulement Shop ne publiera donc pas les liens courts ni le rappel de panier ; déployer seulement Membres ne publiera pas le nouveau formulaire vendeur/pixel et le panier modifié.

Vérifier dans le tableau de bord Cloudflare que les variables et secrets Firebase/Gmail déjà utilisés par le projet sont présents. Ne pas créer de fichier `.env` ou `.dev.vars` contenant des secrets dans l'archive source.

Après déploiement :
1. ouvrir une boutique et un produit de test publiés ; tester leurs liens `/s/<slug>` et `/s/p_<id>` ;
2. télécharger les QR Codes et les scanner depuis un autre téléphone ;
3. tester le bouton WhatsApp avec le numéro réel du vendeur ;
4. refuser puis accepter les pixels sur une boutique de test et vérifier l'absence de scripts tiers avant consentement ;
5. activer le rappel panier avec un compte e-mail vérifié et vérifier le message via Gmail après l'échéance ;
6. tester les paiements et les retraits avec de petites opérations réelles et réconciliables.

MS Live reste un écran de pré-lancement « Bientôt disponible » : ne pas annoncer la diffusion, les cadeaux ou la monétisation comme actifs avant leur intégration complète.
