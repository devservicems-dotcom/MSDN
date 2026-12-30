import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from './_cloudflare-database.js';
import { hitRateLimit } from './_ratelimit.js';
import { FOUNDER_UID } from './_withdrawal.js';
import { hasPermission } from './founder/policy.mjs';
import { financialTotals, committedAmount, availableBudget, personalWorkTotals, workAmount, workPercent } from './work-earnings-core.mjs';

const ROOT = 'msdn/v3/workEarn';
const CATALOG = [
  ['app-development','Développement d’applications',['apps.manage','msdn.content.manage']],
  ['training-creation','Création de formations',['msdn.trainings.manage']],
  ['tutorial-creation','Création de tutoriels',['msdn.videos.manage']],
  ['ebook-writing','Rédaction d’e-books',['msdn.ebooks.manage']],
  ['poster-design','Création d’affiches',['msdn.marketing.manage']],
  ['marketing','Marketing et publicité',['msdn.marketing.manage']],
  ['project-management','Gestion de projets',['projects.manage']],
  ['announcements','Gestion des annonces',['announcements.manage','msdn.support.manage']],
  ['member-assistance','Assistance aux membres',['msdn.support.manage']],
  ['marketplace','Gestion de la Marketplace',['msdn.marketplace.manage']],
  ['content-creation','Création de contenus',['msdn.content.manage']],
  ['team-organization','Organisation des équipes',['team.manage']],
  ['documents','Gestion des documents',['documents.manage']],
  ['payment-proofs','Vérification des preuves de paiement',['msdn.withdrawals.manage']],
  ['shop-validation','Validation des boutiques et des produits',['msdn.marketplace.manage']],
  ['delivery-follow','Suivi des livraisons',['msdn.marketplace.manage']],
  ['recruitment','Recrutement de membres et de vendeurs',['msdn.marketing.manage']],
  ['disputes','Traitement des litiges',['msdn.support.manage']],
  ['seller-onboarding','Accompagnement de nouveaux vendeurs',['msdn.marketplace.manage']],
  ['product-sheets','Photos et fiches produits du Shop',['msdn.marketplace.manage']],
  ['order-followup','Suivi des commandes et des clients',['msdn.marketplace.manage']],
  ['courier-onboarding','Recrutement et formation des livreurs',['msdn.marketplace.manage']],
  ['social-media','Animation des réseaux sociaux',['msdn.marketing.manage']],
  ['partner-prospecting','Recherche de partenaires et d’entreprises',['msdn.marketing.manage']],
  ['video-editing','Montage de vidéos',['msdn.videos.manage']],
  ['translation','Traduction de contenus',['msdn.content.manage']],
  ['quality-testing','Tests des applications et signalement de bugs',['msdn.content.manage']],
  ['webbuilder-support','Aide aux clients du Web Builder',['msdn.support.manage']],
];
const clean = (v, n=500) => String(v ?? '').trim().slice(0,n);
const idOk = v => /^[A-Za-z0-9_-]{1,100}$/.test(String(v||''));
const json = (d,s=200) => new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const safeState = v => {const x=v&&typeof v==='object'&&!Array.isArray(v)?v:{};const obj=k=>x[k]&&typeof x[k]==='object'&&!Array.isArray(x[k])?x[k]:{};return {catalog:obj('catalog'),finance:obj('finance'),submissions:obj('submissions'),events:obj('events'),idempotency:obj('idempotency')};};
function app(){if(getApps().length)return getApps()[0];const raw=process.env.FIREBASE_SERVICE_ACCOUNT_JSON,url=process.env.FIREBASE_DATABASE_URL;if(!raw||!url)throw new Error('Firebase serveur non configuré');return initializeApp({credential:cert(JSON.parse(raw)),databaseURL:url.trim()});}
function financeOf(s){return financialTotals(s.finance||{});}
function committed(s){return committedAmount(s.submissions||{});}
function dashboard(s){const f=availableBudget(s.finance||{},s.submissions||{}),all=Object.values(s.submissions||{});return {revenueReceived:f.revenue,validatedExpenses:f.expenses,netRevenue:f.net,remunerationBudget:f.budget,committed:f.committed,remaining:f.remaining,counts:Object.fromEntries(['pending','approved','rejected','paid'].map(k=>[k,all.filter(x=>x.status===k).length])),paidTotal:all.filter(x=>x.status==='paid').reduce((n,x)=>n+(Number(x.amount)||0),0)}}
function id(){return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2,12)}`;}
function allowedCatalogItem(item, access, isOwner){return isOwner || (access.status==='active' && (item.requiredPermissions||[]).every(p=>hasPermission(access,p)));}
function catalogForAccess(saved){const defaults=Object.fromEntries(CATALOG.map(([key,label,perms])=>[key,{id:key,label,requiredPermissions:perms}]));return {...defaults,...(saved||{})};}
function mayReviewSubmission(submission, catalog, access, isOwner){if(isOwner||hasPermission(access,'msdn.tasks.review'))return true;const item=catalog[submission.workId]||CATALOG.reduce((acc,[key,label,perms])=>{acc[key]={id:key,label,requiredPermissions:perms};return acc;}, {})[submission.workId];return !!item&&allowedCatalogItem(item,access,false);}
export default async function handler(req){
 try{
  const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/,'');if(!token)return json({ok:false,message:'Connexion requise.'},401);
  const a=app(), user=await getAuth(a).verifyIdToken(token,true), db=getDatabase(a), owner=user.uid===FOUNDER_UID;
  const access=owner?{status:'active',role:'owner',permissions:['*']}:(await db.ref(`founderCenter/access/${user.uid}`).get()).val()||{};
  if(!owner&&access.status!=='active')return json({ok:false,message:'Accès réservé aux membres actifs du Founder Center.'},403);
  const ref=db.ref(`${ROOT}/state`),snap=await ref.get(), state=safeState(snap.val());
  if(req.method==='GET'){
   const defaults=Object.fromEntries(CATALOG.map(([key,label,perms])=>[key,{id:key,label,requiredPermissions:perms,amount:0,enabled:false,conditions:'',dailyLimit:0}]));
   const catalog={...defaults,...state.catalog};
   const mine=Object.values(state.submissions).filter(x=>x.uid===user.uid);
   const globalReviewer=owner||hasPermission(access,'msdn.tasks.review');
   const visibleCatalog=Object.values(catalog).filter(x=>x?.enabled&&allowedCatalogItem(x,access,owner));
   const reviewable=Object.values(state.submissions).filter(x=>mayReviewSubmission(x,catalog,access,owner));
   const reviewer=globalReviewer||reviewable.length>0;
   const visibleSubmissions=globalReviewer?Object.values(state.submissions):reviewable;
   const submissionMap=new Map([...visibleSubmissions,...mine].map(x=>[x.id,x]));
   const submissions=[...submissionMap.values()].sort((x,y)=>(y.createdAt||0)-(x.createdAt||0));
   const memberTotals=owner?Object.values(state.submissions).reduce((acc,x)=>{const k=String(x.uid||'');if(!k)return acc;const row=acc[k]||{uid:k,name:clean(x.displayName||k,120),validated:0,paid:0,pending:0};if(['approved','paid'].includes(x.status))row.validated+=Number(x.amount)||0;if(x.status==='paid')row.paid+=Number(x.amount)||0;if(x.status==='pending')row.pending++;acc[k]=row;return acc;},{}):null;
   return json({ok:true,owner,reviewer,catalog:owner?Object.values(catalog):visibleCatalog,submissions,dashboard:owner?dashboard(state):null,financialSummary:owner?financeOf(state):null,financeEntries:owner?Object.values(state.finance).sort((a,b)=>(b.recordedAt||0)-(a.recordedAt||0)):null,memberTotals:memberTotals?Object.values(memberTotals):null,personalTotals:personalWorkTotals(state.submissions,user.uid)});
  }
  if(req.method!=='POST')return json({ok:false,message:'Méthode non autorisée.'},405);
  const body=await req.json().catch(()=>null);if(!body||typeof body!=='object')return json({ok:false,message:'Corps JSON invalide.'},400);
  const limit=await hitRateLimit(db,'workEarn',user.uid,{limit:30,windowMs:60000});if(!limit.allowed)return json({ok:false,message:'Trop de demandes. Réessaie dans une minute.'},429);
  const action=String(body.action||'');const now=Date.now();let result=null, errorStatus=400;
  const tx=await ref.transaction(raw=>{
   const s=safeState(raw);s.catalog=s.catalog||{};s.finance=s.finance||{};s.submissions=s.submissions||{};s.events=s.events||{};s.idempotency=s.idempotency||{};
   const rawRequestKey=clean(body.idempotencyKey,100).replace(/[^A-Za-z0-9_-]/g,'');const requestKey=rawRequestKey?`${user.uid}_${rawRequestKey.slice(0,100)}`:'';
   if(['finance-entry','submit'].includes(action)&&requestKey&&s.idempotency[requestKey]){result={ok:true,message:'Cette demande a déjà été enregistrée.',duplicate:true};return s;}
   if(action==='catalog-save'){
    if(!owner){errorStatus=403;return;}
    const key=clean(body.id,100), known=CATALOG.find(x=>x[0]===key);if(!known)return;
    const amount=Number(body.amount), dailyLimit=Number(body.dailyLimit||0);
    if(!Number.isSafeInteger(amount)||amount<0||amount>100000000||!Number.isSafeInteger(dailyLimit)||dailyLimit<0||dailyLimit>10000)return;const percent=workPercent(body.percent);if(Number(body.percent||0)!==0&&percent===0)return;if(body.enabled===true&&amount===0&&percent===0)return;
    const previous=s.catalog[key]||{};s.catalog[key]={id:key,label:clean(body.label||known[1],120),requiredPermissions:known[2],amount:percent>0?0:amount,percent,rateType:percent>0?'percent':'fixed',enabled:body.enabled===true,conditions:clean(body.conditions,1000),dailyLimit,updatedAt:now,updatedBy:user.uid};
    s.events[id()]={type:'catalog.updated',actorUid:user.uid,target:key,at:now};result={ok:true,message:'Travail enregistré. Le tarif est fixé par le fondateur.'};
   }else if(action==='finance-entry'){
    if(!owner){errorStatus=403;return;}
    const kind=String(body.kind||''),amount=Number(body.amount),note=clean(body.note,500),refId=clean(body.reference,120);
    if(!['revenue','expense'].includes(kind)||!Number.isSafeInteger(amount)||amount<=0||amount>100000000000||note.length<3)return;
    const entryId=id();s.finance[entryId]={id:entryId,kind,amount,note,reference:refId,recordedBy:user.uid,recordedAt:now,status:'validated'};if(requestKey)s.idempotency[requestKey]={type:action,recordId:entryId,at:now};
    s.events[id()]={type:`finance.${kind}.recorded`,actorUid:user.uid,target:entryId,amount,at:now};result={ok:true,message:kind==='revenue'?'Revenu encaissé enregistré.':'Dépense professionnelle validée et enregistrée.'};
   }else if(action==='submit'){
    const workId=clean(body.workId,100), item=s.catalog[workId]||Object.fromEntries(CATALOG.map(x=>[x[0],{id:x[0],label:x[1],requiredPermissions:x[2],amount:0,enabled:false}]))[workId];
    const proof=clean(body.proof,2000), proofUrl=clean(body.proofUrl,2048), description=clean(body.description,2000);
    if(!item?.enabled){errorStatus=403;return;}
    if(!allowedCatalogItem(item,access,owner)){errorStatus=403;return;}
    if(!idOk(workId)||description.length<10||(!proof&&!proofUrl))return;
    const baseAmount=workPercent(item.percent)>0?Number(body.baseAmount):0, earned=workAmount(item,baseAmount);
    if(workPercent(item.percent)>0&&earned<=0)return;
    if(proofUrl){try{const u=new URL(proofUrl);if(u.protocol!=='https:'||u.username||u.password)return;}catch{return;}}
    const fingerprint=`${workId}|${description.toLowerCase().replace(/\s+/g,' ').trim()}|${(proofUrl||proof).toLowerCase().trim()}`;
    if(Object.values(s.submissions).some(x=>x.status!=='rejected'&&x.fingerprint===fingerprint)){errorStatus=409;return;}
    const day=new Date(now).toISOString().slice(0,10);const daily=Object.values(s.submissions).filter(x=>x.uid===user.uid&&x.workId===workId&&x.day===day&&x.status!=='rejected').length;
    if(Number(item.dailyLimit)>0&&daily>=item.dailyLimit){errorStatus=429;return;}
    const sid=id();s.submissions[sid]={id:sid,uid:user.uid,displayName:clean(user.name||user.email||user.uid,120),workId,label:clean(item.label,120),amount:earned,...(baseAmount>0?{baseAmount,percent:workPercent(item.percent)}:{}),description,proof,proofUrl,fingerprint,status:'pending',createdAt:now,day};if(requestKey)s.idempotency[requestKey]={type:action,recordId:sid,at:now};
    s.events[id()]={type:'work.submitted',actorUid:user.uid,target:sid,at:now};result={ok:true,message:'Travail soumis pour examen.',submissionId:sid};
   }else if(['approve','reject','pay'].includes(action)){
    const sid=clean(body.submissionId,100), sub=s.submissions[sid];
    const canReview=owner||hasPermission(access,'msdn.tasks.review')||mayReviewSubmission(sub,catalogForAccess(s.catalog),access,false);
    if(!canReview){errorStatus=403;return;}if(!sub||!idOk(sid)){errorStatus=404;return;}if(sub.uid===user.uid){errorStatus=403;return;}
    if(action==='approve'){
      if(sub.status!=='pending') {errorStatus=409;return;}
      const f=financeOf(s), used=committed(s), amount=Number(sub.amount)||0;
      if(amount<=0||used+amount>f.budget){errorStatus=409;return;}
      sub.status='approved';sub.reviewedAt=now;sub.reviewedBy=user.uid;sub.approvedAmount=amount;sub.reviewNote=clean(body.note,500);
      s.events[id()]={type:'work.approved',actorUid:user.uid,target:sid,amount,at:now};result={ok:true,message:'Travail approuvé et réservé dans le budget.'};
    }else if(action==='reject'){
      if(sub.status!=='pending'){errorStatus=409;return;}const reason=clean(body.reason,500);if(reason.length<3)return;
      sub.status='rejected';sub.reviewedAt=now;sub.reviewedBy=user.uid;sub.rejectionReason=reason;s.events[id()]={type:'work.rejected',actorUid:user.uid,target:sid,at:now};result={ok:true,message:'Travail refusé; le motif est journalisé.'};
    }else{
      if(!owner){errorStatus=403;return;}if(sub.status!=='approved'){errorStatus=409;return;}
      sub.status='paid';sub.paidAt=now;sub.paidBy=user.uid;sub.paymentReference=clean(body.reference,160);s.events[id()]={type:'work.paid',actorUid:user.uid,target:sid,amount:Number(sub.amount)||0,at:now};result={ok:true,message:'Paiement marqué effectué.'};
    }
   }else {return;}
   return s;
  });
  if(!tx.committed)return json({ok:false,message:({403:'Action non autorisée.',404:'Soumission introuvable.',409:'Action impossible : état de la soumission ou budget incompatible.',429:'Plafond quotidien atteint.'})[errorStatus]||'Données invalides ou action incompatible.'},errorStatus);
  return json(result||{ok:false,message:'Action invalide.'},result?200:400);
 }catch(e){console.error('work-earnings',String(e?.code||e?.message||'error').slice(0,120));return json({ok:false,message:'Service WORK & EARN indisponible.'},500);}
}
export { CATALOG, financeOf, committed, dashboard };
