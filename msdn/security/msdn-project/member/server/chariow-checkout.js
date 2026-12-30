// Checkout Chariow pour les produits synchronisés : membre connecté dans l'app
// ou acheteur invité depuis une fiche produit partagée. Le secret reste côté serveur.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { chariowKey, readSecret } from "./_secret-store.js";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
import { safeChariowCheckoutUrl } from "./_chariow-checkout-url.js";
const ROOT = "msdn/v3";
const env=(p,n)=>process.env[p+n];
const BASE="https://api.chariow.com/v1";
const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
function adminApp(){if(getApps().length)return getApps()[0];const raw=env("FIREBASE_","SERVICE_ACCOUNT_JSON");if(!raw)throw new Error("Server Firebase non configuré");let sa;try{sa=JSON.parse(raw)}catch{throw new Error("Service account Firebase invalide")}return initializeApp({credential:cert(sa),databaseURL:env("FIREBASE_","DATABASE_URL")})}
const clean=(v,n)=>String(v||"").replace(/[\u0000-\u001f<>]/g,"").trim().slice(0,n);
function safeHttpsUrl(value){try{const u=new URL(String(value||""));return u.protocol==="https:"&&!u.username&&!u.password?u.href:""}catch{return ""}}
function safeChariowRedirect(value,catalog){const url=safeHttpsUrl(value);if(!url)return "";try{const u=new URL(url),allowed=u.hostname==="chariow.com"||u.hostname.endsWith(".chariow.com");const trusted=[catalog?.chariowStoreUrl,catalog?.chariowUrl].some(raw=>{try{return new URL(String(raw||"")).hostname===u.hostname}catch{return false}});return allowed||trusted?u.href:""}catch{return ""}}
const hits=new Map();
function guestThrottle(key){const now=Date.now(),a=(hits.get(key)||[]).filter(t=>now-t<3600000);if(a.length&&now-a[a.length-1]<10000)return "Patiente quelques secondes avant de réessayer.";if(a.length>=8)return "Trop de tentatives. Réessaie dans une heure.";a.push(now);hits.set(key,a);return ""}
async function privacyKey(value){const bytes=new TextEncoder().encode(String(value||"unknown")),digest=await crypto.subtle.digest("SHA-256",bytes);return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("")}
async function storefrontUrl(key,catalog){try{const r=await fetch(BASE+"/store",{headers:{Authorization:"Bearer "+key,Accept:"application/json"},signal:AbortSignal.timeout(5000)});const d=await r.json().catch(()=>({}));return safeChariowRedirect(d?.data?.url,catalog)}catch{return ""}}
export default async function handler(req){
 let referenceForRecovery="";
 try{
  if(req.method!=="POST")return json({message:"Méthode non autorisée."},405);
  const app=adminApp(),db=getDatabase(app),header=req.headers.get("authorization")||"",token=header.startsWith("Bearer ")?header.slice(7):"";
  let user=null;
  if(token){try{user=await getAuth(app).verifyIdToken(token,true)}catch{return json({message:"Session expirée : reconnecte-toi puis réessaie.",code:"SESSION_EXPIREE"},401)}if(user.email_verified!==true)return json({message:"Vérifie ton adresse e-mail avant de payer."},403)}
  let b;try{b=await req.json()}catch{return json({message:"Requête invalide."},400)}
  const productId=clean(b.productId,100),sellerUid=clean(b.sellerUid,128),first=clean(b.firstName,50),last=clean(b.lastName,50),num=String(b.phone||"").replace(/\D/g,"").slice(0,20),cc=String(b.countryCode||"").toUpperCase();
  if(!/^[A-Za-z0-9_-]{2,100}$/.test(productId)||!/^[A-Za-z0-9_-]{6,128}$/.test(sellerUid))return json({message:"Produit invalide."},400);
  if(!first||!last)return json({message:"Indique ton prénom et ton nom."},400);
  if(num.length<6)return json({message:"Indique un numéro de téléphone valide (sans l'indicatif)."},400);
  if(!/^[A-Z]{2}$/.test(cc))return json({message:"Choisis ton pays."},400);
  const email=clean(user?.email||b.email,255).toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({message:"Indique une adresse e-mail valide."},400);
  const catalogId="ch_"+sellerUid.replace(/[^A-Za-z0-9_-]/g,"_")+"_"+productId.replace(/[^A-Za-z0-9_-]/g,"_");
  const catalog=(await db.ref(ROOT+"/publicEbooks/"+catalogId).get()).val();
  if(!catalog||catalog.sellerUid!==sellerUid||String(catalog.apiId)!==productId||catalog.published!==true||catalog.active===false||catalog.status!=="published"||String(catalog.paymentProvider||"chariow").toLowerCase()!=="chariow")return json({message:"Ce produit n'est plus disponible dans la bibliothèque MSDN."},404);
  if(user&&user.uid===sellerUid)return json({message:"Tu ne peux pas acheter ton propre produit avec ce compte."},403);
  const personalKey=await readSecret(app,`chariowUsers/${sellerUid}`),key=personalKey||(sellerUid==="8hq8VLvE3VXVPNANM6kyuWmw4k43"?await chariowKey(app):"");
  if(!key)return json({message:"Le vendeur n'a pas connecté sa boutique Chariow.",code:"CHARIOW_VENDEUR_NON_CONNECTE"},503);
  if(user){const limit=await hitRateLimit(db,"chariowCheckout",user.uid,{limit:15,windowMs:3600000});if(!limit.allowed)return json({message:"Trop de demandes. Réessaie plus tard."},429)}
  else {const ip=String(req.headers.get("cf-connecting-ip")||req.headers.get("x-nf-client-connection-ip")||"unknown").slice(0,80);const th=guestThrottle(ip);if(th)return json({message:th},429);const rate=await hitRateLimit(db,"chariowGuestCheckout",await privacyKey(ip),{limit:8,windowMs:3600000});if(!rate.allowed)return json({message:"Trop de tentatives d’achat depuis cette connexion. Réessaie plus tard."},429)}
  const bytes=crypto.getRandomValues(new Uint8Array(16)),suffix=[...bytes].map(x=>x.toString(16).padStart(2,"0")).join("").toUpperCase();
  const reference=`MSDN-CHW-${Date.now()}-${suffix}`;
  referenceForRecovery=reference;
  const origin=new URL(req.url).origin;
  const returnTo=`/produit/?id=${encodeURIComponent(catalogId)}&reference=${encodeURIComponent(reference)}&provider=chariow&achat=return`;
  await db.ref(`${ROOT}/chariowGuestOrders/${reference}`).set({reference,catalogId,productId,sellerUid,email,firstName:first,lastName:last,phone:num,countryCode:cc,source:user?"member_app":"public_product",userUid:user?.uid||"",status:"pending",createdAt:Date.now(),updatedAt:Date.now()});
  const payload={product_id:productId,email,first_name:first,last_name:last,phone:{number:num,country_code:cc},redirect_url:origin+returnTo,custom_metadata:{...(user?{app_uid:String(user.uid).slice(0,100)}:{}),msdn_order_ref:reference,source:user?"ms_digital_app":"msdn_shared_product"}};
  const ip=req.headers.get("cf-connecting-ip");if(ip)payload.customer_ip=ip;
  const r=await fetch(BASE+"/checkout",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
  const d=await r.json().catch(()=>({}));
  if(r.ok){const x=d?.data||{},step=String(x.step||"");
   if(step==="payment"){
    const url=safeChariowCheckoutUrl(x?.payment?.checkout_url);
    if(url){
     const saleId=String(x?.purchase?.id||"").trim();
     if(/^[A-Za-z0-9_-]{4,120}$/.test(saleId))try{await db.ref(`${ROOT}/chariowGuestOrders/${reference}`).update({chariowSaleId:saleId,updatedAt:Date.now()})}catch(e){console.warn("chariow-checkout-sale-id",String(e?.message||e).slice(0,120))}
     return json({ok:true,step:"payment",checkoutUrl:url,reference,provider:"chariow"});
    }
    // Certaines fiches Chariow ne retournent pas de checkout direct : bascule vers une boutique vérifiée,
    // sans inventer d'URL ni annoncer que le paiement a été lancé.
    const fallback=safeChariowRedirect(catalog?.chariowUrl||catalog?.productUrl||catalog?.chariowStoreUrl)||await storefrontUrl(key,catalog);
    if(fallback)return json({ok:true,step:"storefront",url:fallback,reference,provider:"chariow",message:"Chariow n'a pas fourni de lien de paiement direct. Termine l'achat sur la boutique officielle du vendeur ; MSDN pourra vérifier le retour à l'aide de cette référence."});
    return json({message:"Chariow n'a pas renvoyé de lien de paiement ni de boutique vérifiable. Aucun paiement n'a été lancé.",code:"CHARIOW_SANS_URL"},502);
  }
   if(step==="completed"||step==="already_purchased"){const files=(x?.purchase?.post_purchase?.files||[]).map(f=>({name:clean(f?.name,120)||"Télécharger",url:safeHttpsUrl(f?.download_url)})).filter(f=>f.url);await db.ref(`${ROOT}/chariowGuestOrders/${reference}`).update({status:"paid",providerSaleId:String(x?.purchase?.id||x?.sale?.id||"").slice(0,100),confirmedAt:Date.now(),updatedAt:Date.now()});return json({ok:true,step,reference,provider:"chariow",files,message:clean(x.message,300)||(step==="completed"?"Achat confirmé par Chariow.":"Cet achat a déjà été effectué.")})}
   return json({message:"Réponse Chariow inattendue.",code:"CHARIOW_ETAPE_"+step.slice(0,20)},502);
  }
  const msg=String(d?.message||"");
  if(r.status===422&&/not supported|pay-what-you-want|service and coaching/i.test(msg)){const url=safeChariowRedirect(catalog?.chariowUrl||catalog?.productUrl||catalog?.chariowStoreUrl,catalog)||await storefrontUrl(key,catalog);if(url)return json({ok:true,step:"storefront",url,reference,provider:"chariow",message:"Ce type de produit se règle depuis la boutique Chariow du vendeur. MSDN conservera cette référence pour vérifier le retour."})}
  if(r.status===404)return json({message:"Ce produit n'est plus disponible sur Chariow.",code:"CHARIOW_404"},404);
  if(r.status===422){const detail=d?.errors&&typeof d.errors==="object"?Object.values(d.errors).flat()[0]:"";return json({message:String(detail||msg||"Informations refusées par Chariow.").slice(0,200),code:"CHARIOW_422"},422)}
  if(r.status>=500)return json({ok:true,step:"pending",status:"pending",reference,provider:"chariow",manualReviewRequired:true,message:"Chariow a renvoyé une erreur serveur après l'enregistrement de la commande. Vérifie cette référence avant toute nouvelle tentative ; ne repaie pas."},202);
  if(r.status===401)return json({message:"La clé API Chariow du vendeur est invalide ou expirée. Le vendeur doit la reconnecter dans « Ma boutique Chariow ».",code:"CHARIOW_API_KEY_INVALID",reference,provider:"chariow"},502);
  if(r.status===403)return json({message:"Droits API insuffisants : la clé Chariow du vendeur doit inclure checkout.write pour démarrer le paiement. Active aussi sales.read pour que MSDN puisse confirmer automatiquement les ventes.",code:"CHARIOW_SCOPE_CHECKOUT_WRITE",reference,provider:"chariow"},403);
  if(r.status===429)return json({message:"Chariow limite temporairement les nouveaux checkouts. Attends une minute puis réessaie avec cette référence.",code:"CHARIOW_RATE_LIMIT",reference,provider:"chariow"},429);
  console.error("chariow-checkout",r.status,msg);return json({message:"Paiement momentanément indisponible. Réessaie ou ouvre la boutique Chariow.",code:"CHARIOW_HTTP_"+r.status,reference,provider:"chariow"},502);
 }catch(e){
  console.error("chariow-checkout",e?.message||e);
  if(referenceForRecovery)return json({ok:true,step:"pending",status:"pending",reference:referenceForRecovery,provider:"chariow",manualReviewRequired:true,message:"La réponse de Chariow n'a pas pu être récupérée. La commande et sa référence sont conservées pour vérification. Ne repaie pas et vérifie le statut sur cette fiche."},202);
  return json({message:"Paiement momentanément indisponible. Réessaie dans un instant.",code:String(e?.code||"ERREUR_SERVEUR").slice(0,60)},502)
 }
}
