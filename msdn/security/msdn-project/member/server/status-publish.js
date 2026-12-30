import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from './_cloudflare-database.js';
import { readRetention, retentionMs } from './_status-retention.js';
const ROOT='msdn/v3';
const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
function adminApp(){if(getApps().length)return getApps()[0];const raw=process.env.FIREBASE_SERVICE_ACCOUNT_JSON,url=process.env.FIREBASE_DATABASE_URL;if(!raw||!url)throw new Error('Configuration Firebase serveur manquante.');return initializeApp({credential:cert(JSON.parse(raw)),databaseURL:url.trim()});}
export default async function handler(req){
 if(req.method!=='POST')return json({message:'Méthode non autorisée.'},405);
 try{
  const authHeader=req.headers.get('authorization')||'',token=authHeader.startsWith('Bearer ')?authHeader.slice(7):'';if(!token)return json({message:'Authentification requise.'},401);
  const app=adminApp(),identity=await getAuth(app).verifyIdToken(token);if(identity.email_verified!==true)return json({message:'Vérifie ton adresse e-mail avant de publier.'},403);
  const db=getDatabase(app),uid=identity.uid,profile=(await db.ref(`${ROOT}/users/${uid}`).get()).val()||{};
  const plan=String(profile.planId||'').trim().toLowerCase();const active=(profile.planStatus==='active'&&/starter|vip/.test(plan))||uid==='8hq8VLvE3VXVPNANM6kyuWmw4k43';
  if(profile.banned===true||profile.status==='blocked')return json({message:'Compte bloqué.'},403);
  if(!active)return json({code:'PASS_REQUIRED',message:'Un Pass Starter ou VIP actif est nécessaire pour publier un statut.'},402);
  const body=await req.json().catch(()=>({})),text=String(body.text||'').trim().slice(0,280),mediaUrl=String(body.mediaUrl||'').trim(),mediaType=String(body.mediaType||'');
  if(!text&&!mediaUrl)return json({message:'Ajoute un texte, une photo ou une vidéo.'},422);
  if(mediaUrl){
    const mediaMatch=/^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/(image|video)\/upload\/(?:v\d+\/)?msdn\/statuts\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp|gif|mp4|mov|webm|m4v|3gp)$/i.exec(mediaUrl);
    const videoExtension=!!mediaMatch&&/^(mp4|mov|webm|m4v|3gp)$/i.test(mediaMatch[2]);
    if(!mediaMatch||!['image','video'].includes(mediaType)||mediaMatch[1]!==mediaType||videoExtension!==(mediaType==='video'))return json({message:'Média invalide : utilise une photo ou vidéo envoyée dans le stockage MSDN.'},422);
  }
  if(!mediaUrl&&mediaType)return json({message:'Type de média sans fichier.'},422);
  const now=Date.now(),key=db.ref(`${ROOT}/statuses/${uid}`).push().key;
  const status={id:key,ownerUid:uid,ownerName:String(profile.name||identity.name||'Membre').slice(0,90),text,createdAt:now,expiresAt:now+retentionMs(await readRetention(db,ROOT),'status'),...(mediaUrl?{mediaUrl,mediaType}:{})};
  await db.ref(`${ROOT}/statuses/${uid}/${key}`).set(status);
  const usersSnap=await db.ref(`${ROOT}/users`).get(),users=usersSnap.val()||{},notification={id:`status_${key}`,title:'Nouveau statut MSDN',message:`${status.ownerName} vient de publier un statut.`,type:'status',statusId:key,ownerUid:uid,createdAt:now,read:false};
  const writes={};for(const [target,p] of Object.entries(users)){if(target!==uid&&p&&p.banned!==true)writes[`${ROOT}/notifications/${target}/status_${key}`]=notification;}
  if(Object.keys(writes).length)await db.ref().update(writes);
  let pushSent=0,pushFailed=0;
  const publicKey=(process.env.VAPID_PUBLIC_KEY||'').trim(),privateKey=(process.env.VAPID_PRIVATE_KEY||'').trim(),subject=(process.env.VAPID_SUBJECT||'').trim();
  if(publicKey&&privateKey&&subject){try{const {sendWebPush,vapidKeysMatch}=await import('./_webpush.js');if(await vapidKeysMatch(publicKey,privateKey)){const subs=(await db.ref(`${ROOT}/pushSubscriptions`).get()).val()||{};const vapid={publicKey,privateKey,subject};for(const [target,devices] of Object.entries(subs)){if(target===uid)continue;for(const [deviceId,sub] of Object.entries(devices||{})){try{await sendWebPush({endpoint:sub.endpoint,keys:sub.keys},JSON.stringify({title:'Nouveau statut MSDN',body:`${status.ownerName} vient de publier un statut.`,url:'/utilisateur/'}),{ttl:3600,vapid});pushSent++;}catch(e){pushFailed++;if(e?.statusCode===404||e?.statusCode===410)await db.ref(`${ROOT}/pushSubscriptions/${target}/${deviceId}`).remove().catch(()=>{});}}}}}catch(e){pushFailed++;}}
  return json({ok:true,statusId:key,notifications:Object.keys(writes).length,pushSent,pushFailed,message:'Statut publié. Les membres ont reçu une notification dans leur espace.'});
 }catch(e){console.error('status-publish',String(e?.message||e).slice(0,180));return json({message:'Publication impossible pour le moment.'},500);}
}
