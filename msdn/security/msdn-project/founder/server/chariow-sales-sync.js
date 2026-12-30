// Synchronisation manuelle des ventes Chariow via API REST (sans Pulse ni webhook).
// Requiert une clé API Chariow avec le scope sales.read. Les ventes sont archivées,
// mais aucun portefeuille membre n'est crédité automatiquement par cette lecture API.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { chariowKey, readSecret } from "./_secret-store.js";
const BASE = "https://api.chariow.com/v1";
const OWNER_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
const json = (data, status=200) => new Response(JSON.stringify(data), {status, headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
function appInstance(){ if(getApps().length) return getApps()[0]; const raw=process.env.FIREBASE_SERVICE_ACCOUNT_JSON, url=process.env.FIREBASE_DATABASE_URL; if(!raw||!url) throw new Error("Firebase serveur non configuré"); return initializeApp({credential:cert(JSON.parse(raw)),databaseURL:url.trim()}); }
async function api(path,key){ const r=await fetch(BASE+path,{headers:{Authorization:"Bearer "+key,Accept:"application/json"},signal:AbortSignal.timeout(10000)}); const d=await r.json().catch(()=>({})); if(!r.ok){const e=new Error(d?.message||("Chariow HTTP "+r.status));e.status=r.status;e.errors=d?.errors;throw e;} return d; }
function extractList(d){ if(Array.isArray(d?.data)) return d.data; if(Array.isArray(d?.data?.data)) return d.data.data; if(Array.isArray(d?.sales)) return d.sales; return []; }
function safeSale(s){
 const id=String(s?.id||s?.reference||s?.sale_id||"").slice(0,140); if(!id) return null;
 const amount=Number(s?.amount?.value??s?.total?.value??s?.amount??s?.total_amount??s?.price?.value);
 const currency=String(s?.currency||s?.amount?.currency||s?.total?.currency||s?.price?.currency||"").slice(0,8);
 // Ne pas conserver ni renvoyer les coordonnées personnelles des acheteurs.
 return {id, reference:String(s?.reference||s?.number||id).slice(0,140), status:String(s?.status||s?.payment_status||"unknown").slice(0,40), amount:Number.isFinite(amount)?amount:null,currency, productName:String(s?.product?.name||s?.product_name||s?.item?.name||"").slice(0,180), createdAt:String(s?.created_at||s?.createdAt||s?.date||"").slice(0,50), syncedAt:Date.now(), source:"chariow_rest_api" };
}
function firebaseSaleKey(id){ return Array.from(new TextEncoder().encode(String(id))).map(b=>b.toString(16).padStart(2,"0")).join(""); }
export default async function handler(req){
 if(req.method!=="POST") return json({ok:false,message:"Méthode non autorisée. Utilise POST."},405);
 try { const app=appInstance(); const auth=req.headers.get("authorization")||""; const token=auth.startsWith("Bearer ")?auth.slice(7):""; if(!token)return json({ok:false,message:"Connexion requise."},401); let user; try{user=await getAuth(app).verifyIdToken(token,true)}catch{return json({ok:false,message:"Session expirée. Reconnecte-toi."},401)}
 const key=(user.uid===OWNER_UID?await chariowKey(app):await readSecret(app,`chariowUsers/${user.uid}`)); if(!key)return json({ok:false,code:"CHARIOW_API_KEY_MISSING",message: user.uid===OWNER_UID ? "Clé API Chariow absente. Ajoute CHARIOW_API_KEY dans les variables Cloudflare." : "Aucune boutique Chariow connectée. Ajoute ta clé dans « Ma boutique Chariow » (Mon profil)."},503);
 const db=getDatabase(app); const all=[]; let cursor=""; let pages=0;
 do { const q=new URLSearchParams({per_page:"100"}); if(cursor)q.set("cursor",cursor); let data; try{data=await api("/sales?"+q.toString(),key)}catch(e){ if(e.status===403)return json({ok:false,code:"CHARIOW_SCOPE_SALES_READ",message:"La clé Chariow doit avoir le droit sales.read."},403); if(e.status===401)return json({ok:false,code:"CHARIOW_API_KEY_INVALID",message:"La clé API Chariow est invalide ou expirée."},401); if(e.status===429)return json({ok:false,code:"CHARIOW_RATE_LIMIT",message:"Limite API atteinte. Réessaie plus tard."},429); throw e; }
 all.push(...extractList(data)); const pg=data?.pagination||data?.data?.pagination||{}; const next=String(pg.next_cursor||""); pages++; if(!pg.has_more_pages||!next||next===cursor)break; cursor=next;
 } while(pages<5);
 const records=all.map(safeSale).filter(Boolean); const archivedAt=Date.now();
 // Un seul PATCH Firebase multi-chemins évite 1 à 2 sous-requêtes par vente.
 // La clé stable dérivée de l'ID rend les synchronisations répétées idempotentes.
 const updates={}; for(const sale of records)updates[`chariowApiSales/${user.uid}/${firebaseSaleKey(sale.id)}`]=sale;
 updates[`chariowApiSync/${user.uid}`]={lastSyncAt:archivedAt,pages,received:records.length,archived:records.length,source:"rest_api"};
 await db.ref("msdn/v3").update(updates);
 return json({ok:true,source:"rest_api",pages,received:records.length,archived:records.length,sales:records.slice(0,50),warning:"Synchronisation en lecture seule : aucun solde ou paiement MSDN n'a été modifié."});
 }catch(e){console.error("chariow-sales-sync",String(e?.message||e).slice(0,180));return json({ok:false,message:"Synchronisation Chariow indisponible. Vérifie les journaux du Worker."},502);}
}
