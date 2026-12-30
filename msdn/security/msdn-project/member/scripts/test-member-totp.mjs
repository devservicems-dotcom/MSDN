import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { beginMemberTotp, resumeMemberTotpSetup, confirmMemberTotp, memberTotpStatus, verifyMemberWithdrawalTotp, disableMemberTotp } from '../server/_member-totp.js';
process.env.MEMBER_TOTP_ENCRYPTION_KEY=randomBytes(32).toString('hex');
let testNow=Date.now();const realNow=Date.now;Date.now=()=>testNow;
const store={};
function getAt(path){return path.split('/').reduce((v,k)=>v&&typeof v==='object'?v[k]:undefined,store);}
function setAt(path,value){const parts=path.split('/');let cur=store;for(const k of parts.slice(0,-1))cur=cur[k]??=(Object.create(null));if(value===null)delete cur[parts.at(-1)];else cur[parts.at(-1)]=value;}
const snap=(v)=>({val:()=>v,exists:()=>v!==undefined&&v!==null});
const db={ref(path){return {
 get:async()=>snap(getAt(path)),
 set:async(v)=>setAt(path,v),
 update:async(v)=>{const cur=getAt(path)||{};setAt(path,{...cur,...v});},
 remove:async()=>setAt(path,null),
 child(k){return db.ref(path+'/'+k)},
 transaction:async(fn)=>{const old=getAt(path)??null;const next=fn(old);if(next===undefined)return {committed:false,snapshot:snap(old)};setAt(path,next);return {committed:true,snapshot:snap(next)}}
};}};
function base32(s){const a='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,v=0,out=[];for(const c of s){v=(v<<5)|a.indexOf(c);bits+=5;if(bits>=8){out.push((v>>>(bits-8))&255);bits-=8;}}return Buffer.from(out);}
function code(secret){const step=Math.floor(Date.now()/30000),counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));const h=createHmac('sha1',base32(secret)).update(counter).digest(),o=h[h.length-1]&15,n=((h[o]&127)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3];return String(n%1000000).padStart(6,'0');}
const uid='member-test-uid', setup=await beginMemberTotp(db,uid,'member@example.com');
assert.match(setup.otpauthUri,/otpauth:\/\/totp\//);assert.equal((await memberTotpStatus(db,uid)).enabled,false);assert.equal((await memberTotpStatus(db,uid)).setupPending,true);
const resumed=await resumeMemberTotpSetup(db,uid,'member@example.com');assert.equal(resumed.ok,true);assert.equal(resumed.secret,setup.secret,'pending TOTP can be resumed after page/app reload');
const enabled=await confirmMemberTotp(db,uid,code(setup.secret));assert.equal(enabled.ok,true);assert.equal((await memberTotpStatus(db,uid)).enabled,true);
testNow+=30000;const current=code(setup.secret);const verified=await verifyMemberWithdrawalTotp(db,uid,current);assert.equal(verified.ok,true);
const replay=await verifyMemberWithdrawalTotp(db,uid,current);assert.equal(replay.ok,false);assert.equal(replay.code,'TOTP_USED');
testNow+=30000;const disabled=await disableMemberTotp(db,uid,code(setup.secret));assert.equal(disabled.ok,true);assert.equal((await memberTotpStatus(db,uid)).enabled,false);
const blocked=await verifyMemberWithdrawalTotp(db,uid,'123456');assert.equal(blocked.code,'TOTP_SETUP_REQUIRED');
Date.now=realNow;console.log('Member TOTP tests passed: encrypted setup, confirmation, withdrawal enforcement, replay protection and disable.')
