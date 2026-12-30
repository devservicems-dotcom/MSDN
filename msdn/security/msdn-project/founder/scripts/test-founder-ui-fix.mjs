import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url);
const [css, push, pushConfig, html, app] = await Promise.all([
  readFile(new URL('public/fondateur/assets/css/app.css', root), 'utf8'),
  readFile(new URL('public/fondateur/assets/js/push.js', root), 'utf8'),
  readFile(new URL('server/push-config.js', root), 'utf8'),
  readFile(new URL('public/fondateur/index.html', root), 'utf8'),
  readFile(new URL('public/fondateur/assets/js/app.js', root), 'utf8')
]);
assert.match(css, /--fc-card-title:#0b1f44/);
assert.match(css, /--fc-card-title:#f1f5fc/);
assert.match(css, /#page-content \.quick-card strong/);
assert.match(css, /#page-content \.stat-label/);
assert.match(css, /@media\(max-width:850px\)\{\.main-area\{margin-left:0!important/);
assert.match(css, /safe-area-inset-bottom/);
assert.match(push, /max-height:min\(24dvh,170px\)/);
assert.match(push, /z-index:70/);
assert.match(push, /Notification\.permission === 'granted'\)\s*\{\s*try\s*\{\s*const result = await subscribeNow\(\)/);
assert.match(push, /result === 'enabled'.*pushBanner.*remove/s);
assert.match(css, /:root\[data-theme=\"dark\"\] \.info-banner\{background:#0b1f44!important;color:#f1f5fc!important;border-color:#0b1f44!important\}/, 'Le bandeau d’information doit reprendre le thème nuit.');
assert.match(css, /:root\[data-theme=\"dark\"\] #page-content \.btn-secondary[\s\S]*background:var\(--fc-surface-raised\)!important[\s\S]*color:var\(--fc-ink\)!important/);
assert.match(pushConfig, /vapidKeysMatch\(publicKey, privateKey\)/);
assert.match(pushConfig, /keyPairMatches: true/);
assert.match(html, /localStorage\.getItem\('msdn-founder-theme'\)/, 'Le thème doit être posé avant le chargement des modules');
assert.match(app, /\$\{action \? `<div class=\"heading-actions\">\$\{action\}<\/div>` : ''\}/, 'Aucun conteneur de bouton vide ne doit créer un bandeau blanc.');
console.log('Founder UI regression checks OK: contrast clair/sombre, tablette/mobile, bandeau Push non bloquant, paire VAPID vérifiée côté serveur.');
