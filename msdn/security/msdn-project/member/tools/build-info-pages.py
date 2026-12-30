#!/usr/bin/env python3
# Génère les pages publiques d'information ajoutées le 27-12-2026 (Contact, Tarifs, Remboursement, 404, version anglaise)
# avec la même enveloppe que help.html. Relancer après modification : python3 tools/build-info-pages.py
# Règle : aucune information inventée. Ce qui n'est pas confirmé par l'exploitant est marqué [À COMPLÉTER].
import json, os, re
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')
O = 'https://msdigitalnetwork.site'
NAV_FR = [('/', 'Accueil'), ('/about.html', 'À propos'), ('/tarifs.html', 'Tarifs'), ('/help.html', 'Aide'), ('/contact.html', 'Contact'), ('/terms.html', 'CGU'), ('/privacy.html', 'Confidentialité'), ('/legal.html', 'Mentions légales'), ('/remboursement.html', 'Remboursement')]
NAV_EN = [('/en/', 'Home'), ('/shop/', 'Shop'), ('/builder/', 'Web Builder'), ('/tarifs.html', 'Pricing (FR)'), ('/help.html', 'Help (FR)'), ('/contact.html', 'Contact (FR)'), ('/', 'Français')]
def nav(items, label): return '<nav class="public-info-nav" aria-label="%s">%s</nav>' % (label, ''.join('<a href="%s">%s</a>' % i for i in items))
EXTRA_CSS = '<style>.info-table{width:100%;border-collapse:collapse;margin:8px 0 14px;font-size:15px}.info-table th,.info-table td{padding:10px 8px;border-bottom:1px solid rgba(21,94,239,.18);text-align:left;vertical-align:top}.info-table th{font-weight:700}.info-scroll{overflow-x:auto}.info-price{font-size:clamp(24px,6vw,32px);font-weight:800;line-height:1.1;margin:4px 0 8px}.info-note{font-size:14px;opacity:.85}.info-todo{background:#fff6d6;color:#5b4200;border-radius:6px;padding:1px 6px;font-weight:700}.info-warn{border-left:4px solid #d9a93f;padding:10px 14px;background:rgba(217,169,63,.12);border-radius:10px;margin:14px 0}.info-cta{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0}.info-cta a{display:inline-flex;align-items:center;min-height:48px}</style>'
def page(path, lang, title, desc, h1, body, ld_type='WebPage', robots='index,follow,max-image-preview:large,max-snippet:-1', alternates=None, updated='27 décembre 2026', navitems=None, navlabel='Informations MSDN'):
    url = O + path
    ld = {"@context": "https://schema.org", "@type": ld_type, "name": title, "url": url, "inLanguage": lang, "description": desc,
          "isPartOf": {"@type": "WebSite", "name": "MS Digital Network", "url": O + "/"},
          "publisher": {"@type": "Organization", "name": "MS Digital Network", "url": O + "/", "email": "support@msdigitalnetwork.site"}}
    alt = ''.join('<link rel="alternate" hreflang="%s" href="%s">' % (l, O + p) for l, p in (alternates or []))
    n = nav(navitems or NAV_FR, navlabel)
    canon = '' if path == '/404.html' else '<link rel="canonical" href="%s">' % url
    date = '<p class="info-date">%s</p>' % (('Dernière mise à jour : ' if lang == 'fr' else 'Last updated: ') + updated) if updated else ''
    html = ('<!doctype html>\n<html lang="%s"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>%s</title><meta name="description" content="%s"><meta name="robots" content="%s">%s%s'
            '<meta property="og:type" content="website"><meta property="og:locale" content="%s"><meta property="og:title" content="%s"><meta property="og:description" content="%s"><meta property="og:url" content="%s"><meta property="og:site_name" content="MS Digital Network"><meta property="og:image" content="%s/og-image.png">'
            '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="%s"><meta name="twitter:description" content="%s"><meta name="twitter:image" content="%s/og-image.png">\n'
            '<link rel="icon" type="image/png" href="/favicon-64.png?v=20261209-opt2" sizes="64x64"><meta name="theme-color" content="#155eef">\n'
            '<link rel="stylesheet" href="/msdn-blue-v60.css?v=20261209"><link rel="stylesheet" href="/site-wide-quality-v76.css?v=20261209"><link rel="stylesheet" href="/public-info-v148.css?v=20261129-148"><link rel="stylesheet" href="/msdn-modern-2027.css?v=20261209d"><link rel="stylesheet" href="/msdn-refonte-2027b.css?v=20261206"><link rel="stylesheet" href="/msdn-v2-system.css?v=20261209d"><link rel="stylesheet" href="/msdn-ui-final-20261222.css?v=20261222-final"><link rel="stylesheet" href="/msdn-finalisation-20261222.css?v=1">%s\n'
            '<script type="application/ld+json">%s</script>\n</head>\n'
            '<body class="info-page"><header class="info-header"><a class="info-brand" href="%s"><img src="/logo-transparent-144.webp?v=20261209-opt3" alt="Logo MS Digital Network" decoding="async" width="44" height="44"><span>MS DIGITAL NETWORK</span></a>%s</header>'
            '<main class="info-main"><h1>%s</h1>%s%s</main>'
            '<footer class="info-footer">%s<p>© 2026 MS Digital Network · <a href="mailto:support@msdigitalnetwork.site">%s</a></p></footer></body></html>\n') % (
        lang, title, desc, robots, canon, alt, 'fr_FR' if lang == 'fr' else 'en_US', title, desc, url, O, title, desc, O, EXTRA_CSS,
        json.dumps(ld, ensure_ascii=False), '/' if lang == 'fr' else '/en/', n, h1, date, body, n, 'Contacter le support' if lang == 'fr' else 'Contact support')
    f = os.path.join(ROOT, path.lstrip('/') + ('index.html' if path.endswith('/') else ''))
    os.makedirs(os.path.dirname(f), exist_ok=True); open(f, 'w', encoding='utf-8').write(html); print('écrit', os.path.relpath(f, ROOT))
TODO = lambda t: '<span class="info-todo">[À COMPLÉTER : %s]</span>' % t
MAIL = '<a href="mailto:support@msdigitalnetwork.site">support@msdigitalnetwork.site</a>'

# ---------------------------------------------------------------- Contact
page('/contact.html', 'fr', 'Contact MS Digital Network : e-mail et support', 'Contactez MS Digital Network : e-mail du support, rubrique Support de l’espace membre et informations à fournir pour une réponse utile.', 'Contact', '''
<section><h2>Écrire au support</h2><p>E-mail officiel : %s</p><p>Depuis votre compte : menu → <b>Support</b>. Les réponses restent consultables dans votre espace.</p><div class="info-cta"><a class="info-action" href="mailto:support@msdigitalnetwork.site">Envoyer un e-mail</a><a class="info-action" href="/utilisateur/">Ouvrir mon espace →</a></div></section>
<section><h2>Pour une réponse rapide, indiquez</h2><ul><li>l’adresse e-mail de votre compte ;</li><li>la référence MSDN de la commande ou du paiement ;</li><li>la date, le montant et le moyen de paiement utilisé ;</li><li>le message affiché à l’écran (une capture sans donnée sensible aide).</li></ul><p class="info-warn">MSDN ne demande jamais votre mot de passe, votre code PIN Mobile Money ni un code de vérification. Ne les envoyez à personne.</p></section>
<section><h2>Qui exploite le service</h2><p>MS Digital Network (MSDN) est exploité par Abou Sofiane Mahamane Sani Sady, à Zinder, au Niger. Statut déclaré : activité numérique indépendante en cours de formalisation (voir <a href="/legal.html">Mentions légales</a> et <a href="/about.html">À propos</a>).</p><p>Unique domaine officiel : msdigitalnetwork.site.</p></section>
<section><h2>Autres demandes</h2><p>Aide sur un paiement, une commande ou un retrait : <a href="/help.html">Aide et FAQ</a>. Annulation ou remboursement : <a href="/remboursement.html">Politique de remboursement</a>. Données personnelles : <a href="/privacy.html">Confidentialité</a>.</p></section>''' % MAIL, ld_type='ContactPage')

# ---------------------------------------------------------------- Tarifs
page('/tarifs.html', 'fr', 'Tarifs MS Digital Network : compte gratuit, Pass Starter et VIP', 'Tous les prix de MS Digital Network en FCFA, visibles sans inscription : compte gratuit, Pass Starter, Pass VIP, Espace Partenaire, Web Builder et frais de retrait.', 'Tarifs', '''
<p>Prix en francs CFA (FCFA / XOF), visibles sans inscription. Le montant exact, promotion comprise, est toujours affiché avant le paiement. Aucun frais caché : les seuls frais de la plateforme sont listés sur cette page.</p>
<section><h2>Compte gratuit</h2><p class="info-price">0 FCFA</p><ul><li>Créer son compte et découvrir la plateforme</li><li>Acheter sur la Marketplace et MS CHOP</li><li>Parrainer avec son code ou son lien</li></ul></section>
<section><h2>Pass Starter</h2><p class="info-price"><span data-pass-price="starter">2 300 FCFA</span></p><ul><li>Tout le compte gratuit</li><li>Avantages Starter du catalogue</li><li>Web Builder : 3 projets, 50 Mo par application, 5 000 visites par mois</li></ul></section>
<section><h2>Pass VIP</h2><p class="info-price"><span data-pass-price="vip">5 750 FCFA</span></p><ul><li>Tout le Pass Starter</li><li>Espace VIP et publication de produits</li><li>Possibilité de candidater à l’Espace Partenaire</li><li>Web Builder : 10 projets, 70 Mo par application, 20 000 visites par mois</li></ul></section>
<section><h2>Espace Partenaire</h2><p class="info-price">4 000 FCFA / 30 jours</p><p>Nécessite un Pass VIP actif. Les 30 premiers jours sont offerts après une activation éligible ; le renouvellement est ensuite proposé dans l’application.</p><ul><li>Tâches Partenaire et Studio IA</li><li>Badge vérifié pendant la période active</li></ul></section>
<section><h2>Comparatif</h2><div class="info-scroll"><table class="info-table"><thead><tr><th>Ce que vous pouvez faire</th><th>Gratuit</th><th>Starter</th><th>VIP</th><th>Partenaire</th></tr></thead><tbody>
<tr><td>Créer son compte et découvrir la plateforme</td><td>✓</td><td>✓</td><td>✓</td><td>✓</td></tr>
<tr><td>Acheter sur la Marketplace et MS CHOP</td><td>✓</td><td>✓</td><td>✓</td><td>✓</td></tr>
<tr><td>Parrainer avec son code ou son lien</td><td>✓</td><td>✓</td><td>✓</td><td>✓</td></tr>
<tr><td>Avantages Starter du catalogue</td><td>—</td><td>✓</td><td>✓</td><td>✓</td></tr>
<tr><td>Espace VIP et publication de produits</td><td>—</td><td>—</td><td>✓</td><td>✓</td></tr>
<tr><td>Tâches Partenaire et Studio IA</td><td>—</td><td>—</td><td>—</td><td>✓</td></tr>
<tr><td>Badge vérifié pendant la période active</td><td>—</td><td>—</td><td>—</td><td>✓</td></tr></tbody></table></div></section>
<section><h2>Boutique MS CHOP</h2><p>Les prix des produits sont fixés par chaque vendeur et affichés en FCFA sur chaque fiche, sans inscription. L’inscription et la première boutique sont gratuites.</p><p>Retraits vendeurs : minimum 1 000 FCFA, frais de 10 %% sur les fonds libérés par le séquestre.</p><div class="info-cta"><a class="info-action" href="/shop/">Voir la boutique →</a></div></section>
<section><h2>Retraits des membres</h2><p>Minimum 2 000 FCFA au Niger et dans l’UEMOA, 3 000 FCFA dans les autres pays africains. Frais de 10 %%. Chaque demande est contrôlée avant paiement.</p></section>
<section><h2>Moyens de paiement</h2><p>Mobile Money, selon les moyens activés dans votre pays : MTN MoMo, Moov Money, Airtel Money, Orange Money, Wave, Mixx by Yas ; MyNITA et AmanaTa pour les numéros du Niger (+227).</p></section>
<section><h2>Annulation et remboursement</h2><p>Voir la <a href="/remboursement.html">politique de remboursement</a>. Aucun gain n’est garanti : les revenus éventuels dépendent de ventes confirmées et de missions validées.</p></section>
<a class="info-action" href="/utilisateur/">Créer mon compte gratuit →</a>
<script>fetch("/fn/public-pass-plans").then(function(r){return r.ok?r.json():{plans:[]}}).then(function(d){(d.plans||[]).forEach(function(p){if(!p||!p.id||!(p.price>0))return;document.querySelectorAll('[data-pass-price="'+p.id+'"]').forEach(function(el){el.textContent=Number(p.price).toLocaleString("fr-FR").replace(/\\u202f|\\u00a0/g," ")+" FCFA"})})}).catch(function(){});</script>''' % ())

# ---------------------------------------------------------------- Remboursement
page('/remboursement.html', 'fr', 'Remboursement et annulation — MS Digital Network', 'Politique de remboursement et d’annulation de MS Digital Network : achats MS CHOP sous séquestre, réclamation sous 14 jours, Pass et erreurs de paiement.', 'Remboursement et annulation', '''
<p class="info-warn"><b>À faire valider.</b> Ce texte résume les règles déjà publiées sur le site. Il doit être relu et validé par un professionnel du droit avant d’être considéré comme définitif.</p>
<section><h2>Achats sur MS CHOP (séquestre)</h2><p>L’argent de l’acheteur est gardé par la plateforme jusqu’à la confirmation de réception. Les fonds sont libérés au vendeur après 3 jours pour un produit numérique et 7 jours après l’expédition pour un produit physique, sauf confirmation de réception plus tôt.</p><p>Une réclamation est possible sous 14 jours. Une réclamation ouverte suspend la libération des fonds le temps de l’examen.</p></section>
<section><h2>Pass et contenus numériques</h2><p>Les prix et les droits d’un Pass sont affichés avant l’achat. Aucun remboursement automatique n’est promis : chaque demande est examinée par l’équipe à partir de la référence MSDN.</p></section>
<section><h2>Erreur ou double paiement</h2><p>Si un paiement reste « en attente », ne payez pas une seconde fois. Gardez la référence MSDN et contactez le support. Un achat n’est confirmé que lorsque MSDN reçoit une confirmation vérifiable du prestataire de paiement.</p></section>
<section><h2>Comment faire une demande</h2><ol><li>Écrivez à %s ou utilisez la rubrique Support de votre espace.</li><li>Indiquez la référence MSDN, la date, le montant et le moyen de paiement.</li><li>Expliquez le problème ; ajoutez une capture sans donnée sensible si possible.</li></ol><p>Aucun délai ni mode de remboursement n’est promis à l’avance : la réponse du support précise la suite donnée à votre demande.</p></section>
<section><h2>Voir aussi</h2><p><a href="/terms.html">Conditions générales d’utilisation</a> · <a href="/tarifs.html">Tarifs</a> · <a href="/contact.html">Contact</a></p></section>''' % MAIL)

# ---------------------------------------------------------------- 404
page('/404.html', 'fr', 'Page introuvable — MS Digital Network', 'Cette page n’existe pas ou a été déplacée.', 'Page introuvable', '''
<p>Cette adresse n’existe pas ou a été déplacée. Rien n’est cassé de votre côté.</p>
<div class="info-cta"><a class="info-action" href="/">Retour à l’accueil</a><a class="info-action" href="/shop/">Boutique MS CHOP</a><a class="info-action" href="/builder/">Web Builder</a><a class="info-action" href="/help.html">Aide</a></div>
<p class="info-note">Besoin d’aide ? %s</p>''' % MAIL, robots='noindex,follow', updated='')

# ---------------------------------------------------------------- English
page('/en/', 'en', 'MS Digital Network: a digital ecosystem from Niger for Africa', 'Learn, sell on MS CHOP and build your website with MSDN Web Builder. A mobile-first digital ecosystem created in Niger for French-speaking Africa.', 'A digital ecosystem from Niger, for Africa.', '''
<p><b>Your skills. Your projects. Your network.</b> MS Digital Network (MSDN) is a mobile-first platform created in Niger. The apps are in French; this page summarises them in English.</p>
<section><h2>Learn</h2><p>Courses, e-books and practical guides about digital skills, online business and entrepreneurship.</p><div class="info-cta"><a class="info-action" href="/utilisateur/">Open the member area →</a></div></section>
<section><h2>Sell and buy on MS CHOP</h2><p>An online marketplace for digital and physical products and services. Prices are shown in CFA francs (FCFA) without signing up. The buyer’s money is held until delivery is confirmed, and a claim can be opened within 14 days.</p><div class="info-cta"><a class="info-action" href="/shop/">Visit the shop →</a></div></section>
<section><h2>Build your website with MSDN Web Builder</h2><p>Create, host and update websites and web apps from your MSDN account: built-in editor, ZIP and GitHub import, HTTPS, and an MCP connector for AI agents such as Claude. Starter: 50 MB per app. VIP: 70 MB per app. Monthly visit limits apply.</p><div class="info-cta"><a class="info-action" href="/builder/">Open Web Builder →</a></div></section>
<section><h2>Pricing</h2><p>The account is free. Paid passes: <b><span data-pass-price="starter">2,300 FCFA</span></b> (Pass Starter) and <b><span data-pass-price="vip">5,750 FCFA</span></b> (Pass VIP). The exact amount is always shown before payment. Payments use Mobile Money. See the full <a href="/tarifs.html">pricing page (French)</a>.</p></section>
<section><h2>Honest limits</h2><p>MSDN is not an investment scheme. No earnings are guaranteed: any income comes from confirmed sales, affiliate commissions on real sales and validated tasks.</p></section>
<section><h2>Who runs it</h2><p>MS Digital Network is operated by Abou Sofiane Mahamane Sani Sady, Zinder, Niger, as an independent digital activity currently being formalised. The only official domain is msdigitalnetwork.site. Contact: %s</p></section>
<script>fetch("/fn/public-pass-plans").then(function(r){return r.ok?r.json():{plans:[]}}).then(function(d){(d.plans||[]).forEach(function(p){if(!p||!p.id||!(p.price>0))return;document.querySelectorAll('[data-pass-price="'+p.id+'"]').forEach(function(el){el.textContent=Number(p.price).toLocaleString("en-US")+" FCFA"})})}).catch(function(){});</script>''' % MAIL,
     alternates=[('fr', '/'), ('en', '/en/'), ('x-default', '/')], updated='27 December 2026', navitems=NAV_EN, navlabel='MSDN pages')

# ---------------------------------------------------------------- Navigation commune des pages existantes
OLD = '<nav class="public-info-nav" aria-label="Informations MSDN"><a href="/">Accueil</a><a href="/about.html">À propos</a><a href="/terms.html">CGU</a><a href="/privacy.html">Confidentialité</a><a href="/legal.html">Mentions légales</a><a href="/help.html">Aide</a></nav>'
for f in ['about.html', 'help.html', 'terms.html', 'privacy.html', 'legal.html']:
    p = os.path.join(ROOT, f); s = open(p, encoding='utf-8').read(); n = s.count(OLD)
    if n: open(p, 'w', encoding='utf-8').write(s.replace(OLD, nav(NAV_FR, 'Informations MSDN'))); print('navigation mise à jour', f, n)
