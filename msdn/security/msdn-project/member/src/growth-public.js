const CANONICAL_ORIGIN = 'https://msdigitalnetwork.site';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[char]));

const renderInline = (value) => esc(value)
  .replace(/\*\*([^*\r\n]+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\*\*/g, '')
  .replace(/\n/g, '<br>');

function renderArticleBody(value) {
  const blocks = String(value ?? '').replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n+/).filter(Boolean);
  const rendered = [];
  let index = 0;

  while (index < blocks.length) {
    const step = /^\s*(\d+)\.\s+\*\*(.+?)\*\*\s*([\s\S]*)$/.exec(blocks[index]);
    if (step) {
      const items = [];
      while (index < blocks.length) {
        const item = /^\s*(\d+)\.\s+\*\*(.+?)\*\*\s*([\s\S]*)$/.exec(blocks[index]);
        if (!item) break;
        const [, number, title, description] = item;
        items.push(`<li class="article-step"><span class="article-step-number" aria-hidden="true">${esc(number)}</span><div><h2>${renderInline(title)}</h2>${description.trim() ? `<p>${renderInline(description.trim())}</p>` : ''}</div></li>`);
        index += 1;
      }
      rendered.push(`<ol class="article-steps">${items.join('')}</ol>`);
      continue;
    }

    const heading = /^#{1,3}\s+(.+)$/.exec(blocks[index]);
    if (heading) rendered.push(`<h2 class="article-section-title">${renderInline(heading[1])}</h2>`);
    else rendered.push(`<p>${renderInline(blocks[index])}</p>`);
    index += 1;
  }

  return rendered.join('');
}

const shell = (title, desc, url, body) => `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="robots" content="index,follow">
  <link rel="canonical" href="${esc(url)}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="MS DIGITAL NETWORK">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:image" content="https://msdigitalnetwork.site/og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(desc)}">
  <meta name="twitter:image" content="https://msdigitalnetwork.site/og-image.png">
  <meta name="theme-color" content="#0B1F44">
  <style>
    :root{color-scheme:light;--msdn-navy:#0B1F44;--msdn-blue:#155EEF;--msdn-blue-deep:#0F4FD1;--msdn-cyan:#27C5D9;--ink:#172B4D;--muted:#64748B;--line:#DCE7F6;--paper:#fff;--wash:#F3F7FF;--shadow:0 22px 65px rgba(11,31,68,.11);}
    *{box-sizing:border-box}
    html{scroll-behavior:smooth}
    body{margin:0;background:radial-gradient(ellipse at 12% 0%,rgba(39,197,217,.12),transparent 34rem),linear-gradient(180deg,#F4F8FF 0%,#EEF4FF 100%);color:var(--ink);font:16px/1.75 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Arial,sans-serif;-webkit-font-smoothing:antialiased}
    a{color:var(--msdn-blue);text-decoration:none}
    a:hover{color:var(--msdn-blue-deep)}
    a:focus-visible,button:focus-visible{outline:3px solid rgba(39,197,217,.7);outline-offset:3px}
    .wrap{width:min(100% - 32px,1000px);margin:0 auto;padding:clamp(18px,4vw,38px) 0 48px}
    .site-header{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:26px;padding:13px 16px;border:1px solid rgba(21,94,239,.12);border-radius:18px;background:rgba(255,255,255,.86);box-shadow:0 8px 28px rgba(11,31,68,.06);backdrop-filter:blur(12px)}
    .brand{display:inline-flex;align-items:center;gap:11px;color:var(--msdn-navy);font-weight:850;letter-spacing:.055em;font-size:13px}
    .brand-logo{display:block;width:44px;height:44px;flex:0 0 44px;border:2px solid #8BEAFF;border-radius:50%;background:#0B1F44;object-fit:cover;object-position:center;box-shadow:0 0 0 4px rgba(39,197,217,.12),0 7px 18px rgba(11,31,68,.2)}
    .site-links{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;font-weight:700}
    .site-links a{padding:7px 10px;border-radius:10px;color:#155EEF}
    .site-links a:hover{background:#EDF4FF;color:var(--msdn-blue)}
    .site-links .shop-link{background:var(--msdn-navy);color:#fff}
    .site-links .shop-link:hover{background:var(--msdn-blue);color:#fff}
    .card{padding:clamp(20px,4vw,34px);border:1px solid rgba(21,94,239,.12);border-radius:24px;background:var(--paper);box-shadow:var(--shadow);margin:14px 0}
    .card h2{margin:0 0 8px;color:var(--msdn-navy);font-size:clamp(20px,3.5vw,27px);line-height:1.25}
    .card p{margin:0 0 12px;color:#526681}
    .card p:last-child{margin-bottom:0}
    .muted{color:var(--muted)}
    .page-heading{margin:12px 0 8px;color:var(--msdn-navy);font-size:clamp(32px,6vw,52px);line-height:1.08;letter-spacing:-.045em}
    .page-intro{max-width:720px;margin:0 0 26px;color:#526681;font-size:clamp(16px,2.2vw,19px)}
    .article-page{overflow:hidden;border:1px solid rgba(21,94,239,.14);border-radius:28px;background:var(--paper);box-shadow:var(--shadow)}
    .article-top{position:relative;padding:clamp(25px,6vw,58px);overflow:hidden;background:linear-gradient(135deg,#0B1F44 0%,#113E85 58%,#155EEF 100%);color:#fff}
    .article-top:after{position:absolute;content:"";width:310px;height:310px;right:-105px;top:-155px;border:1px solid rgba(255,255,255,.16);border-radius:50%;box-shadow:0 0 0 34px rgba(255,255,255,.045),0 0 0 70px rgba(255,255,255,.035)}
    .breadcrumbs{position:relative;z-index:1;display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 24px;color:#D7E6FF;font-size:13px;font-weight:650}
    .breadcrumbs a{color:#fff;text-decoration:underline;text-decoration-color:rgba(255,255,255,.45);text-underline-offset:3px}
    .category-pill{position:relative;z-index:1;display:inline-flex;align-items:center;gap:8px;margin:0 0 15px;padding:6px 11px;border:1px solid rgba(255,255,255,.25);border-radius:999px;background:rgba(255,255,255,.1);color:#EAF3FF;font-size:11px;font-weight:800;letter-spacing:.09em;text-transform:uppercase}
    .category-pill:before{content:"";width:7px;height:7px;border-radius:50%;background:var(--msdn-cyan);box-shadow:0 0 0 4px rgba(39,197,217,.15)}
    .article-title{position:relative;z-index:1;max-width:820px;margin:0;color:#fff;font-size:clamp(34px,6.8vw,62px);line-height:1.04;letter-spacing:-.05em;text-wrap:balance}
    .article-excerpt{position:relative;z-index:1;max-width:760px;margin:19px 0 0;color:#DFEAFF;font-size:clamp(16px,2.4vw,20px);line-height:1.6}
    .article-body{padding:clamp(22px,5vw,48px)}
    .share-bar{display:flex;flex-wrap:wrap;gap:9px;margin:0 0 30px;padding:0 0 24px;border-bottom:1px solid var(--line)}
    .share-bar a,.share-bar button{display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:9px 14px;border:1px solid #D6E4FA;border-radius:12px;background:#F5F8FF;color:#24466F;font:inherit;font-size:13px;font-weight:700;line-height:1.2;cursor:pointer;transition:transform .18s ease,background .18s ease,border-color .18s ease}
    .share-bar a:hover,.share-bar button:hover{transform:translateY(-2px);border-color:#9CBDF6;background:#EAF2FF;color:var(--msdn-blue)}
    .share-bar .share-primary{border-color:var(--msdn-blue);background:var(--msdn-blue);color:#fff}
    .share-bar .share-primary:hover{background:var(--msdn-blue-deep);color:#fff}
    .article-content{max-width:790px;margin:0 auto;color:#344967;font-size:clamp(16px,2vw,18px);line-height:1.85}
    .article-content>p{margin:0 0 22px}
    .article-content strong{color:var(--msdn-navy);font-weight:800}
    .article-steps{display:grid;gap:14px;margin:8px 0 26px;padding:0;list-style:none;counter-reset:article-step}
    .article-step{display:grid;grid-template-columns:42px minmax(0,1fr);gap:15px;align-items:start;padding:20px;border:1px solid #DCE8FA;border-radius:18px;background:linear-gradient(135deg,#fff 0%,#F6F9FF 100%);box-shadow:0 7px 20px rgba(11,31,68,.045)}
    .article-step-number{display:grid;place-items:center;width:40px;height:40px;border-radius:13px;background:linear-gradient(145deg,var(--msdn-blue),var(--msdn-cyan));color:#fff;font-size:16px;font-weight:850;line-height:1;box-shadow:0 7px 14px rgba(21,94,239,.18)}
    .article-step h2,.article-section-title{margin:2px 0 6px;color:var(--msdn-navy);font-size:clamp(18px,2.6vw,22px);line-height:1.3;letter-spacing:-.02em}
    .article-step p{margin:0;color:#536780;font-size:15.5px;line-height:1.75}
    .article-section-title{margin:30px 0 12px;padding-bottom:10px;border-bottom:1px solid var(--line)}
    .article-footer{margin-top:30px;padding:18px 20px;border:1px solid #D8E7FF;border-radius:16px;background:linear-gradient(135deg,#F2F7FF,#EAF7FF);color:#355477;font-size:14px}
    .site-footer{margin-top:30px;padding:20px 6px 0;border-top:1px solid #DCE7F6;color:#657792;font-size:13px}
    .site-footer a{font-weight:700}
    @media(max-width:640px){.wrap{width:min(100% - 20px,1000px);padding-top:10px}.site-header{align-items:flex-start;flex-direction:column;padding:12px}.brand-logo{width:42px;height:42px;flex-basis:42px}.site-links{width:100%;gap:3px}.site-links a{padding:7px 8px}.article-page{border-radius:21px}.article-top{padding:24px 21px 29px}.breadcrumbs{margin-bottom:19px}.article-title{font-size:clamp(32px,9vw,42px);line-height:1.08;overflow-wrap:anywhere}.article-excerpt{font-size:16px}.article-body{padding:21px 17px}.share-bar{gap:7px}.share-bar a,.share-bar button{flex:1 1 auto;min-height:40px;padding:8px 10px;font-size:12px}.article-step{grid-template-columns:34px minmax(0,1fr);gap:11px;padding:15px}.article-step-number{width:34px;height:34px;border-radius:11px;font-size:14px}}
    @media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}.share-bar a,.share-bar button{transition:none}.share-bar a:hover,.share-bar button:hover{transform:none}}
  </style>
</head>
<body>
  <main class="wrap">
    <header class="site-header">
      <a class="brand" href="/" aria-label="MS Digital Network - accueil"><img class="brand-logo" src="/logo-msdn.png?v=20261211-article-blue" alt="" width="44" height="44" decoding="async"><span>MS DIGITAL NETWORK</span></a>
      <nav class="site-links" aria-label="Navigation principale"><a href="/actualites">Actualités</a><a class="shop-link" href="https://msdigitalnetwork.site/shop/">Boutique</a><a href="/conseils/">Conseils</a></nav>
    </header>
    ${body}
    <footer class="site-footer"><a href="/">MS DIGITAL NETWORK</a> · Apprendre · Entreprendre · Collaborer</footer>
  </main>
</body>
</html>`;

export async function growthPublic(request, env) {
  const url = new URL(request.url);
  if (!['/actualites', '/actualites/'].includes(url.pathname) && !url.pathname.startsWith('/actualites/')) return null;
  if (!env.GROWTH_DB) return new Response('Base de contenus non configurée.', { status: 503 });

  if (url.pathname === '/actualites' || url.pathname === '/actualites/') {
    const { results = [] } = await env.GROWTH_DB.prepare("SELECT title,slug,category,excerpt,published_at FROM growth_articles WHERE status='published' ORDER BY published_at DESC LIMIT 60").all();
    const cards = results.map((article) => `<article class="card"><p class="muted">${esc(article.category)}</p><h2><a href="/actualites/${encodeURIComponent(article.slug)}">${esc(article.title)}</a></h2><p>${esc(article.excerpt)}</p></article>`).join('');
    const body = `<section aria-labelledby="news-title"><h1 class="page-heading" id="news-title">Actualités &amp; idées pour entreprendre</h1><p class="page-intro">Des ressources utiles pour apprendre, entreprendre et collaborer au Niger, en Afrique et au-delà.</p>${cards || '<article class="card"><p class="muted">Les premiers articles validés seront bientôt publiés.</p></article>'}</section>`;
    return new Response(shell('Conseils et actualités | MS DIGITAL NETWORK', 'Conseils pratiques sur les compétences numériques, l’entrepreneuriat et la collaboration.', `${CANONICAL_ORIGIN}/actualites`, body), { headers: { 'content-type': 'text/html;charset=utf-8', 'cache-control': 'public,max-age=300' } });
  }

  const slug = decodeURIComponent(url.pathname.slice('/actualites/'.length));
  const article = await env.GROWTH_DB.prepare("SELECT * FROM growth_articles WHERE slug=? AND status='published'").bind(slug).first();
  if (!article) return new Response('Article introuvable', { status: 404 });

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.excerpt,
    datePublished: new Date(article.published_at).toISOString(),
    author: { '@type': 'Organization', name: 'MS DIGITAL NETWORK' },
    publisher: { '@type': 'Organization', name: 'MS DIGITAL NETWORK' },
  }).replace(/</g, '\\u003c');
  const canonical = `${CANONICAL_ORIGIN}${url.pathname}`;
  const shareText = encodeURIComponent(`${article.title} — MS DIGITAL NETWORK`);
  const shareUrl = encodeURIComponent(canonical);
  const share = `<nav class="share-bar" aria-label="Partager cet article"><a class="share-primary" target="_blank" rel="noopener" href="https://wa.me/?text=${shareText}%20${shareUrl}">WhatsApp</a><a target="_blank" rel="noopener" href="https://t.me/share/url?url=${shareUrl}&amp;text=${shareText}">Telegram</a><a target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${shareUrl}">Facebook</a><a target="_blank" rel="noopener" href="https://www.linkedin.com/sharing/share-offsite/?url=${shareUrl}">LinkedIn</a><button type="button" onclick="navigator.clipboard.writeText(location.href).then(()=>this.textContent='Lien copié').catch(()=>this.textContent='Copie indisponible')">Copier le lien</button></nav>`;
  const body = `<article class="article-page"><header class="article-top"><p class="breadcrumbs"><a href="/">Accueil</a><span aria-hidden="true">›</span><a href="/actualites">Actualités</a><span aria-hidden="true">›</span><a href="https://msdigitalnetwork.site/shop/">Boutique</a></p><p class="category-pill">${esc(article.category)}</p><h1 class="article-title">${esc(article.title)}</h1><p class="article-excerpt">${esc(article.excerpt)}</p></header><div class="article-body">${share}<div class="article-content">${renderArticleBody(article.body)}</div><div class="article-footer">MS DIGITAL NETWORK · Apprendre · Entreprendre · Collaborer</div></div></article><script type="application/ld+json">${jsonLd}</script>`;
  return new Response(shell(`${article.title} | MS DIGITAL NETWORK`, article.excerpt, canonical, body), { headers: { 'content-type': 'text/html;charset=utf-8', 'cache-control': 'public,max-age=300' } });
}

export async function growthSitemap(_origin, env, baseXml) {
  let paths = [];
  if (env.GROWTH_DB) {
    try {
      const { results = [] } = await env.GROWTH_DB.prepare("SELECT slug,published_at FROM growth_articles WHERE status='published'").all();
      paths = results.map((article) => `<url><loc>${CANONICAL_ORIGIN}/actualites/${encodeURIComponent(article.slug)}</loc><lastmod>${new Date(article.published_at || Date.now()).toISOString().slice(0, 10)}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>`);
    } catch {
      // Sitemap must remain available if the content database is temporarily unavailable.
    }
  }
  return baseXml.replace('</urlset>', `${paths.join('')}</urlset>`);
}
