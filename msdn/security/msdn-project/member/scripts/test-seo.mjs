import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sitemapXml, robotsTxt } from '../src/seo.js';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(appRoot, p), 'utf8');
const exists = (p) => existsSync(resolve(appRoot, p));

const origin = 'https://msdigitalnetwork.site';
const xml = sitemapXml(origin);
assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
assert.match(xml, new RegExp(`${origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/applications/`));
// Les pages d'entrée et les pages juridiques sont désormais déclarées à Google.
assert.match(xml, /privacy\.html/);
assert.match(xml, /terms\.html/);
assert.match(xml, /\/utilisateur\//);
assert.doesNotMatch(xml, /\/fondateur\//, 'Le Centre Fondateur est administratif : jamais dans le sitemap.');
assert.doesNotMatch(xml, /<loc>https:\/\/msdigitalnetwork\.site\/shop\//, 'Les URL boutique sont déclarées par le sitemap dédié MS CHOP.');
assert.ok(exists('public/applications/index.html'), 'La page listée dans le sitemap doit exister.');

// Pages publiques du site officiel : indexables. Les copies servies par le Worker Fondateur restent hors index (doublons).
for (const file of ['public/privacy.html', 'public/terms.html', 'public/legal.html']) {
  const html = read(file);
  assert.doesNotMatch(html, /name="robots"\s+content="noindex/i, `${file} ne doit plus bloquer l’indexation.`);
}
for (const file of ['../founder/public/privacy.html', '../founder/public/terms.html']) {
  assert.match(read(file), /name="robots"\s+content="noindex,nofollow"/i, `${file} est un doublon : il reste hors index.`);
}

for (const file of ['../founder/public/fondateur/index.html', '../founder/public/index.html', '../founder/public/about.html', '../founder/public/help.html']) {
  assert.match(read(file), /name="robots"\s+content="noindex,nofollow"/i, `${file} est administratif : hors index.`);
}
assert.match(read('../founder/src/worker.js'), /X-Robots-Tag', 'noindex, nofollow'/, 'Le Worker Fondateur doit envoyer X-Robots-Tag.');

for (const [file, canonical] of [
  ['public/utilisateur/index.html', `${origin}/utilisateur/`],
]) {
  const html = read(file);
  assert.doesNotMatch(html, /name="robots"\s+content="noindex/i, `${file} doit être indexable.`);
  assert.match(html, /<meta\s+name="robots"\s+content="index,follow/i, `${file} doit demander l’indexation.`);
  assert.match(html, /<meta name="keywords" content="[^"]{40,}">/, `${file} doit déclarer ses mots-clés.`);
  assert.match(html, /<title>[^<]{30,}<\/title>/, `${file} doit avoir un titre descriptif.`);
  assert.ok(html.includes(canonical), `${file} doit utiliser l’URL canonique officielle.`);
}

const robots = robotsTxt(origin);
assert.match(robots, /Allow: \/\n/);
assert.doesNotMatch(robots, /Disallow: \/(?:utilisateur|fondateur)/, 'Google doit pouvoir lire les pages d’entrée.');
assert.match(robots, /Disallow: \/fn\//);
assert.match(robots, /Disallow: \/api\//);
assert.match(robots, /Disallow: \/shop\/api\//);
assert.match(robots, /Disallow: \/shop\/admin\n/);
assert.match(robots, new RegExp(`Sitemap: ${origin.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}\\/sitemap\\.xml`));
console.log('Test SEO OK : sitemap public cohérent, pages d’entrée et juridiques indexables, APIs privées bloquées.');
