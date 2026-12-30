// Lance un achat Chariow pour le membre connecté et renvoie la page de paiement sécurisée Chariow.
// Variable Cloudflare requise : CHARIOW_API_KEY. Doc : chariow.dev → Initiate Checkout (POST /v1/checkout).
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { chariowKey } from "./_secret-store.js";
const env=(p,n)=>process.env[p+n];
const BASE="https://api.chariow.com/v1";
const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
function adminApp(){if(getApps().length)return getApps()[0];const raw=env("FIREBASE_","SERVICE_ACCOUNT_JSON");if(!raw)throw new Error("Server Firebase non configuré");let sa;try{sa=JSON.parse(raw)}catch{throw new Error("Service account Firebase invalide")}return initializeApp({credential:cert(sa),databaseURL:env("FIREBASE_","DATABASE_URL")})}
const https=u=>/^https:\/\//i.test(String(u||""))?String(u):"";
const clean=(v,n)=>String(v||"").replace(/[\u0000-\u001f<>]/g,"").trim().slice(0,n);
const hits=new Map();
function throttle(uid){const now=Date.now(),a=(hits.get(uid)||[]).filter(t=>now-t<3600000);if(a.length&&now-a[a.length-1]<6000)return "Patiente quelques secondes avant de réessayer.";if(a.length>=20)return "Trop de tentatives. Réessaie dans une heure.";a.push(now);hits.set(uid,a);return ""}
async function storefrontUrl(key,slug){try{const r=await fetch(BASE+"/store",{headers:{Authorization:"Bearer "+key,Accept:"application/json"},signal:AbortSignal.timeout(5000)});const d=await r.json().catch(()=>({}));const su=https(d?.data?.url);return su&&slug?su.replace(/\/+$/,"")+"/"+encodeURIComponent(slug):su}catch{return ""}}
export default async function handler(req){
  try{
    if(req.method!=="POST")return json({message:"Méthode non autorisée."},405);
    const app=adminApp(),h=req.headers.get("authorization")||"",t=h.startsWith("Bearer ")?h.slice(7):"";
    if(!t)return json({message:"Connexion requise."},401);
    let u;try{u=await getAuth(app).verifyIdToken(t,true)}catch{return json({message:"Session expirée : reconnecte-toi puis réessaie.",code:"SESSION_EXPIREE"},401)}
    const key=await chariowKey(app);
    if(!key)return json({message:"Boutique Chariow non connectée.",code:"CHARIOW_ENV_MANQUANTE"},503);
    let b;try{b=await req.json()}catch{return json({message:"Requête invalide."},400)}
    const productId=clean(b.productId,100),slug=clean(b.slug,120);
    if(!/^[A-Za-z0-9_-]{2,100}$/.test(productId))return json({message:"Produit invalide."},400);
    const email=clean(u.email,255);
    if(!email)return json({message:"Ton compte n'a pas d'adresse e-mail."},400);
    const first=clean(b.firstName,50),last=clean(b.lastName,50),num=String(b.phone||"").replace(/\D/g,"").slice(0,20),cc=String(b.countryCode||"").toUpperCase();
    if(!first||!last)return json({message:"Indique ton prénom et ton nom."},400);
    if(num.length<6)return json({message:"Indique un numéro de téléphone valide (sans l'indicatif)."},400);
    if(!/^[A-Z]{2}$/.test(cc))return json({message:"Choisis ton pays."},400);
    const th=throttle(u.uid);if(th)return json({message:th},429);
    const payload={product_id:productId,email,first_name:first,last_name:last,phone:{number:num,country_code:cc},redirect_url:new URL(req.url).origin+"/utilisateur/?achat=ok",custom_metadata:{app_uid:String(u.uid).slice(0,100),source:"ms_digital_app"}};
    const ip=req.headers.get("x-nf-client-connection-ip")||"";if(ip)payload.customer_ip=ip;
    const r=await fetch(BASE+"/checkout",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
    const d=await r.json().catch(()=>({}));
    if(r.ok){
      const x=d?.data||{},step=String(x.step||"");
      if(step==="payment"){const url=https(x?.payment?.checkout_url);if(!url)return json({message:"Chariow n'a pas renvoyé de page de paiement.",code:"CHARIOW_SANS_URL"},502);return json({ok:true,step:"payment",checkoutUrl:url})}
      if(step==="completed"){const files=(x?.purchase?.post_purchase?.files||[]).map(f=>({name:clean(f?.name,120)||"Télécharger",url:https(f?.download_url)})).filter(f=>f.url);return json({ok:true,step:"completed",files})}
      if(step==="already_purchased")return json({ok:true,step:"already_purchased",message:clean(x.message,300)});
      return json({message:"Réponse Chariow inattendue.",code:"CHARIOW_ETAPE_"+step.slice(0,20)},502);
    }
    const msg=String(d?.message||"");
    if(r.status===422&&/not supported|pay-what-you-want|service and coaching/i.test(msg)){const url=await storefrontUrl(key,slug||productId);if(url)return json({ok:true,step:"storefront",url})}
    if(r.status===404)return json({message:"Ce produit n'est plus disponible sur Chariow.",code:"CHARIOW_404"},404);
    if(r.status===422){const first422=d?.errors&&typeof d.errors==="object"?Object.values(d.errors).flat()[0]:"";return json({message:String(first422||msg||"Informations refusées par Chariow.").slice(0,200),code:"CHARIOW_422"},422)}
    console.error("chariow-checkout",r.status,msg);
    return json({message:"Paiement momentanément indisponible. Réessaie ou ouvre la boutique Chariow.",code:"CHARIOW_HTTP_"+r.status},502);
  }catch(e){
    console.error("chariow-checkout",e?.message||e);
    return json({message:"Paiement momentanément indisponible. Réessaie dans un instant.",code:String(e?.code||"ERREUR_SERVEUR").slice(0,60)},502);
  }
}
