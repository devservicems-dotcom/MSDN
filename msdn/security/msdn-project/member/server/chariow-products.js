// Lit les produits de TA boutique Chariow (clé API côté serveur uniquement) et les renvoie aux membres connectés.
// Variable Cloudflare requise : CHARIOW_API_KEY (clé sk_live_... créée sur app.chariow.com/settings/api)
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { chariowKey } from "./_secret-store.js";
const env=(p,n)=>process.env[p+n];
const ADMIN_UID="8hq8VLvE3VXVPNANM6kyuWmw4k43";
const BASE="https://api.chariow.com/v1";
const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
function adminApp(){if(getApps().length)return getApps()[0];const raw=env("FIREBASE_","SERVICE_ACCOUNT_JSON");if(!raw)throw new Error("Server Firebase non configuré");let sa;try{sa=JSON.parse(raw)}catch{throw new Error("Service account Firebase invalide")}return initializeApp({credential:cert(sa),databaseURL:env("FIREBASE_","DATABASE_URL")})}
const pick=(o,...keys)=>{for(const k of keys){const v=k.split(".").reduce((a,b)=>a==null?undefined:a[b],o);if(v!==undefined&&v!==null&&v!==""&&typeof v!=="object")return v}return""};
const https=u=>/^https:\/\//i.test(String(u||""))?String(u):"";
const TYPES={downloadable:"E-book / fichier",course:"Formation",license:"Licence",service:"Service",bundle:"Pack",coaching:"Coaching"};
const CATS={creative_arts:"Arts créatifs",technology:"Technologie",business_and_finance:"Business et finance",personal_development:"Développement personnel",education_and_learning:"Éducation et formation",entertainment:"Divertissement",health_and_wellness:"Santé et bien-être",literature_and_publishing:"Littérature et édition",media_and_communication:"Médias et communication",miscellaneous:"Autres"};
const decode=t=>t.replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&quot;/gi,'"').replace(/&#0?39;|&apos;/gi,"'").replace(/&#(\d+);/g,(m,n)=>String.fromCharCode(+n));
// Transforme la description (HTML ou texte) en texte lisible avec retours à la ligne.
function htmlToText(h){let t=String(h||"");t=t.replace(/<\s*br\s*\/?>/gi,"\n").replace(/<\/\s*(p|div|h[1-6]|ul|ol|blockquote)\s*>/gi,"\n\n").replace(/<\s*li[^>]*>/gi,"• ").replace(/<\/\s*li\s*>/gi,"\n").replace(/<[^>]*>/g,"");return decode(t).replace(/\r/g,"").replace(/[ \t]+\n/g,"\n").replace(/\n{3,}/g,"\n\n").trim()}
const money=(o,fallback)=>{if(!o||typeof o!=="object")return fallback||"";const v=Number(o.value),c=String(o.currency||"").toUpperCase();if(Number.isFinite(v)&&(c==="XOF"||c==="XAF"))return v.toLocaleString("fr-FR")+" FCFA";return String(o.formatted||fallback||"")};
// Forme exacte documentée sur chariow.dev (List Products).
// Aucun lien produit ne doit être fabriqué à partir du slug : utiliser uniquement un lien explicitement renvoyé par Chariow.
function norm(p,storeUrl){
  const slug=String(p?.slug||""),id=String(p?.id||slug);
  const title=String(p?.name||"").slice(0,120);
  const pr=p?.pricing||{},cur=pr.current_price||pr.effective||pr.price||{};
  const free=p?.is_free===true||pr.type==="free";
  const wyw=pr.type==="what_you_want";
  const price=free?0:(Number(cur.value)||0);
  const currency=String(cur.currency||"").slice(0,6);
  const priceLabel=free?"Gratuit":wyw?"Prix libre":money(cur).slice(0,30);
  let oldPriceLabel="";if(!free&&!wyw&&pr.sale_price&&pr.price&&Number(pr.price.value)>Number(cur.value))oldPriceLabel=money(pr.price).slice(0,30);
  const cover=https(p?.pictures?.cover),thumbnail=https(p?.pictures?.thumbnail);
  // Aucun permalink individuel n'est garanti par l'API : conserver uniquement un lien renvoyé explicitement.
  const url=https(p?.url||p?.public_url||p?.product_url||p?.checkout_url||p?.links?.public||p?.seo?.url);
  const status=String(p?.status||"published").toLowerCase();
  const hidden=status!=="published";
  const type=String(p?.type||"");
  const category=String(CATS[p?.category?.value]||TYPES[type]||p?.category?.label||"Produit numérique").slice(0,60);
  const buyable=!wyw&&! ["service","coaching"].includes(type);
  return {id,slug,title,price,priceLabel,oldPriceLabel,currency,isFree:free,buyable,image:cover||thumbnail,thumbnail:thumbnail&&thumbnail!==(cover||thumbnail)?thumbnail:"",url,storeUrl,description:htmlToText(p?.description).slice(0,3000),category,type,hidden};
}
async function api(path,key){
  const r=await fetch(BASE+path,{headers:{Authorization:"Bearer "+key,Accept:"application/json"},signal:AbortSignal.timeout(7000)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(d?.message||"Chariow HTTP "+r.status);e.code="CHARIOW_HTTP_"+r.status;throw e}
  return d;
}
let memo={t:0,list:null,raw:null,storeRaw:null};
export default async function handler(req){
  try{
    if(req.method!=="GET")return json({message:"Méthode non autorisée."},405);
    const app=adminApp(),h=req.headers.get("authorization")||"",t=h.startsWith("Bearer ")?h.slice(7):"";
    if(!t)return json({message:"Connexion requise."},401);
    let u;try{u=await getAuth(app).verifyIdToken(t,true)}catch{return json({message:"Session expirée : reconnecte-toi puis réessaie.",code:"SESSION_EXPIREE"},401)}
    const key=await chariowKey(app);
    if(!key)return json({message:"Boutique Chariow non connectée.",code:"CHARIOW_ENV_MANQUANTE"},503);
    if(!memo.list||Date.now()-memo.t>120000){
      let storeUrl="",storeRaw=null;
      try{const s=await api("/store",key);storeRaw=s?.data||s;const su=pick(storeRaw,"url");storeUrl=https(su)||(su?"https://"+String(su).replace(/^\/+/,""):"")}catch(e){console.error("store",e?.message)}
      const all=[];let cursor="";
      for(let i=0;i<5;i++){
        const d=await api("/products?per_page=50"+(cursor?"&cursor="+encodeURIComponent(cursor):""),key);
        const box=d?.data,arr=Array.isArray(box)?box:Array.isArray(box?.data)?box.data:[];
        all.push(...arr);
        const pg=box?.pagination||d?.pagination;if(pg?.has_more&&pg?.next_cursor)cursor=pg.next_cursor;else break;
      }
      memo={t:Date.now(),list:all.map(p=>norm(p,storeUrl)).filter(p=>p.id&&p.title&&!p.hidden),raw:all[0]||null,storeRaw};
    }
    const out={ok:true,products:memo.list.map(({hidden,...p})=>p)};
    // Diagnostic réservé au Fondateur : ajoute ?debug=1 pour voir la forme brute renvoyée par Chariow.
    if(u.uid===ADMIN_UID&&new URL(req.url).searchParams.get("debug")==="1"){out.debug={firstProductRaw:memo.raw,storeRaw:memo.storeRaw,count:memo.list.length}}
    return json(out);
  }catch(e){
    console.error("chariow-products",e?.message||e);
    return json({message:"Impossible de lire la boutique Chariow pour le moment.",code:String(e?.code||"ERREUR_SERVEUR").slice(0,60)},502);
  }
}
