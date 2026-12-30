import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const apps = [
  { name: 'Shop', base: '../../shop/MS_DIGITAL_SHOP', manifest: 'public/manifest.webmanifest', page: 'src/routes/__root.tsx', worker: 'public/sw.js', scope: '/shop/' },
  { name: 'Membres', base: 'member', manifest: 'public/utilisateur/manifest.webmanifest', page: 'public/utilisateur/index.html', worker: 'public/utilisateur/sw.js', scope: '/utilisateur/' },
  { name: 'Fondateur', base: 'founder', manifest: 'public/fondateur/manifest.webmanifest', page: 'public/fondateur/index.html', worker: 'public/fondateur/sw.js', scope: '/fondateur/' },
  { name: 'AI Manager', base: 'msdn-ai-manager', manifest: 'public/manifest.webmanifest', page: 'public/index.html', worker: 'public/sw.js', scope: '/ia/' },
  { name: 'Growth', base: 'growth-app/MSDN_AI_GROWTH', manifest: 'public/manifest.webmanifest', page: 'src/routes/__root.tsx', worker: 'public/sw.js', scope: '/growth/' },
];
for (const app of apps) {
  const dir = path.join(root, app.base);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, app.manifest), 'utf8'));
  assert.equal(manifest.scope, app.scope, `${app.name} scope`);
  assert.ok(manifest.start_url.startsWith(manifest.scope), `${app.name} start_url outside scope`);
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));
  assert.ok(manifest.icons.some((icon) => icon.purpose?.includes('maskable')));
  for (const icon of manifest.icons) {
    let relative = icon.src.replace(/^\//, '');
    if (app.name === 'Shop') relative = relative.replace(/^shop\//, '');
    if (app.name === 'Fondateur') relative = relative.replace(/^fondateur\//, 'fondateur/');
    if (app.name === 'AI Manager') relative = relative.replace(/^ia\//, '');
    if (app.name === 'Growth') relative = relative.replace(/^growth\//, '');
    const file = path.join(dir, 'public', relative);
    assert.ok(fs.existsSync(file), `${app.name} missing ${icon.src}`);
    const png = fs.readFileSync(file);
    assert.equal(png.toString('hex', 0, 4), '89504e47', `${app.name} invalid PNG`);
    const pixels = Number(icon.sizes.split('x')[0]);
    assert.equal(png.readUInt32BE(16), pixels, `${app.name} icon width`);
    assert.equal(png.readUInt32BE(20), pixels, `${app.name} icon height`);
  }
  const page = fs.readFileSync(path.join(dir, app.page), 'utf8');
  const registrationSource = app.name === 'Membres' ? fs.readFileSync(path.join(dir, 'public/utilisateur/app.js'), 'utf8') : page;
  assert.match(registrationSource, /serviceWorker\.register/);
  assert.ok(registrationSource.includes(`scope:"${app.scope}"`) || registrationSource.includes(`scope: "${app.scope}"`) || registrationSource.includes(`scope:'${app.scope}'`) || registrationSource.includes(`scope: '${app.scope}'`), `${app.name} service worker scope`);
  assert.match(page, /theme-color/);
  assert.match(page, /manifest/);
  const worker = fs.readFileSync(path.join(dir, app.worker), 'utf8');
  if (app.name === 'AI Manager' || app.name === 'Growth') assert.doesNotMatch(worker, /caches\.|CacheStorage|respondWith/);
  if (app.name === 'Membres') assert.doesNotMatch(worker, /caches\.match\(e\.request\)/);
  console.log(`OK ${app.name}: ${manifest.start_url} (scope ${manifest.scope})`);
}
