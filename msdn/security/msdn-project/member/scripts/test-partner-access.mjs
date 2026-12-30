import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isActivePartner, partnerExpiryMs } from '../server/_partner-access.js';

const now = 1_800_000_000_000;
const seconds = now / 1000;
const base = { planId: 'vip', planStatus: 'active', partnerStatus: 'approved', partnerPlan: { status: 'active', expiresAt: seconds + 86_400 } };
assert.equal(partnerExpiryMs(seconds + 86_400), now + 86_400_000);
assert.equal(partnerExpiryMs(now + 86_400_000), now + 86_400_000);
assert.equal(isActivePartner(base, now), true, 'Les expirations en secondes doivent aussi accorder l’accès actif.');
assert.equal(isActivePartner({ ...base, partnerPlan: { status: 'active', expiresAt: seconds - 1 } }, now), false);
assert.equal(isActivePartner({ ...base, planStatus: 'inactive' }, now), false);
assert.equal(isActivePartner({ ...base, banned: true }, now), false);
assert.equal(isActivePartner({ ...base, planId: 'starter' }, now), false);

const app = readFileSync(new URL('../public/utilisateur/app.js', import.meta.url), 'utf8');
assert.match(app, /function isMemberPartner\(\)\{return partnerIsActive\(\)\}/);
assert.match(app, /data-page="Tâches"/);
assert.match(app, /function tasksPage\(\).*Tâches Partenaire/s);
const submit = readFileSync(new URL('../server/task-submission.js', import.meta.url), 'utf8');
assert.match(submit, /isActivePartner\(profile, now\)/);
const api = readFileSync(new URL('../server/api-v1.js', import.meta.url), 'utf8');
assert.match(api, /if \(path === "tasks"\)[\s\S]*isActivePartner\(profileSnap\.val\(\) \|\| \{\}\)/);
console.log('Accès Partenaire OK : expirations secondes/ms, statut actif, navigation et soumission protégées.');
