import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from './_cloudflare-database.js';
import { FOUNDER_UID } from './_totp.js';
import { memberTotpStatus, beginMemberTotp, resumeMemberTotpSetup, confirmMemberTotp, disableMemberTotp, verifyMemberWithdrawalTotp, memberTotpJson } from './_member-totp.js';
const FOUNDER_TOTP_URL='https://msdn-fondateur.msdigitalnetwork.workers.dev/fn/totp';
const json=memberTotpJson;
function adminApp(){if(getApps().length)return getApps()[0];const raw=process.env.FIREBASE_SERVICE_ACCOUNT_JSON,databaseURL=process.env.FIREBASE_DATABASE_URL;if(!raw||!databaseURL)throw new Error('Server Firebase non configuré');return initializeApp({credential:cert(JSON.parse(raw)),databaseURL});}
export default async function handler(req){
 if(req.method!=='POST')return json({ok:false,message:'Méthode non autorisée.'},405);
 const authorization=req.headers.get('authorization')||'';if(!/^Bearer\s+\S+$/i.test(authorization))return json({ok:false,message:'Authentification requise.'},401);
 const body=await req.json().catch(()=>null);if(!body||!['status','setup','resumeSetup','confirm','disable','verifyWithdrawal','verify'].includes(body.action))return json({ok:false,code:'ACTION_INVALID',message:'Action Authenticator invalide.'},400);
 try{
  const app=adminApp(),user=await getAuth(app).verifyIdToken(authorization.slice(7),true);
  if(user.uid===FOUNDER_UID){const upstream=await fetch(FOUNDER_TOTP_URL,{method:'POST',headers:{authorization,'content-type':'application/json',accept:'application/json'},body:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(10000)});if(upstream.status>=300&&upstream.status<400)return json({ok:false,message:'Redirection inattendue du service Fondateur.'},502);const data=await upstream.json().catch(()=>null);return data&&typeof data==='object'?json(data,upstream.status):json({ok:false,message:'Réponse TOTP invalide.'},502);}
  const db=getDatabase(app),uid=user.uid;
  if(body.action==='status')return json({ok:true,...await memberTotpStatus(db,uid)});
  if(body.action==='setup'){const state=await memberTotpStatus(db,uid);if(state.enabled)return json({ok:false,code:'ALREADY_ENABLED',message:'Authenticator déjà activé.'},409);return json(await beginMemberTotp(db,uid,user.email||''));}
  if(body.action==='resumeSetup')return json(await resumeMemberTotpSetup(db,uid,user.email||''));
  let result;
  if(body.action==='confirm')result=await confirmMemberTotp(db,uid,body.code);
  else if(body.action==='disable')result=await disableMemberTotp(db,uid,body.code);
  else if(body.action==='verifyWithdrawal')result=await verifyMemberWithdrawalTotp(db,uid,body.code);
  else return json({ok:false,code:'ACTION_INVALID',message:'Action réservée au Fondateur.'},403);
  return json(result,result.status||200);
 }catch(e){console.error('totp member:',String(e?.message||e).slice(0,160));return json({ok:false,code:e?.message==='MEMBER_TOTP_ENCRYPTION_KEY_MISSING'?'ENCRYPTION_CONFIG':'ERREUR_SERVEUR',message:e?.message==='MEMBER_TOTP_ENCRYPTION_KEY_MISSING'?'La clé de chiffrement Authenticator doit être configurée dans les secrets Cloudflare.':'Opération Authenticator impossible pour le moment.'},500);}
}
