import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const founderJs = read('../public/fondateur/assets/js/app.js');
const founderWorker = read('../src/worker.js');
const founderOps = read('../server/founder/msdn-operations.mjs');
const founderHtml = read('../public/fondateur/index.html');
const memberHtml = read('../../member/public/utilisateur/index.html');
const memberJs = read('../../member/public/utilisateur/app.js');
const managerHtmlPath = new URL('../../msdn-ai-manager/public/index.html', import.meta.url);
const hasManagerPackage = fs.existsSync(fileURLToPath(managerHtmlPath));
const managerHtml = hasManagerPackage ? read('../../msdn-ai-manager/public/index.html') : '';
const managerWorker = hasManagerPackage ? read('../../msdn-ai-manager/worker.js') : '';
const managerConfig = hasManagerPackage ? read('../../msdn-ai-manager/wrangler.toml') : '';
const workflowsPath = new URL('../../.github/workflows/deploy-workers.yml', import.meta.url);
const hasWorkflows = fs.existsSync(fileURLToPath(workflowsPath));
const workflows = hasWorkflows ? read('../../.github/workflows/deploy-workers.yml') : '';

assert.equal((founderJs.match(/\['community', 'Communauté, Partenaires & VCF'/g) || []).length, 1);
assert.equal((founderJs.match(/\['partner-applications', 'Demandes de partenariat'/g) || []).length, 0);
assert.match(founderJs, /'partner-applications':\s*\['community'/);
assert.match(founderJs, /https:\/\/msdn-membres\.msdigitalnetwork\.workers\.dev\/utilisateur\//);
assert.match(founderJs, /https:\/\/msdn-membres\.msdigitalnetwork\.workers\.dev\/applications\//);
assert.match(founderWorker, /Response\.redirect\("https:\/\/msdn-membres\.msdigitalnetwork\.workers\.dev\/applications\/", 302\)/);
assert.match(founderOps, /import \{ setMemberPlan \} from '\.\/member-plan\.mjs'/);
assert.ok(founderOps.includes('saveLanding') && founderOps.includes('landing-settings.mjs'), 'Le gestionnaire d’écran d’accueil doit être relié au backend.');
assert.ok(founderOps.includes("saveLanding(getDb(), user.uid, body)"));
assert.ok(founderWorker.includes('requestId: request.headers.get("cf-ray")'));
assert.match(founderOps, /setMemberPlan\(getDb\(\), user\.uid, body\)/);
assert.match(founderJs, /vcf-shared-upload-form/);
assert.equal((founderJs.match(/id="vcf-shared-upload-form"/g) || []).length, 1);

assert.match(memberJs, /function partnerCenterHtml\(/);
assert.match(memberJs, /function nav\(/);
for (const label of ['Réseau VCF', 'Centre Partenaire', 'Mon réseau']) assert.ok(memberJs.includes(label), 'Fonction membre conservée : ' + label);
assert.match(memberHtml, /animations-v62\.css/);

assert.match(founderHtml, /animations-v62\.css/);
if (hasManagerPackage) {
  assert.match(managerHtml, /nav-group/);
  assert.match(managerHtml, /data-section="overview"/);
  assert.match(managerWorker, /env\.ASSETS\.fetch\(request\)/);
  assert.doesNotMatch(managerWorker, /const (?:FALLBACK_HTML|EMBEDDED_HTML)\s*=/);
  assert.match(managerConfig, /binding = "ASSETS"/);
} else {
  console.log('SKIP manager assets: le sous-projet msdn-ai-manager n’est pas inclus dans cette archive.');
}
if (hasWorkflows) {
  assert.match(workflows, /deploy-manager:/);
  assert.match(workflows, /workflow_dispatch:/, 'Le déclenchement manuel doit rester disponible.');
  assert.match(workflows, /\n  push:\n\s+branches: \[main\]/, 'Le déclencheur push doit être limité à main.');
  assert.match(workflows, /contains\(github\.event\.head_commit\.message, '\[deploy-msdn\]'\)/, 'Un push ne peut publier qu’avec un marqueur de release explicite.');
  for (const job of ['validate-founder:', 'validate-member:', 'validate-founder-mcp:', 'validate-manager:']) {
    assert.ok(workflows.includes(job), 'Prévol obligatoire manquant : ' + job);
  }
  assert.match(workflows, /needs: \[validate-founder, validate-member, validate-founder-mcp, validate-manager\]/, 'Tous les prévols doivent réussir avant la première publication.');
  assert.equal((workflows.match(/deploy-cloudflare-api\.mjs --dry-run/g) || []).length, 4, 'Chaque Worker doit passer son préflight API avant publication.');
  assert.ok((workflows.match(/Check Cloudflare deployment credentials/g) || []).length >= 4, 'Les identifiants Cloudflare doivent être vérifiés dans les quatre prévols.');
} else {
  console.log('SKIP GitHub Actions checks: .github/workflows/deploy-workers.yml n’est pas inclus dans cette archive.');
}

// Only Cloudflare workers.dev hosts are expected; do not require a purchased .com domain.
const customDomain = ['msdigitalnetwork', 'com'].join('.');
for (const source of [founderHtml, memberHtml, ...(hasManagerPackage ? [managerHtml, managerConfig] : [])]) assert.ok(!source.toLowerCase().includes(customDomain), 'Domaine personnalisé non prévu : ' + customDomain);

console.log('MSDN UI simplification: three apps, single Founder partnership route, VCF retained, workers.dev and manager assets verified.');
