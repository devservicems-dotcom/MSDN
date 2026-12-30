import assert from 'node:assert/strict';
import { buildMemberPlanPatch, setMemberPlan } from '../server/founder/member-plan.mjs';

function makeDb(seed = {}) {
  const data = structuredClone(seed);
  const read = path => path.split('/').filter(Boolean).reduce((value, key) => value && typeof value === 'object' ? value[key] : undefined, data);
  const write = (path, value) => {
    const parts = path.split('/').filter(Boolean);
    let node = data;
    for (const key of parts.slice(0, -1)) node = node[key] ||= {};
    const last = parts.at(-1);
    if (value === null) delete node[last];
    else node[last] = structuredClone(value);
  };
  return {
    data,
    ref(path) {
      return {
        async once() {
          const value = read(path);
          return { exists: () => value !== undefined && value !== null, val: () => value === undefined ? null : structuredClone(value) };
        },
        async set(value) { write(path, value); },
        async update(patch) {
          if (!path) {
            for (const [key, value] of Object.entries(patch)) write(key, value);
            return;
          }
          const current = read(path);
          const next = { ...(current && typeof current === 'object' ? current : {}) };
          for (const [key, value] of Object.entries(patch)) {
            if (value === null) delete next[key];
            else next[key] = structuredClone(value);
          }
          write(path, next);
        }
      };
    }
  };
}

const ownerUid = 'ownerUid_12345678';
const memberUid = 'memberUid_12345678';
const lifetimePlan = {
  id: 'starter', name: 'STARTER', active: 'yes', lifetime: true, price: 2000,
  access: ['formations', 'videos', 'ebooks', 'marketplace']
};

const granted = buildMemberPlanPatch({
  mode: 'grant', uid: memberUid, planId: 'starter', plan: lifetimePlan,
  profile: { balance: 1200 }, actorUid: ownerUid, now: 1000
});
assert.equal(granted.planStatus, 'active');
assert.equal(granted.subscriptionStatus, 'active');
assert.equal(granted.planLifetime, true);
assert.equal(granted.planExpiresAt, null);
assert.deepEqual(granted.planAccess, lifetimePlan.access);
assert.equal(granted.planGrantSource, 'founder_manual');

assert.throws(() => buildMemberPlanPatch({
  mode: 'grant', uid: memberUid, planId: 'unknown', plan: {},
  profile: {}, actorUid: ownerUid, now: 1000
}), /Starter et VIP/);
assert.throws(() => buildMemberPlanPatch({
  mode: 'grant', uid: memberUid, planId: 'starter', plan: { ...lifetimePlan, active: 'no' },
  profile: {}, actorUid: ownerUid, now: 1000
}), /désactivée/);
assert.throws(() => buildMemberPlanPatch({
  mode: 'grant', uid: memberUid, planId: 'starter', plan: lifetimePlan,
  profile: { banned: true }, actorUid: ownerUid, now: 1000
}), /suspendu/);
assert.throws(() => buildMemberPlanPatch({
  mode: 'grant', uid: memberUid, planId: 'starter', plan: lifetimePlan,
  profile: { planId: 'vip', planStatus: 'active' }, actorUid: ownerUid, now: 1000
}), /déclassement/);
assert.throws(() => buildMemberPlanPatch({
  mode: 'grant', uid: memberUid, planId: 'vip',
  plan: { id: 'vip', name: 'VIP', active: 'yes', lifetime: false },
  profile: {}, actorUid: ownerUid, now: 1000
}), /durée/);

const db = makeDb({
  'msdn': { v3: {
    users: { [memberUid]: { name: 'Membre test', balance: 1200, taskBalance: 80, partnerApproved: true, partnerPlan: { status: 'active' } } },
    publicConfig: { passPlans: { starter: lifetimePlan, vip: { id: 'vip', name: 'VIP', active: 'yes', lifetime: true, access: ['ebooks'] } } },
    paymentOrders: { [memberUid]: { ref: { status: 'paid', amount: 5000 } } },
    paymentRequests: { [memberUid]: { ref: { status: 'approved', amount: 5000 } } }
  } }
});
const result = await setMemberPlan(db, ownerUid, { mode: 'grant', uid: memberUid, planId: 'starter' });
assert.equal(result.ok, undefined);
assert.equal(result.mode, 'grant');
assert.equal(db.data.msdn.v3.users[memberUid].planStatus, 'active');
assert.equal(db.data.msdn.v3.users[memberUid].planId, 'starter');
assert.equal(db.data.msdn.v3.users[memberUid].balance, 1200);
assert.equal(db.data.msdn.v3.users[memberUid].taskBalance, 80);
assert.deepEqual(db.data.msdn.v3.paymentOrders[memberUid].ref, { status: 'paid', amount: 5000 });
assert.deepEqual(db.data.msdn.v3.paymentRequests[memberUid].ref, { status: 'approved', amount: 5000 });

await setMemberPlan(db, ownerUid, { mode: 'revoke', uid: memberUid });
assert.equal(db.data.msdn.v3.users[memberUid].planStatus, 'inactive');
assert.equal(db.data.msdn.v3.users[memberUid].planId, undefined);
assert.equal(db.data.msdn.v3.users[memberUid].balance, 1200);
assert.deepEqual(db.data.msdn.v3.users[memberUid].partnerPlan, { status: 'active' });
assert.deepEqual(db.data.msdn.v3.paymentOrders[memberUid].ref, { status: 'paid', amount: 5000 });

// Legacy profiles are promoted intact to the canonical schema, while the legacy copy is mirrored.
const legacyDb = makeDb({
  users: { [memberUid]: { name: 'Legacy member', email: 'member@example.test', balance: 900, customField: 'preserve' } },
  publicConfig: { passPlans: { vip: { id: 'vip', name: 'VIP', active: 'yes', lifetime: true, access: ['ebooks'] } } }
});
await setMemberPlan(legacyDb, ownerUid, { mode: 'grant', uid: memberUid, planId: 'vip' });
assert.equal(legacyDb.data.msdn.v3.users[memberUid].name, 'Legacy member');
assert.equal(legacyDb.data.msdn.v3.users[memberUid].customField, 'preserve');
assert.equal(legacyDb.data.msdn.v3.users[memberUid].planId, 'vip');
assert.equal(legacyDb.data.users[memberUid].planStatus, 'active');
assert.equal(legacyDb.data.users[memberUid].balance, 900);

console.log('Pass Fondateur : attribution/retrait, validation, compatibilité Firebase et intégrité des soldes/paiements : OK.');
