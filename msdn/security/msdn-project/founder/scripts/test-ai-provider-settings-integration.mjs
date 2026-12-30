import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const [handler, worker, ui, memberPool, memberRouter, growthFire, growthAi, shopAi, manager, managerWrangler, agentPanel] = await Promise.all([
  read('../server/settings-ai-providers.js'),
  read('../src/worker.js'),
  read('../public/fondateur/assets/js/app.js'),
  read('../../member/server/_ai-provider-pool.js'),
  read('../../member/server/_text-provider-router.js'),
  read('../../growth-app/MSDN_AI_GROWTH/src/lib/growth/fire.server.ts'),
  read('../../growth-app/MSDN_AI_GROWTH/src/lib/growth/ai.server.ts'),
  read('../../../../shop/MS_DIGITAL_SHOP/src/lib/ai-providers.server.ts'),
  read('../../msdn-ai-manager/worker.js'),
  read('../../msdn-ai-manager/wrangler.toml'),
  read('../../../../shop/MS_DIGITAL_SHOP/agent-studio/src/components/app/connections-panel.tsx'),
]);
assert.match(handler, /verifyIdToken/);
assert.match(handler, /user\.uid !== FOUNDER_UID/);
assert.match(handler, /saveSecret\(app, "ai-provider-pool"/);
assert.match(handler, /last4: row\.key\.slice\(-4\)/);
assert.doesNotMatch(handler.match(/function publicRows\(rows\) \{([\s\S]*?)\n\}/)?.[1] || '', /key:\s*row\.key/);
assert.match(worker, /'settings-ai-providers': h_settings_ai_providers/);
assert.match(ui, /Paramètres · Fournisseurs IA & clés API/);
assert.match(ui, /data-ai-provider-up/);
assert.match(ui, /data-ai-provider-test/);
assert.match(memberPool, /readSecret\(adminApp\(\), 'ai-provider-pool'\)/);
assert.match(memberRouter, /generateTextWithProviderPool/);
assert.match(growthFire, /msdn\/v3\/secrets\/ai-provider-pool/);
assert.match(growthAi, /SHARED_PROVIDER_SPECS/);
assert.match(shopAi, /msdn\/v3\/secrets\/ai-provider-pool/);
assert.match(shopAi, /completeWithFallback/);
assert.match(manager, /callFounder\(env, "\/fn\/ai-assistant"/);
assert.match(managerWrangler, /binding = "FOUNDER"/);
assert.match(agentPanel, /connections/);
console.log('test-ai-provider-settings-integration: OK — UI, coffre sécurisé, routeurs et applications raccordés');
