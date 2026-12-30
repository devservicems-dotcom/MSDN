import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const required = [
  'public/index.html',
  'public/firebase-config.js',
  'public/fondateur/index.html',
  'public/fondateur/assets/js/app.js',
  'public/terms.html',
  'public/privacy.html',
  'public/_headers',
  'src/worker.js',
  'wrangler.toml',
  'database.rules.json',
  'server/founder/_shared.mjs',
  'server/_cloudflare-database.js',
  'scripts/test-cloudflare-database.mjs',
  'server/founder/msdn-operations.mjs',
  'server/founder/vcf-storage.mjs',
  'scripts/test-vcf-r2.mjs',
  'package.json'
];
const missing = required.filter(file => !existsSync(resolve(file)));
if (missing.length) {
  console.error(`Build Founder MSDN interrompu : fichiers requis absents : ${missing.join(', ')}`);
  process.exit(1);
}
for (const file of ['database.rules.json','package.json']) {
  try { JSON.parse(readFileSync(resolve(file), 'utf8')); }
  catch (error) { console.error(`JSON invalide (${file}) : ${error.message}`); process.exit(1); }
}
const cloudflare = readFileSync(resolve('wrangler.toml'), 'utf8');
const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
const nodeVersion = existsSync(resolve('.nvmrc')) ? readFileSync(resolve('.nvmrc'), 'utf8').trim() : '22';
if (!/directory\s*=\s*"\.\/public"/.test(cloudflare) || !/main\s*=\s*"src\/worker\.js"/.test(cloudflare) || pkg.engines?.node !== '>=22' || nodeVersion !== '22') {
  console.error('Build Founder MSDN interrompu : publication Cloudflare ou version Node 22 incorrecte.');
  process.exit(1);
}
if (existsSync(resolve('public/fondateur-legacy'))) { console.error('Ancienne interface publique encore présente : le portail doit exposer une seule connexion.'); process.exit(1); }
const loginHtml = readFileSync(resolve('public/fondateur/index.html'), 'utf8');
if (!loginHtml.includes('id="login-identity"') || loginHtml.includes('cofounder-login-form')) { console.error('La connexion unique e-mail / identifiant n’est pas configurée.'); process.exit(1); }
console.log('Pré-build Founder MSDN OK : portail séparé, connexion unique, Firebase partagé et pont serveur des anciens comptes actif.');
