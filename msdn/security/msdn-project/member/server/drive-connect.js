// Google Drive OAuth : jetons chiffrés côté serveur, autorisation Drive limitée au périmètre drive.file.
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from './_cloudflare-database.js';
const ROOT='msdn/v3', REDIRECT_DEFAULT='https://msdn-membres.msdigitalnetwork.workers.dev/fn/drive-connect';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
function env(name){return String(process.env[name]||'').trim()}
function app(){if(getApps().length)return getApps()[0];const raw=env('FIREBASE_SERVICE_ACCOUNT_JSON'),databaseURL=env('FIREBASE_DATABASE_URL');if(!raw||!databaseURL)throw new Error('Firebase serveur non configuré');return initializeApp({credential:cert(JSON.parse(raw)),databaseURL})}
function base64(bytes){let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'')}
function unbase64(s){const v=String(s||'').replace(/-/g,'+').replace(/_/g,'/');const b=atob(v+'='.repeat((4-v.length%4)%4));return Uint8Array.from(b,c=>c.charCodeAt(0))}
async function aesKey(){const secret=env('SETTINGS_ENCRYPTION_KEY');if(secret.length<32)throw new Error('SETTINGS_ENCRYPTION_KEY doit contenir au moins 32 caractères');const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret));return crypto.subtle.importKey('raw',digest,{name:'AES-GCM'},false,['encrypt','decrypt'])}
async function encrypt(value){const key=await aesKey(),iv=crypto.getRandomValues(new Uint8Array(12)),data=new TextEncoder().encode(JSON.stringify(value)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,data);return {v:1,iv:base64(iv),data:base64(new Uint8Array(cipher)),updatedAt:Date.now()}}
async function decrypt(record){if(!record?.iv||!record?.data)throw new Error('Jeton Drive chiffré absent');const key=await aesKey(),plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unbase64(record.iv)},key,unbase64(record.data));return JSON.parse(new TextDecoder().decode(plain))}
function redirectUri(){return env('GOOGLE_DRIVE_REDIRECT_URI')||REDIRECT_DEFAULT}
async function bearerUser(req){const h=req.headers.get('authorization')||'',token=h.startsWith('Bearer ')?h.slice(7):'';if(!token)throw Object.assign(new Error('Connexion requise.'),{status:401});const u=await getAuth(app()).verifyIdToken(token,true);if(u.email_verified!==true)throw Object.assign(new Error('Vérifie ton adresse e-mail.'),{status:403});const db=getDatabase(app()),profile=(await db.ref(`${ROOT}/users/${u.uid}`).get()).val()||{};if(profile.banned===true||profile.status==='blocked')throw Object.assign(new Error('Compte bloqué.'),{status:403});return {u,db,profile}}
async function tokensFor(db,uid){const snap=await db.ref(`${ROOT}/driveTokens/${uid}`).get();if(!snap.exists())throw Object.assign(new Error('Connecte d’abord ton compte Google Drive.'),{status:409,code:'DRIVE_NOT_CONNECTED'});const token=await decrypt(snap.val());if(Number(token.expiresAt)>Date.now()+60000)return token;if(!token.refreshToken)throw Object.assign(new Error('Autorisation Drive expirée. Reconnecte Google Drive.'),{status:401});const body=new URLSearchParams({client_id:env('GOOGLE_DRIVE_CLIENT_ID'),client_secret:env('GOOGLE_DRIVE_CLIENT_SECRET'),refresh_token:token.refreshToken,grant_type:'refresh_token'});const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body});const d=await r.json().catch(()=>({}));if(!r.ok||!d.access_token)throw Object.assign(new Error('Impossible de renouveler l’autorisation Google Drive.'),{status:502});const next={...token,accessToken:d.access_token,expiresAt:Date.now()+Math.max(60,Number(d.expires_in)||3600)*1000};await db.ref(`${ROOT}/driveTokens/${uid}`).set(await encrypt(next));return next}
export default async function handler(req){
 try{
  if(req.method==='GET'&&new URL(req.url).searchParams.has('code')){
   const url=new URL(req.url),code=String(url.searchParams.get('code')||''),state=String(url.searchParams.get('state')||''),db=getDatabase(app());
   if(url.searchParams.has('error'))return Response.redirect('https://msdn-membres.msdigitalnetwork.workers.dev/utilisateur/?drive=denied',302);
   if(!/^[A-Za-z0-9_-]{30,80}$/.test(state)||!code)return json({ok:false,message:'Retour OAuth invalide.'},400);
   const stateRef=db.ref(`${ROOT}/driveOAuthStates/${state}`),stateSnap=await stateRef.get(),stateData=stateSnap.val();if(!stateData||Number(stateData.expiresAt)<Date.now())return json({ok:false,message:'Autorisation expirée. Relance la connexion Google Drive.'},400);await stateRef.remove();
   const form=new URLSearchParams({code,client_id:env('GOOGLE_DRIVE_CLIENT_ID'),client_secret:env('GOOGLE_DRIVE_CLIENT_SECRET'),redirect_uri:redirectUri(),grant_type:'authorization_code'});
   const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:form});const data=await response.json().catch(()=>({}));if(!response.ok||!data.access_token)throw new Error('Google n’a pas fourni de jeton Drive valide.');
   const oldSnap=await db.ref(`${ROOT}/driveTokens/${stateData.uid}`).get(),old=oldSnap.exists()?await decrypt(oldSnap.val()):{};
   const value={accessToken:data.access_token,refreshToken:data.refresh_token||old.refreshToken||'',expiresAt:Date.now()+Math.max(60,Number(data.expires_in)||3600)*1000,scope:String(data.scope||old.scope||''),connectedAt:old.connectedAt||Date.now(),updatedAt:Date.now()};
   if(!value.refreshToken)throw new Error('Google n’a pas renvoyé de jeton de renouvellement. Déconnecte l’application MSDN dans ton compte Google puis réessaie.');
   await db.ref(`${ROOT}/driveTokens/${stateData.uid}`).set(await encrypt(value));
   await db.ref(`${ROOT}/users/${stateData.uid}/integrations/googleDrive`).set({connected:true,connectedAt:value.connectedAt,updatedAt:Date.now(),scope:'drive.file'});
   return Response.redirect('https://msdn-membres.msdigitalnetwork.workers.dev/utilisateur/?drive=connected',302);
  }
  if(req.method!=='POST')return json({ok:false,message:'Méthode non autorisée.'},405);
  const {u,db}=await bearerUser(req),body=await req.json().catch(()=>({})),action=String(body.action||'status');
  if(action==='start'){
   if(!env('GOOGLE_DRIVE_CLIENT_ID')||!env('GOOGLE_DRIVE_CLIENT_SECRET'))return json({ok:false,code:'DRIVE_ENV_MISSING',message:'Ajoute GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET et SETTINGS_ENCRYPTION_KEY dans le Worker Membres.'},503);
   await aesKey();const bytes=crypto.getRandomValues(new Uint8Array(24)),state=base64(bytes),stateRef=db.ref(`${ROOT}/driveOAuthStates/${state}`);await stateRef.set({uid:u.uid,expiresAt:Date.now()+10*60*1000});
   const auth=new URL('https://accounts.google.com/o/oauth2/v2/auth');auth.searchParams.set('client_id',env('GOOGLE_DRIVE_CLIENT_ID'));auth.searchParams.set('redirect_uri',redirectUri());auth.searchParams.set('response_type','code');auth.searchParams.set('scope','openid email https://www.googleapis.com/auth/drive.file');auth.searchParams.set('access_type','offline');auth.searchParams.set('prompt','consent');auth.searchParams.set('state',state);return json({ok:true,url:auth.toString(),redirectUri:redirectUri()});
  }
  if(action==='status'){const snap=await db.ref(`${ROOT}/users/${u.uid}/integrations/googleDrive`).get();return json({ok:true,connected:snap.val()?.connected===true});}
  const token=await tokensFor(db,u.uid),headers={Authorization:`Bearer ${token.accessToken}`};
  if(action==='list'){
   const url=new URL('https://www.googleapis.com/drive/v3/files');url.searchParams.set('q',"trashed=false");url.searchParams.set('pageSize','50');url.searchParams.set('orderBy','modifiedTime desc');url.searchParams.set('fields','files(id,name,mimeType,modifiedTime,webViewLink),nextPageToken');
   const r=await fetch(url,{headers});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error('Lecture de Google Drive impossible.');return json({ok:true,files:d.files||[]});
  }
  if(action==='saveText'){
   const name=String(body.name||'Document MSDN').replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').trim().slice(0,120)||'Document MSDN',content=String(body.content||'').slice(0,500000);if(!content)return json({ok:false,message:'Le document est vide.'},400);
   const boundary='msdn_'+crypto.randomUUID().replace(/-/g,''),meta=JSON.stringify({name,mimeType:'text/plain'}),bodyText=`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
   const r=await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',{method:'POST',headers:{...headers,'Content-Type':`multipart/related; boundary=${boundary}`},body:bodyText});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error('Enregistrement Google Drive impossible.');return json({ok:true,file:d,message:'Document enregistré dans Google Drive.'},201);
  }
  if(action==='read'){
   const id=String(body.fileId||'');if(!/^[A-Za-z0-9_-]{5,200}$/.test(id))return json({ok:false,message:'Identifiant de fichier invalide.'},400);const r=await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,{headers});if(!r.ok)throw new Error('Lecture du fichier refusée ou impossible.');const content=await r.text();if(content.length>500000)return json({ok:false,message:'Ce fichier dépasse la limite de lecture texte (500 Ko).'},413);return json({ok:true,fileId:id,content});
  }
  return json({ok:false,message:'Action Drive inconnue.'},400);
 }catch(error){const status=Number(error?.status)||500;return json({ok:false,code:error?.code||'DRIVE_ERROR',message:String(error?.message||'Google Drive indisponible.').slice(0,240)},status)}
}
