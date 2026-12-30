import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const expected = ['whatsapp', 'telegram', 'facebook', 'tiktok', 'youtube', 'instagram', 'linkedin', 'x', 'threads', 'website'];
const folders = [
  path.join(root, 'member/public/platform-logos'),
  path.join(root, 'founder/public/fondateur/assets/platform-logos'),
  path.join(root, 'msdn-ai-manager/public/icons/platform-logos'),
  path.join(root, 'growth-app/MSDN_AI_GROWTH/public/icons/platform-logos'),
  path.join(root, '../../shop/MS_DIGITAL_SHOP/public/icons/platform-logos'),
];
for (const folder of folders) {
  for (const name of expected) {
    const file = path.join(folder, `${name}.svg`);
    assert.ok(fs.existsSync(file), `Logo manquant : ${file}`);
    const svg = fs.readFileSync(file, 'utf8');
    assert.ok(svg.startsWith('<svg '), `SVG invalide : ${file}`);
    assert.ok(svg.includes('</svg>'), `SVG incomplet : ${file}`);
    assert.ok(Buffer.byteLength(svg) < 5000, `SVG trop volumineux : ${file}`);
  }
}
const member = fs.readFileSync(path.join(root, 'member/public/utilisateur/app.js'), 'utf8');
const founder = fs.readFileSync(path.join(root, 'founder/public/fondateur/assets/js/app.js'), 'utf8');
const manager = fs.readFileSync(path.join(root, 'msdn-ai-manager/public/index.html'), 'utf8');
const growth = fs.readFileSync(path.join(root, 'growth-app/MSDN_AI_GROWTH/src/components/growth/shell.tsx'), 'utf8');
const shop = fs.readFileSync(path.join(root, '../../shop/MS_DIGITAL_SHOP/src/components/shop/StoreContact.tsx'), 'utf8');
assert.match(member, /platform-logos\//);
assert.match(founder, /socialPlatformLogoHtml/);
assert.match(manager, /platform-logos\/telegram\.svg/);
assert.match(growth, /platform-logos\/telegram\.svg/);
assert.match(shop, /platform-logos\/whatsapp\.svg/);
console.log(`Test platform-brand-logos OK : ${expected.length} logos dans ${folders.length} applications, écrans raccordés.`);
