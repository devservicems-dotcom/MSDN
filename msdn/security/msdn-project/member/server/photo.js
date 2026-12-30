import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { createHash, randomBytes } from "node:crypto";
import { reserve, settle, localDay } from "./_quota.js";
const DB_ROOT="msdn/v3",env=(p,n)=>process.env[p+n];
const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
function adminApp(){if(getApps().length)return getApps()[0];const raw=env("FIREBASE_","SERVICE_ACCOUNT_JSON"),databaseURL=env("FIREBASE_","DATABASE_URL");if(!raw||!databaseURL)throw new Error("Server Firebase non configuré");let sa;try{sa=JSON.parse(raw)}catch{throw new Error("Service account Firebase invalide")}return initializeApp({credential:cert(sa),databaseURL})}
function errCode(e){const m=String(e?.message||"");if(/Server Firebase non configuré/.test(m))return"FIREBASE_ENV_MANQUANTE";if(/Service account Firebase invalide/.test(m))return"FIREBASE_CLE_INVALIDE";if(/KomiPay non configurés/.test(m))return"KOMIPAY_ENV_MANQUANTE";return String(e?.code||e?.errorInfo?.code||"ERREUR_SERVEUR").slice(0,60)}
export default async function handler(req){
 try{
  const app=adminApp(),db=getDatabase(app),url=new URL(req.url);
  if(req.method==="GET"){
   const id=url.searchParams.get("id")||"";
   if(!/^[A-Za-z0-9_-]{10,40}$/.test(id))return json({message:"Identifiant invalide."},400);
   const s=await db.ref(`${DB_ROOT}/photoLinks/${id}`).get();if(!s.exists())return json({message:"Photo introuvable."},404);
   const p=s.val();return new Response(new Uint8Array(Buffer.from(String(p.data||""),"base64")),{status:200,headers:{"content-type":p.contentType||"image/jpeg","cache-control":"public, max-age=31536000, immutable","content-disposition":"inline","x-content-type-options":"nosniff"}});
  }
  if(req.method!=="POST")return json({message:"Méthode non autorisée."},405);
  const h=req.headers.get("authorization")||"",t=h.startsWith("Bearer ")?h.slice(7):"";if(!t)return json({message:"Connexion requise."},401);
  const u=await getAuth(app).verifyIdToken(t,true);if(u.email_verified!==true)return json({message:"Adresse e-mail non vérifiée."},403);
  const prof=(await db.ref(`${DB_ROOT}/users/${u.uid}`).get()).val();
  if(!prof||prof.banned===true)return json({message:"Compte indisponible."},403);
  const b=await req.json(),purpose=String(b?.purpose||"proof");
  if(!["proof","profile"].includes(purpose))return json({message:"Type de photo invalide."},400);
  const isProfile=purpose==="profile";
  // Le contrôle Pass, le quota et l'anti-doublon global concernent les preuves
  // de tâches uniquement. Une photo de profil doit pouvoir être commune à plusieurs comptes.
  if(!isProfile&&String(prof.planStatus||"").toLowerCase()!=="active")return json({message:"Un Pass actif est requis pour envoyer une preuve."},403);
  const m=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b?.dataUrl||""));
  if(!m)return json({message:"Image invalide (JPEG, PNG ou WebP)."},400);
  if(m[2].length<3000)return json({message:"Image vide ou noire. Envoie une vraie photo ou capture."},400);
  if(m[2].length>900000)return json({message:"Image trop lourde après compression."},413);
  const id=db.ref().push().key;
  if(!id)return json({message:"Identifiant de photo indisponible."},503);

  let day="",reservationId="",hashRef=null;
  if(!isProfile){
   // Les preuves conservent leur quota et leur protection contre la réutilisation.
   day=localDay();
   const hash=createHash("sha256").update(m[2]).digest("hex");
   hashRef=db.ref(`${DB_ROOT}/photoHashes/${hash}`);
   const rsv=await reserve(db,{uid:u.uid,day,kind:"proof",id:randomBytes(10).toString("hex")});
   if(!rsv.ok)return json({message:`Limite quotidienne atteinte : ${rsv.used}/${rsv.limit} ${rsv.label} aujourd’hui. Le compteur repart de zéro à minuit (heure du Niger).`,code:"QUOTA_PROOF"},429);
   reservationId=rsv.reservationId;
   const undo=async()=>{await settle(db,{uid:u.uid,day,id:reservationId,operation:"release"}).catch(()=>{})};
   let claim;try{claim=await hashRef.transaction(v=>v===null||v===undefined?{id,uid:u.uid}:undefined)}catch(e){await undo();throw e}
   if(!claim.committed||claim.snapshot.val()?.id!==id){await undo();return json({message:"Cette image a déjà été utilisée comme preuve. Envoie une nouvelle photo prise pour cette tâche.",code:"IMAGE_DEJA_UTILISEE"},409)}
  }
  try{
   await db.ref(`${DB_ROOT}/photoLinks/${id}`).set({data:m[2],contentType:m[1],createdAt:Date.now(),uid:u.uid,purpose:isProfile?"profile":"taskProof"});
  }catch(e){
   if(hashRef)await hashRef.remove().catch(()=>{});
   if(reservationId)await settle(db,{uid:u.uid,day,id:reservationId,operation:"release"}).catch(()=>{});
   throw e;
  }
  if(reservationId)await settle(db,{uid:u.uid,day,id:reservationId,operation:"complete"}).catch(()=>{});
  return json({ok:true,id,url:`${url.origin}/fn/photo?id=${id}`});
 }catch(e){console.error("photo",e?.message||e);return json({message:"Envoi de la photo impossible pour le moment.",code:errCode(e)},500)}
}
