# Régénère la page d'accueil publique (member/public/index.html) et sa feuille de style unique.
import json, re, html as H, pathlib
root = pathlib.Path(__file__).resolve().parents[1] / "security/msdn-project/member/public"
old = (root / "index.html").read_text()
V = "20261222-premium2"

ld = json.loads(re.search(r'<script type="application/ld\+json">([\s\S]*?)</script>', old).group(1))
faq = ld["@graph"][2]["mainEntity"]
for q in faq:
    if q["name"] == "Quels moyens de paiement sont acceptés ?":
        q["acceptedAnswer"]["text"] = "Par Mobile Money : MTN MoMo, Moov Money, Airtel Money, Orange Money, Wave et Mixx by Yas (ex T-Money). MyNITA et AmanaTa sont proposés aux numéros du Niger (+227). Les moyens réellement disponibles sont affichés avant de payer, et rien n’est activé avant la confirmation du paiement."
    if q["name"] == "Qu’est-ce que MS Digital Network (MSDN) ?":
        q["acceptedAnswer"]["text"] = q["acceptedAnswer"]["text"].replace("collaborer conçue au Niger", "collaborer, conçu au Niger").replace("Elle réunit", "Il réunit")
    q["acceptedAnswer"]["text"] = q["acceptedAnswer"]["text"].replace(" (2FA TOTP), Cloudflare Turnstile et le contrôle", ", un contrôle anti-robot et le contrôle")
ld["@graph"][0]["slogan"] = "Vos compétences. Vos projets. Votre réseau."
ld_json = json.dumps(ld, ensure_ascii=False).replace("<", "\\u003c")
esc = H.escape

TITLE = "MS Digital Network : écosystème digital au Niger pour l’Afrique"
DESC = "MS Digital Network (MSDN) : formations, business en ligne, boutique MS CHOP, affiliation, livraison et outils IA pour apprendre, vendre et développer ses revenus en ligne au Niger et dans toute l’Afrique. Paiement Mobile Money."
KEYS = "MS Digital Network, MSDN, écosystème digital Niger, plateforme digitale Afrique, formation en ligne Niger, business en ligne Afrique, gagner de l’argent en ligne, affiliation Afrique, parrainage Mobile Money, vendre e-book, boutique en ligne Niger, MS CHOP, MS Agent Studio, agent IA Afrique, marketplace Afrique"

APPS = [
  ("/utilisateur/", "👤", "Espace Membres", "Formations, réseau, portefeuille et campagnes.", "Ouvrir mon espace"),
  ("https://msdigitalnetwork.site/shop/", "🛍️", "MS CHOP", "La marketplace de toute l’Afrique. Achetez malin, vendez partout.", "Ouvrir la boutique"),
  ("https://ms-agent-studio.msdigitalnetwork.workers.dev/", "IA", "MS Agent Studio", "Imaginez. Créez. Automatisez. Réalisez. Vos agents IA.", "Découvrir le studio"),
  ("/shop/livreur", "🛵", "MSDN Delivery", "Devenez livreur partenaire et suivez vos missions.", "Espace livreur"),
]
TRUST = [
  ("📲", "Paiement Mobile Money", "MTN MoMo, Moov, Airtel, Orange, Wave, Mixx by Yas. MyNITA et AmanaTa au Niger."),
  ("🇳🇪", "Conçu au Niger pour l’Afrique", "Pensé pour le téléphone et les réalités locales."),
  ("⚖️", "Règles transparentes", "Aucun gain automatique promis : revenus liés aux ventes et missions validées."),
  ("🛡️", "Compte protégé", "Validation en deux étapes et contrôle des appareils autorisés."),
]
PILLARS = [
  ("paiement", "Marketplace digitale", "Vendez et achetez e-books, formations, services et produits avec paiement protégé.", "/shop/", "Ouvrir MS CHOP", "Paiement Mobile Money sur téléphone dans une boutique africaine"),
  ("formation", "Formations entrepreneuriat", "Cours, tutoriels et e-books pour lancer un business en ligne rentable.", "/conseils/", "Lire les guides", "Jeunes entrepreneurs en formation au business en ligne"),
  ("reseau", "Réseau professionnel", "Parrainage, profils professionnels, messages et campagnes Diffuseur.", "/utilisateur/", "Rejoindre le réseau", "Membres du réseau professionnel MS Digital Network"),
]
TOOLS = [
  ("IA", "Studio & assistant IA", "Textes et contenus préparés avec l’IA, pour les Partenaires actifs."),
  ("✨", "Statut Pro", "Publiez vos nouveautés et vos offres."),
  ("💬", "Messagerie", "Échangez sans quitter MSDN."),
  ("📇", "Réseau VCF", "Profils professionnels et contacts partagés."),
  ("👛", "Portefeuille", "Opérations, retraits et reçus."),
  ("🎯", "Diffuseur", "Campagnes ouvertes et suivi des preuves."),
  ("🏅", "Espace VIP", "Publication de produits et avantages VIP."),
  ("🔔", "Notifications", "Annonces, classements et alertes."),
]
ROWS = [
  ("Créer son compte et découvrir la plateforme", "✓✓✓✓"),
  ("Acheter sur la Marketplace et MS CHOP", "✓✓✓✓"),
  ("Parrainer avec son code à 6 chiffres ou son lien", "✓✓✓✓"),
  ("Avantages Starter du catalogue", "—✓✓✓"),
  ("Espace VIP et publication de produits", "——✓✓"),
  ("Tâches Partenaire et Studio IA", "———✓"),
  ("Badge vérifié pendant la période active", "———✓"),
]
STEPS = [
  ("Créez votre compte", "Avec une adresse e-mail que vous vérifiez. Un code d’invitation est accepté."),
  ("Choisissez un Pass", "Le Pass est activé seulement après la confirmation du paiement."),
  ("Utilisez les outils", "Ressources, Marketplace et réseau selon votre Pass."),
  ("Suivez vos demandes", "Retraits, preuves et messages dans vos notifications."),
]

def card_apps():
    return "".join(f'<a class="app reveal" href="{u}"><span class="app-ico" aria-hidden="true">{i}</span><b>{esc(n)}</b><span>{esc(d)}</span><em>{esc(c)} →</em></a>' for u,i,n,d,c in APPS)
def trust():
    return "".join(f'<li class="reveal"><span aria-hidden="true">{i}</span><div><b>{esc(t)}</b><p>{esc(d)}</p></div></li>' for i,t,d in TRUST)
PAY = [("mtn-momo","MTN MoMo"),("moov-money","Moov Money"),("airtel-money","Airtel Money"),("orange-money","Orange Money"),("wave","Wave"),("mixx-by-yas","Mixx by Yas"),("mynita","MyNITA (Niger)"),("amanata","AmanaTa (Niger)")]
def paylogos():
    return "".join(f'<li><img src="/utilisateur/logos/{f}.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>{esc(l)}</span></li>' for f,l in PAY)
def pillars():
    return "".join(f'<article class="pillar reveal"><img src="/photos/{p}.webp?v=20261209-opt1" alt="{esc(a)}" width="1100" height="733" loading="lazy" decoding="async"><div><h3>{esc(t)}</h3><p>{esc(d)}</p><a href="{u}">{esc(c)} →</a></div></article>' for p,t,d,u,c,a in PILLARS)
def tools():
    return "".join(f'<article class="reveal"><span class="ico" aria-hidden="true">{i}</span><h3>{esc(t)}</h3><p>{esc(d)}</p></article>' for i,t,d in TOOLS)
def rows():
    out=""
    for label,marks in ROWS:
        out+=f'<tr><th scope="row">{esc(label)}</th>'+"".join(f'<td class="{"yes" if m=="✓" else "no"}">{m}</td>' for m in marks)+'</tr>'
    return out
def steps():
    return "".join(f'<li class="reveal"><span>{n+1}</span><b>{esc(t)}</b><p>{esc(d)}</p></li>' for n,(t,d) in enumerate(STEPS))
def faqs():
    return "".join(f'<details class="reveal"{" open" if n==0 else ""}><summary>{q["name"]}</summary><p>{q["acceptedAnswer"]["text"]}</p></details>' for n,q in enumerate(faq))

page = f'''<!doctype html>
<html lang="fr" class="no-js">
<head>
<meta name="google-adsense-account" content="ca-pub-2923806961592071">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><script>(()=>{{let mode="light";try{{const saved=localStorage.getItem("msdn-theme");if(saved==="dark"||saved==="light")mode=saved;}}catch{{}}document.documentElement.dataset.msdnTheme=mode;document.documentElement.dataset.theme=mode;}})();</script>
<title>{TITLE}</title>
<meta name="description" content="{esc(DESC)}"><meta name="keywords" content="{esc(KEYS)}"><meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"><meta name="author" content="Abou Sofiane Mahamane Sani Sady"><meta name="theme-color" content="#071230">
<link rel="icon" type="image/png" href="/favicon-64.png?v=20261209-opt2" sizes="64x64"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="canonical" href="https://msdigitalnetwork.site/">
<meta property="og:type" content="website"><meta property="og:locale" content="fr_FR"><meta property="og:site_name" content="MS Digital Network"><meta property="og:url" content="https://msdigitalnetwork.site/"><meta property="og:title" content="{TITLE}"><meta property="og:description" content="{esc(DESC)}"><meta property="og:image" content="https://msdigitalnetwork.site/og-image.png"><meta property="og:image:secure_url" content="https://msdigitalnetwork.site/og-image.png"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="MS Digital Network — réseau, formations et opportunités numériques"><meta property="og:video" content="https://msdigitalnetwork.site/media/msdn.mp4"><meta property="og:video:type" content="video/mp4"><meta property="og:video:width" content="1280"><meta property="og:video:height" content="720"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{TITLE}"><meta name="twitter:description" content="{esc(DESC)}"><meta name="twitter:image" content="https://msdigitalnetwork.site/og-image.png"><meta name="twitter:image:alt" content="MS Digital Network">
<link rel="alternate" type="text/plain" href="/llms.txt" title="Résumé pour assistants IA">
<link rel="preload" as="image" href="/media/msdn-poster.jpg?v={V}" fetchpriority="high">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Sora:wght@600;700;800&display=swap">
<link rel="stylesheet" href="/home-optimized.css?v={V}">
<style>@media(max-width:560px){{.features,.plans,.steps,.member-stat-grid{{grid-template-columns:minmax(0,1fr)!important}}}}</style>
<script type="application/ld+json">{ld_json}</script>
<script src="/safe-ui-messages.js" defer></script>
</head>
<body>
<a class="skip" href="#accueil">Aller au contenu</a>
<header class="top"><a class="brand" href="#accueil"><img src="/logo-msdn.png?v=20261211-clean-mark" alt="Logo officiel de MS Digital Network" decoding="async" width="44" height="44"><span><b>MS DIGITAL</b><small>NETWORK</small></span></a><button class="hamb" id="hamb" aria-label="Ouvrir le menu" aria-controls="nav" aria-expanded="false"><span></span><span></span><span></span></button><nav id="nav"><a href="#apropos">La plateforme</a><a href="/shop/">Boutique MS CHOP</a><a href="/conseils/">Conseils</a><a href="/applications/">Applications</a><a href="/about.html">À propos</a><a href="/help.html">Aide</a><a href="/actualites" class="nav-link">Actualités</a><a class="navbtn" href="/utilisateur/">Connexion / Inscription</a></nav></header>
<main id="accueil">
<section class="hero"><video class="hero-film" autoplay muted loop playsinline preload="metadata" poster="/media/msdn-poster.jpg?v={V}" aria-hidden="true"><source src="/media/msdn.mp4?v={V}" type="video/mp4"></video><div class="hero-shade" aria-hidden="true"></div><div class="hero-in"><span class="eyebrow">APPRENDRE · ENTREPRENDRE · COLLABORER</span>
<h1>L’écosystème digital <em>du Niger pour l’Afrique.</em></h1>
<p class="hero-slogan">Vos compétences. Vos projets. Votre réseau.</p><p class="hero-text">Formations, boutique en ligne, affiliation, livraison et outils IA réunis dans une seule plateforme pensée pour le téléphone.</p><div class="actions"><a class="primary" href="/utilisateur/">Rejoindre MS Digital Network <span aria-hidden="true">→</span></a><button class="secondary" id="installPwa" type="button">↓ Installer l’application</button></div><ul class="hero-chips"><li>🔐 Compte gratuit</li><li>📲 Mobile Money</li><li>🌍 54 pays d’Afrique</li></ul></div></section>

<section class="section apps-band" aria-labelledby="apps-title"><span class="eyebrow">UN COMPTE, QUATRE APPLICATIONS</span><h2 id="apps-title">Tout l’écosystème MSDN dans votre poche.</h2><div class="apps">{card_apps()}</div></section>

<section class="section" aria-label="Pourquoi faire confiance à MSDN"><ul class="trust">{trust()}</ul><h2 class="pay-title">Payez avec le moyen que vous utilisez déjà</h2><ul class="paylogos" aria-label="Moyens de paiement acceptés">{paylogos()}</ul></section>

<section class="section center" id="piliers"><span class="eyebrow">MARKETPLACE · FORMATIONS · RÉSEAU</span><h2>Marketplace digitale, formations entrepreneuriat et réseau professionnel.</h2><p class="lead">Trois piliers pour gagner en compétences et développer une activité en ligne en Afrique, avec des paiements Mobile Money.</p><div class="pillars">{pillars()}</div></section>

<section class="section tinted center" id="apropos"><span class="eyebrow">L’ÉCOSYSTÈME MSDN</span><h2>Plus qu’un profil : un environnement de travail.</h2><p class="lead">Un point d’entrée unique pour développer des compétences, structurer une activité et rencontrer des professionnels. Les outils s’activent selon les droits de votre compte.</p><div class="tools">{tools()}</div></section>

<section class="section center band-night" id="diffuseur"><span class="eyebrow">DIFFUSEUR</span><h2>Participez aux campagnes de diffusion.</h2><p class="lead">Les membres éligibles consultent les campagnes ouvertes, publient le contenu demandé et transmettent une preuve depuis leur espace MSDN. Les conditions, le barème applicable et le budget disponible sont affichés dans chaque campagne.</p><p class="fine">Une éventuelle rémunération dépend des vues vérifiées et acceptées par l’équipe, du niveau d’accès du membre et du budget restant de la campagne. Aucun gain n’est garanti. Une preuve ne peut être validée qu’une seule fois.</p><a class="primary" href="/utilisateur/">Voir les campagnes <span aria-hidden="true">→</span></a></section>

<section class="section center" id="offres"><span class="eyebrow">ABONNEMENTS</span><h2>Gagner de l’argent en ligne en Afrique avec Mobile Money : comparez les accès.</h2><p class="lead">Tarifs réels, affichés avant l’inscription. Aucun gain n’est garanti : les revenus dépendent de vos ventes, de vos parrainages confirmés et de vos missions validées.</p>
<div class="plans"><article class="plan reveal"><span class="plan-tag">STARTER</span><h3>Pass Starter</h3><p class="plan-price"><span class="m27-price" data-pass-price="starter">Affiché avant paiement</span></p><p>Les avantages Starter disponibles dans l’application, selon le catalogue publié. Le tarif actuellement configuré est affiché avant toute confirmation de paiement.</p><a class="secondary" href="/utilisateur/">Découvrir Starter</a></article><article class="plan featured reveal"><span class="plan-tag">VIP</span><h3>Pass VIP</h3><p class="plan-price"><span class="m27-price" data-pass-price="vip">Affiché avant paiement</span></p><p>Les avantages VIP, dont la publication de produits et la possibilité de candidater à l’Espace Partenaire. Le tarif actuellement configuré est affiché avant toute confirmation de paiement.</p><a class="primary" href="/utilisateur/">Découvrir VIP</a></article></div>
<details class="compare reveal"><summary>Comparer le Compte gratuit, Starter, VIP et Partenaire</summary><div class="compare-wrap"><table><caption>Comparatif Compte gratuit, Pass Starter, Pass VIP et Espace Partenaire</caption><thead><tr><th scope="col">Ce que vous pouvez faire</th><th scope="col">Gratuit</th><th scope="col">Starter</th><th scope="col">VIP</th><th scope="col">Partenaire</th></tr></thead><tbody>{rows()}</tbody></table></div><p class="fine">Les prix affichés sont ceux configurés pour le paiement (promotions comprises). L’Espace Partenaire nécessite un VIP actif : la première activation est offerte et dure 30 jours, puis le renouvellement est proposé dans l’application.</p></details></section>

<section class="section tinted center" id="communaute"><span class="eyebrow">NOTRE COMMUNAUTÉ</span><h2>Quatre étapes pour démarrer.</h2><ol class="steps">{steps()}</ol><p class="fine">MS Digital Network rassemble des membres, des ressources et des outils numériques. Les statistiques de comptes et d’abonnements ne sont pas publiées ici tant que leur méthode de calcul et leur actualisation ne peuvent pas être garanties.</p></section>

<section class="section center" id="publicite" aria-label="Annonce sponsorisée">
  <div class="ad-box">
    <ins class="adsbygoogle"
         style="display:block"
         data-ad-client="ca-pub-2923806961592071"
         data-ad-slot="8122826070"
         data-ad-format="auto"
         data-full-width-responsive="true"></ins>
  </div>
  <script>(adsbygoogle = window.adsbygoogle || []).push({{}});</script>
</section>

<section class="section center" id="catalogue" aria-labelledby="catalogue-title"><span class="eyebrow">NOS PROJETS</span><h2 id="catalogue-title">Catalogue</h2><p class="lead">Les projets publiés par MS Digital Network.</p><div id="projectGrid" class="project-grid" data-fallback-ready="1" aria-live="polite"><article class="project-card m27-pillar"><span class="pi" aria-hidden="true">🛍️</span><h3>Marketplace &amp; MS CHOP</h3><p>Achetez et vendez e-books, formations, services et produits avec paiement protégé.</p><a href="/shop/">Ouvrir la boutique →</a></article><article class="project-card m27-pillar"><span class="pi" aria-hidden="true">🎓</span><h3>Formations</h3><p>Cours, tutoriels vidéo et e-books accessibles selon votre Pass.</p><a href="/utilisateur/">Voir les formations →</a></article><article class="project-card m27-pillar"><span class="pi" aria-hidden="true">IA</span><h3>MS Agent Studio</h3><p>Créez vos agents IA et confiez-leur vos missions.</p><a href="https://ms-agent-studio.msdigitalnetwork.workers.dev/">Découvrir le studio →</a></article></div></section>

<section class="section tinted center" id="faq"><span class="eyebrow">QUESTIONS FRÉQUENTES</span><h2>Affiliation, business en ligne et paiements : vos questions.</h2><div class="faq">{faqs()}</div></section>

<section class="section cta-final"><div><h2>Votre réseau commence aujourd’hui.</h2><p>Créez votre compte gratuitement et découvrez la plateforme avant de choisir un Pass.</p><div class="actions"><a class="primary" href="/utilisateur/">Créer mon compte <span aria-hidden="true">→</span></a><button class="secondary" id="installPwaBottom" type="button">↓ Installer l’application</button></div><p class="fine">Applications reliées : <a href="https://msdigitalnetwork.site/shop/">MS CHOP</a> · <a href="https://msdigitalnetwork.site/utilisateur/">Espace Membres</a> · <a href="https://msdigitalnetwork.site/conseils/">Conseils</a> · <a href="https://msdigitalnetwork.site/applications/">Applications</a></p></div></section>
</main>
<footer><b>MS DIGITAL NETWORK</b><span>Vos compétences. Vos projets. Votre réseau.</span><nav class="public-info-nav" aria-label="Informations MSDN"><a href="/">Accueil</a><a href="/about.html">À propos</a><a href="/terms.html">CGU</a><a href="/privacy.html">Confidentialité</a><a href="/legal.html">Mentions légales</a><a href="/help.html">Aide</a><a href="/shop/">Boutique</a><a href="/conseils/">Conseils</a><a href="/llms.txt">Résumé IA</a></nav><small>© <span id="year"></span> MS Digital Network · Fondateur : Abou Sofiane Mahamane Sani Sady · Domaine officiel unique : msdigitalnetwork.site</small></footer>
<script>document.getElementById('year').textContent=new Date().getFullYear();document.getElementById('hamb').addEventListener('click',()=>{{const open=document.getElementById('nav').classList.toggle('open');document.getElementById('hamb').setAttribute('aria-expanded',String(open))}});document.querySelectorAll('#nav a').forEach(a=>a.addEventListener('click',()=>{{document.getElementById('nav').classList.remove('open');document.getElementById('hamb').setAttribute('aria-expanded','false')}}));let installPrompt=null;window.addEventListener('beforeinstallprompt',e=>{{e.preventDefault();installPrompt=e}});async function installApp(){{if(installPrompt){{installPrompt.prompt();try{{await installPrompt.userChoice}}catch{{}}installPrompt=null;return}}if(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches){{alert('MS Digital Network est déjà installée.');return}}alert('Pour installer MSDN, ouvrez le menu ⋮ de Chrome puis choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ». Sur iPhone : bouton Partager de Safari, puis « Sur l’écran d’accueil ».')}}['installPwa','installPwaBottom'].forEach(id=>document.getElementById(id).addEventListener('click',installApp));if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js',{{scope:'/'}}).catch(e=>console.warn('Service worker indisponible',e)));const film=document.querySelector('.hero-film');if(film&&(navigator.connection&&navigator.connection.saveData||window.matchMedia('(prefers-reduced-motion: reduce)').matches)){{film.removeAttribute('autoplay');film.pause()}}</script>
<script src="/msdn-2027.js?v={V}" defer></script>
<script>(function(){{function loadAds(){{if(window.__msdnAdsLoaded)return;window.__msdnAdsLoaded=true;var s=document.createElement('script');s.async=true;s.src='https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2923806961592071';s.crossOrigin='anonymous';document.head.appendChild(s)}}var slot=document.getElementById('publicite');if('IntersectionObserver'in window&&slot){{var io=new IntersectionObserver(function(entries){{if(entries.some(function(e){{return e.isIntersecting}})){{io.disconnect();loadAds()}}}},{{rootMargin:'600px 0px'}});io.observe(slot)}}else{{setTimeout(loadAds,8000)}}}})();</script>
</body></html>
'''
(root / "index.html").write_text(page)

css = r'''/* MS Digital Network — page d'accueil publique. Feuille de style unique (remplace les anciens correctifs). */
:root{--night:#071230;--night2:#0d1d4d;--blue:#155eef;--sky:#4cc2ff;--gold:#ffb703;--ink:#0b1f44;--text:#3d4d68;--bg:#f4f7fd;--card:#fff;--line:#dce6f7;--radius:22px;--display:"Sora","Plus Jakarta Sans",system-ui,sans-serif;--body:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
:root[data-msdn-theme="dark"]{--ink:#f2f6ff;--text:#b9c7e4;--bg:#060d24;--card:#0e1a3e;--line:#1f3167}
:root[data-msdn-theme="light"]{color-scheme:light}
*{box-sizing:border-box}html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}body{margin:0;font:16px/1.65 var(--body);color:var(--text);background:var(--bg);overflow-x:hidden}
img,video{max-width:100%;display:block}a{color:var(--blue)}h1,h2,h3{font-family:var(--display);color:var(--ink);letter-spacing:-.025em;margin:0}p{margin:0}
.skip{position:absolute;left:-999px;top:0;background:#fff;color:#000;padding:10px 14px;z-index:100}.skip:focus{left:8px;top:8px}
.top{position:sticky;top:0;z-index:50;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 18px;background:rgba(7,18,48,.86);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid rgba(255,255,255,.08)}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:#fff}.brand img{width:40px;height:40px;border-radius:12px}.brand b{display:block;font-family:var(--display);font-size:15px;letter-spacing:.06em;line-height:1.1}.brand small{display:block;font-size:10.5px;letter-spacing:.34em;color:#8fb4ff}
.hamb{display:grid;gap:5px;width:44px;height:44px;place-content:center;border-radius:14px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);cursor:pointer}.hamb span{display:block;width:20px;height:2px;border-radius:2px;background:#fff}
#nav{position:absolute;left:10px;right:10px;top:calc(100% + 8px);display:none;flex-direction:column;gap:2px;padding:10px;border-radius:20px;background:#0b1838;border:1px solid rgba(255,255,255,.12);box-shadow:0 30px 60px -20px rgba(0,0,0,.6)}#nav.open{display:flex}
#nav a{padding:12px 14px;border-radius:12px;color:#dbe6ff;text-decoration:none;font-weight:600}#nav a:hover{background:rgba(255,255,255,.08)}#nav .navbtn{margin-top:6px;background:var(--gold);color:#071230;text-align:center;font-weight:800}
@media(min-width:1000px){.hamb{display:none}#nav{position:static;display:flex;flex-direction:row;align-items:center;padding:0;background:none;border:0;box-shadow:none}#nav a{padding:8px 12px;font-size:14.5px}#nav .navbtn{margin:0 0 0 8px;padding:10px 18px;border-radius:999px}}
.hero{position:relative;min-height:min(92svh,820px);display:flex;align-items:flex-end;color:#fff;background:var(--night);overflow:hidden}
.hero-film{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.hero-shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(7,18,48,.55) 0%,rgba(7,18,48,.25) 30%,rgba(7,18,48,.88) 72%,#071230 100%)}
.hero-in{position:relative;width:100%;max-width:1120px;margin:0 auto;padding:120px 20px 44px}
.eyebrow{display:inline-block;font-size:11.5px;font-weight:800;letter-spacing:.22em;color:var(--blue);text-transform:uppercase}.hero .eyebrow{color:var(--gold)}.band-night .eyebrow{color:var(--gold)}
.hero h1{color:#fff;font-size:clamp(38px,10.4vw,78px);line-height:1;margin:14px 0 14px;max-width:900px;text-wrap:balance}.hero h1 em{font-style:normal;background:linear-gradient(90deg,#7cc8ff,#fff 55%,var(--gold));-webkit-background-clip:text;background-clip:text;color:transparent}
.hero-slogan{font-family:var(--display);font-weight:700;font-size:clamp(17px,4.4vw,24px);color:#fff}.hero-text{margin-top:10px;max-width:560px;color:#cfdcf7;font-size:clamp(15px,3.8vw,18px)}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
.primary,.secondary{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:54px;padding:12px 24px;border-radius:999px;font:inherit;font-weight:800;text-decoration:none;cursor:pointer;border:0;transition:transform .2s ease,box-shadow .2s ease}
.primary{background:var(--gold);color:#071230;box-shadow:0 18px 40px -16px rgba(255,183,3,.75)}.primary:hover{transform:translateY(-2px)}
.secondary{background:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.3);backdrop-filter:blur(8px)}
.section .secondary{background:var(--card);color:var(--ink);border:1px solid var(--line)}
@media(max-width:520px){.actions>*{flex:1 1 100%}}
.hero-chips{display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:22px 0 0}.hero-chips li{padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.18);font-size:13px;font-weight:600}
.section{max-width:1120px;margin:0 auto;padding:56px 20px}.section.center{text-align:center}.section h2{font-size:clamp(26px,6.4vw,42px);line-height:1.1;margin:10px 0 12px;text-wrap:balance}.lead{max-width:680px;margin:0 auto;font-size:clamp(15px,3.8vw,18px)}.center .lead{margin-inline:auto}
.fine{font-size:13px;opacity:.82;max-width:720px;margin:16px auto 0}
.tinted{max-width:none;background:linear-gradient(180deg,rgba(21,94,239,.06),rgba(21,94,239,0))}.tinted>*{max-width:1120px;margin-inline:auto}
.apps-band{padding-top:44px}.apps{display:grid;grid-auto-flow:column;grid-auto-columns:78%;gap:14px;overflow-x:auto;scroll-snap-type:x mandatory;padding:16px 2px 12px;margin:0 -20px;padding-inline:20px;scrollbar-width:none}.apps::-webkit-scrollbar{display:none}
@media(min-width:760px){.apps{grid-auto-flow:row;grid-template-columns:repeat(4,minmax(0,1fr));overflow:visible;margin:0;padding-inline:0}}
.app{scroll-snap-align:center;display:flex;flex-direction:column;gap:6px;padding:20px;border-radius:var(--radius);background:var(--card);border:1px solid var(--line);text-decoration:none;color:var(--text);box-shadow:0 20px 40px -30px rgba(11,31,68,.5);transition:transform .25s ease,border-color .25s ease}.app:hover{transform:translateY(-4px);border-color:var(--blue)}
.app-ico{display:grid;place-items:center;width:52px;height:52px;border-radius:16px;background:linear-gradient(135deg,var(--night2),var(--blue));font-size:26px;margin-bottom:6px}.app b{font-family:var(--display);font-size:18px;color:var(--ink)}.app span{font-size:14px}.app em{margin-top:auto;padding-top:10px;font-style:normal;font-weight:800;color:var(--blue);font-size:14px}
.trust{display:grid;gap:12px;list-style:none;padding:0;margin:0}@media(min-width:700px){.trust{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(min-width:1000px){.trust{grid-template-columns:repeat(4,minmax(0,1fr))}}
.section .pay-title{font-size:clamp(18px,4.6vw,24px);margin:26px 0 12px;text-align:center}.paylogos{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;list-style:none;padding:0;margin:0}@media(min-width:800px){.paylogos{grid-template-columns:repeat(8,minmax(0,1fr))}}.paylogos li{display:grid;gap:4px;justify-items:center;padding:8px 6px;border-radius:14px;background:#fff;border:1px solid var(--line);font-size:11px;font-weight:700;color:#0b1f44;text-align:center;line-height:1.2}.paylogos img{width:100%;height:38px;object-fit:contain}
.trust li{display:flex;gap:12px;padding:16px;border-radius:18px;background:var(--card);border:1px solid var(--line)}.trust li>span{font-size:24px;line-height:1.2}.trust b{color:var(--ink);font-size:15px}.trust p{font-size:13.5px;margin-top:2px}
.pillars{display:grid;gap:16px;margin-top:26px;text-align:left}@media(min-width:800px){.pillars{grid-template-columns:repeat(3,minmax(0,1fr))}}
.pillar{position:relative;border-radius:var(--radius);overflow:hidden;min-height:320px;display:flex;align-items:flex-end;background:var(--night)}.pillar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:transform .9s cubic-bezier(.2,.7,.2,1)}.pillar:hover img{transform:scale(1.06)}
.pillar>div{position:relative;width:100%;padding:70px 20px 20px;background:linear-gradient(180deg,transparent,rgba(7,18,48,.92) 55%);color:#d7e3fb}.pillar h3{color:#fff;font-size:21px}.pillar p{font-size:14.5px;margin:6px 0 10px}.pillar a{color:var(--gold);font-weight:800;text-decoration:none}
.tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:26px;text-align:left}@media(min-width:800px){.tools{grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}}
.tools article{padding:16px;border-radius:18px;background:var(--card);border:1px solid var(--line)}.tools .ico{display:grid;place-items:center;width:42px;height:42px;border-radius:13px;background:rgba(21,94,239,.1);font-size:21px;margin-bottom:10px}.tools h3{font-size:15.5px;letter-spacing:-.01em}.tools p{font-size:13.5px;margin-top:4px}
.band-night{max-width:none;background:radial-gradient(700px 300px at 80% 0,#1d4fd955,transparent 60%),linear-gradient(160deg,var(--night),var(--night2));color:#cfdcf7}.band-night>*{max-width:760px;margin-inline:auto}.band-night h2{color:#fff}.band-night .primary{margin-top:22px}
.plans{display:grid;gap:16px;margin:28px auto 0;max-width:820px;text-align:left}@media(min-width:700px){.plans{grid-template-columns:repeat(2,minmax(0,1fr))}}
.plan{display:flex;flex-direction:column;gap:10px;padding:24px;border-radius:var(--radius);background:var(--card);border:1px solid var(--line)}.plan.featured{background:linear-gradient(160deg,var(--night),var(--night2) 60%,var(--blue));border:0;color:#d7e3fb;box-shadow:0 30px 60px -30px rgba(21,94,239,.8)}.plan.featured h3{color:#fff}
.plan-tag{align-self:flex-start;padding:4px 12px;border-radius:999px;background:rgba(21,94,239,.12);color:var(--blue);font-size:11.5px;font-weight:800;letter-spacing:.16em}.featured .plan-tag{background:var(--gold);color:#071230}
.plan h3{font-size:24px}.plan-price{font-family:var(--display);font-weight:800;font-size:22px;color:var(--ink)}.featured .plan-price{color:var(--gold)}.plan-price s{font-size:15px;opacity:.6;margin-right:8px}.plan p{font-size:14.5px}.plan a{margin-top:auto}
.compare{max-width:820px;margin:18px auto 0;text-align:left;border-radius:18px;background:var(--card);border:1px solid var(--line);padding:4px 16px}.compare summary{padding:14px 0;font-weight:800;color:var(--ink);cursor:pointer}.compare-wrap{overflow-x:auto}.compare table{width:100%;min-width:520px;border-collapse:collapse;font-size:14px}.compare caption{position:absolute;left:-9999px}.compare th,.compare td{padding:10px 8px;border-top:1px solid var(--line);text-align:center}.compare th[scope=row],.compare thead th:first-child{text-align:left;font-weight:600;color:var(--ink)}.compare thead th{color:var(--ink);font-size:12.5px;border-top:0}.compare .yes{color:#0a9d5c;font-weight:800}.compare .no{opacity:.4}
.steps{display:grid;gap:12px;list-style:none;padding:0;margin:26px auto 0;text-align:left}@media(min-width:800px){.steps{grid-template-columns:repeat(4,minmax(0,1fr))}}
.steps li{padding:18px;border-radius:18px;background:var(--card);border:1px solid var(--line)}.steps span{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--blue);color:#fff;font-family:var(--display);font-weight:800;margin-bottom:10px}.steps b{color:var(--ink)}.steps p{font-size:14px;margin-top:4px}
.ad-box{width:100%;max-width:970px;margin:0 auto;min-height:100px;overflow:hidden}.adsbygoogle{min-height:280px}#publicite{padding-top:24px;padding-bottom:24px}
.project-grid{display:grid;gap:14px;margin-top:24px;text-align:left}@media(min-width:760px){.project-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
.project-card{display:flex;flex-direction:column;gap:6px;padding:20px;border-radius:18px;background:var(--card);border:1px solid var(--line);overflow:hidden}.project-card img{border-radius:12px;width:100%;height:auto}.project-card .pi{font-size:28px}.project-card h3{font-size:18px}.project-card p{font-size:14px}.project-card a{margin-top:auto;padding-top:8px;font-weight:800;text-decoration:none}
.m27-price{display:inline-block;min-height:1.25em}
.faq{max-width:780px;margin:24px auto 0;text-align:left}.faq details{border-radius:16px;background:var(--card);border:1px solid var(--line);padding:2px 16px;margin-bottom:8px}.faq summary{padding:14px 0;font-weight:700;color:var(--ink);cursor:pointer}.faq p{padding:0 0 16px;font-size:15px}
.cta-final{max-width:none;padding:0 20px 56px}.cta-final>div{max-width:1080px;margin:0 auto;padding:44px 24px;border-radius:28px;text-align:center;color:#d7e3fb;background:radial-gradient(600px 260px at 15% 0,#ffb70333,transparent 60%),linear-gradient(150deg,var(--night),var(--night2) 55%,var(--blue))}.cta-final h2{color:#fff}.cta-final .actions{justify-content:center}.cta-final .fine a{color:#fff}
footer{display:grid;gap:8px;justify-items:center;text-align:center;padding:34px 20px 44px;background:var(--night);color:#9fb1d8;font-size:14px}footer b{font-family:var(--display);color:#fff;letter-spacing:.08em}footer nav{display:flex;flex-wrap:wrap;justify-content:center;gap:6px 16px;margin:8px 0}footer a{color:#dbe6ff;text-decoration:none}footer small{font-size:12.5px}
.reveal{opacity:0;transform:translateY(18px);transition:opacity .6s ease,transform .6s cubic-bezier(.2,.7,.2,1)}.reveal.in,.no-js .reveal{opacity:1;transform:none}
@media(prefers-reduced-motion:reduce){.reveal{opacity:1;transform:none;transition:none}html{scroll-behavior:auto}.pillar img,.primary,.app{transition:none}}
:focus-visible{outline:3px solid var(--sky);outline-offset:3px}
'''
(root / "home-optimized.css").write_text(css)
print("ok", len(page), len(css))
