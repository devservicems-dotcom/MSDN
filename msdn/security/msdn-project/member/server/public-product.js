// Fiche produit publique pour les liens partagés. Seules les données nécessaires à l'achat public sont renvoyées ; aucun secret marchand ni fichier payant.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";

const ROOT="msdn/v3";
const json=(d,status=200,cache="public, max-age=60")=>new Response(JSON.stringify(d),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":cache,"access-control-allow-origin":"*","x-content-type-options":"nosniff"}});
const safeHttps=u=>{try{const x=new URL(String(u||"").trim());return x.protocol==="https:"&&!x.username&&!x.password?x.href:""}catch{return ""}};
function adminApp(){if(getApps().length)return getApps()[0];const raw=process.env.FIREBASE_SERVICE_ACCOUNT_JSON,databaseURL=process.env.FIREBASE_DATABASE_URL;if(!raw||!databaseURL)throw new Error("Configuration Firebase serveur manquante.");return initializeApp({credential:cert(JSON.parse(raw)),databaseURL});}
function expiryMs(v){const n=Number(v||0);return Number.isFinite(n)&&n>0?(n<1e12?n*1000:n):0;}
function verifiedPartner(profile){const p=profile||{},partner=p.partnerPlan||{},plan=String(p.planId||p.planName||"");const modern=String(partner.status||"").toLowerCase()==="active"&&expiryMs(partner.expiresAt)>Date.now();const legacy=p.partnerApproved===true&&expiryMs(p.partnerExpiresAt)>Date.now();return p.banned!==true&&p.status!=="blocked"&&String(p.planStatus||"").toLowerCase()==="active"&&/vip/i.test(plan)&&(p.partnerStatus==="approved"||p.partnerApproved===true)&&(modern||legacy);}
export default async function handler(req){
 if(req.method!=="GET"&&req.method!=="HEAD")return json({message:"Méthode non autorisée."},405,"no-store");
 const id=new URL(req.url).searchParams.get("id")||"";if(!/^[A-Za-z0-9_-]{6,160}$/.test(id))return json({message:"Produit introuvable."},404,"no-store");
 try{
  const db=getDatabase(adminApp());let p=null,isMarketplace=false;
  for(const path of [`${ROOT}/publicMarketplace/${id}`,`${ROOT}/publicConfig/marketplace/${id}`,`${ROOT}/publicConfig/ebooks/${id}`,`${ROOT}/publicEbooks/${id}`]){const value=(await db.ref(path).get()).val();if(value&&typeof value==="object"){p=value;isMarketplace=path.includes("/publicMarketplace/")||path.includes("/publicConfig/marketplace/");break}}
  if(!p||p.active===false||p.status==="removed"||p.status==="hidden"||p.published===false)return json({message:"Produit introuvable ou retiré."},404,"no-store");
  const priceCandidate=p.price,rawPrice=Number(priceCandidate),knownPrice=priceCandidate!==null&&priceCandidate!==undefined&&String(priceCandidate).trim()!==""&&Number.isFinite(rawPrice)&&rawPrice>=0,price=knownPrice?Math.floor(rawPrice):null,isFree=p.isFree===true||price===0,wa=String(p.sellerWhatsapp||p.whatsapp||"").replace(/\D/g,"");
  const ebookKind=String(p.kind||p.type||p.productType||"").toLowerCase().replace(/[\s_-]+/g,"");
  const sellerType=String(p.sellerType||"").toLowerCase(),contentSource=String(p.contentSource||"").toLowerCase();
  const isEbook=ebookKind.includes("ebook")||Boolean(String(p.author||"").trim())||sellerType==="chariow"||contentSource==="chariow";
  const explicitProvider=String(p.paymentProvider||p.payment_provider||p.provider||"").toLowerCase();
  const isChariow=explicitProvider==="chariow"||sellerType==="chariow"||contentSource==="chariow"||!!(p.chariowUrl||p.checkoutUrl);
  const explicitMsdnProvider=explicitProvider==="moneyfusion"?"moneyfusion":(explicitProvider==="komipay"||explicitProvider==="msdn"?"komipay":"");
  const paymentProvider=isChariow?"chariow":(isFree?"free":(explicitMsdnProvider||"komipay"));
  const chariowUrl=!isMarketplace&&paymentProvider==="chariow"?safeHttps(p.chariowUrl||p.checkoutUrl||p.productUrl||p.chariowStoreUrl||p.storeUrl):"";
  const sellerUid=String(p.sellerUid||p.ownerUid||p.uid||"").slice(0,128),apiId=paymentProvider==="chariow"?String(p.apiId||"").slice(0,100):"";
  let sellerVerified=false;
  if(sellerUid&&/^[A-Za-z0-9_-]{6,128}$/.test(sellerUid)){try{const seller=(await db.ref(`${ROOT}/users/${sellerUid}`).get()).val();sellerVerified=verifiedPartner(seller)}catch{sellerVerified=false}}
  return json({
   id,title:String(p.title||p.name||"Produit MSDN").slice(0,140),description:String(p.description||"").slice(0,800),price,priceLabel:String(p.priceLabel|| (price===null?(paymentProvider==="chariow"?"Voir sur Chariow":"Prix à confirmer"):price.toLocaleString("fr-FR")+" FCFA")).slice(0,60),isFree,currency:"FCFA",category:String(p.category||"").slice(0,60),image:safeHttps(p.image||p.imageUrl||p.cover),sellerName:String(p.sellerName||"Vendeur MSDN").slice(0,120),sellerWhatsapp:wa.length>=8?wa.slice(0,15):"",kind:String(p.kind||p.type||(isEbook?"ebook":"produit")).slice(0,30),author:String(p.author||"").slice(0,120),
   fileUrl:isFree&&String(p.accessLevel||"public").toLowerCase()!=="vip"?safeHttps(p.fileUrl||p.downloadUrl):"",accessLevel:String(p.accessLevel||"public").slice(0,20),paymentProvider,chariowUrl,chariowStoreUrl:!isMarketplace&&paymentProvider==="chariow"?safeHttps(p.chariowStoreUrl||p.storeUrl):"",isEbook,isMarketplace,
   // Identifiants strictement nécessaires à l'API Chariow. Aucun token marchand n'est exposé.
   apiId,sellerUid,buyable:!isMarketplace&&(paymentProvider==="chariow"?p.buyable!==false:((paymentProvider==="komipay"||paymentProvider==="moneyfusion")&&Boolean(sellerUid)&&p.buyable!==false)),sellerVerified
  });
 }catch(e){console.error("public-product",String(e?.message||e).slice(0,200));return json({message:"Produit indisponible pour le moment."},503,"no-store");}
}
