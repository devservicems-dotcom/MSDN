// Vérification serveur des vendeurs : le client ne peut pas s'attribuer le badge.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
const ROOT="msdn/v3";
const json=(d,status=200)=>new Response(JSON.stringify(d),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
function adminApp(){if(getApps().length)return getApps()[0];const raw=process.env.FIREBASE_SERVICE_ACCOUNT_JSON,databaseURL=process.env.FIREBASE_DATABASE_URL;if(!raw||!databaseURL)throw new Error("Configuration Firebase serveur manquante.");return initializeApp({credential:cert(JSON.parse(raw)),databaseURL});}
function expiryMs(v){const n=Number(v||0);return Number.isFinite(n)&&n>0?(n<1e12?n*1000:n):0;}
function isVerified(p){const x=p?.partnerPlan||{},plan=String(p?.planId||p?.planName||"");const modern=String(x.status||"").toLowerCase()==="active"&&expiryMs(x.expiresAt)>Date.now();const legacy=p?.partnerApproved===true&&expiryMs(p?.partnerExpiresAt)>Date.now();return p?.banned!==true&&p?.status!=="blocked"&&String(p?.planStatus||"").toLowerCase()==="active"&&/vip/i.test(plan)&&(p?.partnerStatus==="approved"||p?.partnerApproved===true)&&(modern||legacy);}
export default async function handler(req){
 if(req.method!=="GET")return json({ok:false,message:"Méthode non autorisée."},405);
 try{
  const app=adminApp(),header=req.headers.get("authorization")||"",token=header.startsWith("Bearer ")?header.slice(7):"";if(!token)return json({ok:false,message:"Connexion requise."},401);
  const caller=await getAuth(app).verifyIdToken(token,true);if(caller.email_verified!==true)return json({ok:false,message:"Vérifie ton adresse e-mail."},403);
  const db=getDatabase(app),callerProfile=(await db.ref(`${ROOT}/users/${caller.uid}`).get()).val();if(!callerProfile||callerProfile.banned===true)return json({ok:false,message:"Accès indisponible."},403);
  const limit=await hitRateLimit(db,"partnerBadgeLookup",caller.uid,{limit:30,windowMs:60000});if(!limit.allowed)return json({ok:false,message:"Trop de demandes. Réessaie dans une minute."},429);
  const params=new URL(req.url).searchParams,uids=[...new Set(String(params.get("uids")||"").split(",").map(x=>x.trim()).filter(x=>/^[A-Za-z0-9_-]{6,128}$/.test(x)))].slice(0,40);
  const verifiedUids=[];
  for(let i=0;i<uids.length;i+=8){const batch=await Promise.all(uids.slice(i,i+8).map(async uid=>({uid,profile:(await db.ref(`${ROOT}/users/${uid}`).get()).val()})));for(const row of batch)if(isVerified(row.profile))verifiedUids.push(row.uid)}
  return json({ok:true,verifiedUids});
 }catch(error){console.error("partner-badges",String(error?.message||error).slice(0,160));return json({ok:false,message:"Vérification des badges indisponible."},500)}
}
