// SEO, domaine officiel, confiance et tarifs publics (mise à jour du 5 décembre 2026).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { sitemapXml, robotsTxt, canonicalRedirect, legacyPathRedirect, PUBLIC_PAGES, CANONICAL_ORIGIN } from '../src/seo.js';
import { publicPlans } from '../server/public-pass-plans.js';

const go = (u, method = 'GET', env = {}) => { const r = canonicalRedirect({ method }, new URL(u), env); return r ? `${r.status} ${r.headers.get('location')}` : null; };
// Domaine canonique : www et HTTP → 301 ; workers.dev/netlify.app restent disponibles en secours.
assert.equal(go('https://www.msdigitalnetwork.site/about.html?a=1'), '301 https://msdigitalnetwork.site/about.html?a=1');
assert.equal(go('http://msdigitalnetwork.site/'), '301 https://msdigitalnetwork.site/');
assert.equal(go('https://msdn-membres.msdigitalnetwork.workers.dev/'), null, 'workers.dev doit rester accessible comme secours réseau');
assert.equal(go('https://msdn.netlify.app/conseils/'), null, 'netlify.app doit rester accessible comme secours réseau');
assert.equal(go('https://msdigitalnetwork.site/'), null);
// Jamais de redirection pour l'espace membre, les API, les webhooks, les fichiers ni les envois de formulaires.
for (const path of ['/utilisateur/', '/utilisateur/paiement.html', '/fn/moneyfusion-webhook', '/api/v1/x', '/logo-transparent.png', '/utilisateur/app.js', '/sw.js', '/manifest.webmanifest'])
  assert.equal(go('https://msdn-membres.msdigitalnetwork.workers.dev' + path), null, path);
assert.equal(go('https://www.msdigitalnetwork.site/fn/payment-initiate', 'POST'), null);
assert.equal(go('https://www.msdigitalnetwork.site/', 'GET', { CANONICAL_REDIRECT: 'off' }), null);
assert.equal(legacyPathRedirect(new URL('https://msdigitalnetwork.site/blog')).headers.get('location'), '/conseils/');
assert.equal(legacyPathRedirect(new URL('https://msdigitalnetwork.site/conseils/')), null);

// Sitemap : uniquement le domaine officiel, chaque page locale existe et n'est pas en noindex.
const xml = sitemapXml();
assert.doesNotMatch(xml, /workers\.dev|\.online|netlify/);
for (const p of PUBLIC_PAGES) {
  assert.ok(xml.includes(`<loc>${CANONICAL_ORIGIN}${p.path}</loc>`));
  if (p.path.startsWith('/shop') || p.path === '/actualites' || p.path === '/fondateur/' || p.path === '/builder/') continue; // servis par un autre Worker / dynamiques
  const file = 'public' + (p.path.endsWith('/') ? p.path + 'index.html' : p.path);
  assert.ok(existsSync(file), `${file} manquant`);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /name="robots"\s+content="noindex/i, `${file} est noindex`);
}
assert.equal(readFileSync('public/sitemap.xml', 'utf8'), xml, 'public/sitemap.xml doit être régénéré depuis src/seo.js');
assert.equal(readFileSync('public/robots.txt', 'utf8'), robotsTxt(), 'public/robots.txt doit être régénéré depuis src/seo.js');

// Robots : pages de connexion crawlables pour lire noindex; API et routes internes restent bloquées.
const robots = robotsTxt();
for (const rule of ['Allow: /\n', 'Disallow: /fn/', 'Disallow: /api/', 'Disallow: /shop/api/', 'Disallow: /shop/admin', 'User-agent: GPTBot', 'User-agent: ClaudeBot', 'User-agent: PerplexityBot', 'Sitemap: https://msdigitalnetwork.site/sitemap.xml'])
  assert.ok(robots.includes(rule), rule);
assert.doesNotMatch(robots, /Disallow: \/(?:fondateur|utilisateur)/);

// Accueil : mots-clés, données structurées et FAQ visible identique au JSON-LD.
const home = readFileSync('public/index.html', 'utf8');
assert.match(home, /<title>[^<]*écosystème digital au Niger pour l’Afrique/i);
assert.match(home, /<h1>[^<]*écosystème digital/i);
assert.match(home, /Gagner de l’argent en ligne en Afrique avec Mobile Money/);
assert.match(home, /Marketplace digitale, formations entrepreneuriat et réseau professionnel/);
const ld = JSON.parse(home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const types = ld['@graph'].map((n) => n['@type']);
assert.deepEqual(types, ['Organization', 'WebSite', 'FAQPage']);
const org = ld['@graph'][0];
assert.equal(org.founder.name, 'Abou Sofiane Mahamane Sani Sady');
assert.equal(org.email, 'support@msdigitalnetwork.site');
assert.equal(org.url, 'https://msdigitalnetwork.site');
for (const q of ld['@graph'][2].mainEntity) {
  assert.ok(home.includes(`<summary>${q.name}</summary>`), `Question FAQ non visible : ${q.name}`);
  assert.ok(home.includes(`<p>${q.acceptedAnswer.text}</p>`), `Réponse FAQ non visible : ${q.name}`);
}
assert.doesNotMatch(home, /\.online\b/);
assert.doesNotMatch(home, /Chargement du catalogue…/);
for (const page of ['index.html', 'about.html', 'legal.html', 'help.html', 'terms.html', 'privacy.html'])
  assert.doesNotMatch(readFileSync('public/' + page, 'utf8'), /supportmsdigitalnetwork@gmail\.com/, page);
for (const page of ['about.html', 'legal.html']) {
  const html = readFileSync('public/' + page, 'utf8');
  assert.match(html, /Direction &amp; transparence/);
  assert.match(html, /unique domaine officiel/);
}
// Chaque page publique mentionne les autres applications avec un bouton.
for (const page of ['index.html', 'about.html', 'conseils/index.html', 'applications/index.html', '../../founder/public/about.html', '../../msdn-ai-manager/public/index.html']) {
  const html = readFileSync('public/' + page, 'utf8');
  for (const url of ['https://msdigitalnetwork.site/shop/', 'https://msdigitalnetwork.site/utilisateur/', 'https://msdigitalnetwork.site/conseils/'])
    assert.ok(html.includes(url) || page.startsWith('conseils') && url.endsWith('/conseils/'), `${page} → ${url}`);
}

// Tarifs publics : même calcul que le paiement (configuration, promotion, replis officiels).
assert.deepEqual(publicPlans({}).map((p) => [p.id, p.price]), [['starter', 2300], ['vip', 5750]]);
assert.deepEqual(publicPlans({ starter: { price: 3000 }, vip: { price: 8000, promo: { enabled: true, percent: 25 } } }).map((p) => [p.id, p.price, p.normalPrice]), [['starter', 3450, null], ['vip', 6900, 9200]]);
assert.deepEqual(publicPlans({ starter: { price: 3000, active: false } }).map((p) => p.id), ['vip']);
console.log('Test SEO 2027 OK : redirections 301, sitemap, robots + IA, JSON-LD/FAQ, identité, écosystème, tarifs publics.');
