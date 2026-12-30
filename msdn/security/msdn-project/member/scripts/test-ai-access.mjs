import assert from 'node:assert/strict';
import { aiAccessFor, reserveAiRequest, refundAiRequest } from '../server/_ai-access.js';
const now = Date.UTC(2026, 10, 7, 12);
const active={planId:'vip',planStatus:'active',partnerStatus:'approved',partnerPlan:{status:'active',expiresAt:now+86400000}};
assert.equal(aiAccessFor({}, now).active, false);
assert.equal(aiAccessFor({...active,planId:'starter'}, now).active, false);
assert.equal(aiAccessFor({partnerStatus:'approved',partnerPlan:{status:'active',expiresAt:now-1}}, now).active, false);
assert.equal(aiAccessFor({...active,partnerPlan:{...active.partnerPlan,status:'expired'}}, now).active, false);
assert.equal(aiAccessFor(active, now).active, true);
assert.equal(aiAccessFor(active, now).dailyLimit, Infinity);
function fakeDb(initial = 0) { let value=initial; return {ref(path){return {path,async transaction(fn){const next=fn(value);if(next===undefined)return {committed:false,snapshot:{val:()=>value}};value=next;return {committed:true,snapshot:{val:()=>value}};}};},value:()=>value};}
const db=fakeDb(50),reservation=await reserveAiRequest(db,'uid',active,now);
assert.equal(reservation.ok,true);assert.equal(reservation.remaining,null);assert.equal(db.value(),51);
await refundAiRequest(reservation);assert.equal(db.value(),50);
console.log('Test accès IA OK : réservé aux Partenaires approuvés et actifs, suspendu à expiration, sans pack IA payant.');
