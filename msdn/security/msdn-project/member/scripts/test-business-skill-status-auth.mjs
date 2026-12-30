import fs from 'node:fs';
import assert from 'node:assert/strict';
const app=fs.readFileSync(new URL('../public/utilisateur/app.js',import.meta.url),'utf8');
const bo=fs.readFileSync(new URL('../public/utilisateur/business-os.js',import.meta.url),'utf8');
const skill=fs.readFileSync(new URL('../public/utilisateur/skill-to-job.js',import.meta.url),'utf8');
const cloud=fs.readFileSync(new URL('../server/cloud-sign.js',import.meta.url),'utf8');
const status=fs.readFileSync(new URL('../server/status-publish.js',import.meta.url),'utf8');
const memberCampaign=fs.readFileSync(new URL('../server/business-campaign-submit.js',import.meta.url),'utf8');
const founderCampaign=fs.readFileSync(new URL('../../founder/server/business-campaign-submit.js',import.meta.url),'utf8');
const applyServer=fs.readFileSync(new URL('../server/opportunity-apply.js',import.meta.url),'utf8');
assert.match(applyServer,/const modernExpiry = deadlineTime\(partner\.expiresAt\)/);
assert.match(applyServer,/const legacyExpiry = deadlineTime\(p\.partnerExpiresAt\)/);
assert.match(applyServer,/partner\.status === 'active'.*modernExpiry > now/);
assert.match(applyServer,/p\.partnerApproved === true.*legacyExpiry > now/);
assert.match(applyServer,/approved && \(modern \|\| legacy\)/);

for(const source of [memberCampaign,founderCampaign]) {
  assert.ok(source.includes('msdn/v3/businessOs/${identity.uid}'));
  assert.ok(source.includes('msdn/v3/businessCampaignRequests/${identity.uid}'));
  assert.ok(source.includes('msdn/v3/businessCampaignRequestLocks/${identity.uid}'));
}
const rules=JSON.parse(fs.readFileSync(new URL('../database.rules.json',import.meta.url),'utf8')).rules.msdn.v3;
assert.ok(bo.includes('const base=`msdn/v3/businessOs/${ctx.user.uid}`;'));
assert.ok(bo.includes('msdn/v3/businessCampaignRequests/${ctx.user.uid}'));
assert.ok(bo.includes('msdn/v3/businessOs/${ctx.user.uid}'));
assert.ok(skill.includes("const DB_ROOT = 'msdn/v3'"));
assert.ok(skill.includes("read(`users/${uid}`)"));
assert.match(cloud,/verifyIdToken\(token\)/);
assert.match(status,/verifyIdToken\(token\)/);
assert.doesNotMatch(app,/const token=await user\.getIdToken\(true\),response=await fetch\('\/fn\/status-publish'/);
assert.ok(app.includes("uploadViaCloud('status',mediaType==='video'?'video':'image',file,uploadName,{auto:false"));
assert.ok(app.includes('await mediaUpload?.finish(true)'));
assert.ok(app.includes('await mediaUpload.finish(false)'));
for(const section of ['businessOs','skillProfiles']) assert.ok(rules[section]?.$uid?.['.read']&&rules[section]?.$uid?.['.write'],'Protected feature access rules must remain enforced.');
console.log('Business OS Firebase paths, Skill-to-Job namespace, status auth and quota settlement: OK');
