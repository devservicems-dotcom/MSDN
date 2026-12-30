import { initializeApp, getApps, cert } from "firebase-admin/app";
import { pushToUid } from "./_push-helper.js";
import { enqueueNotificationEmail } from "../../member/server/_notify.js";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";

const DB_ROOT = "msdn/v3";
const ADMIN_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
const json = (data, status=200) => new Response(JSON.stringify(data), { status, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store", "x-content-type-options":"nosniff" } });
function adminApp(){if(getApps().length)return getApps()[0];const raw=process.env.FIREBASE_SERVICE_ACCOUNT_JSON,databaseURL=process.env.FIREBASE_DATABASE_URL;if(!raw||!databaseURL)throw new Error("Server Firebase non configuré");return initializeApp({credential:cert(JSON.parse(raw)),databaseURL});}

async function incrementCampaignCount(db, taskId, submissionId, now) {
 if(!taskId||!submissionId)return;
 const taskPaths=[`${DB_ROOT}/publicConfig/tasks/${taskId}`,`${DB_ROOT}/publicTasks/${taskId}`];
 const taskSnaps=await Promise.all(taskPaths.map(path=>db.ref(path).get()));
 const seed=taskSnaps.find(snap=>snap.exists())?.val();
 if(!seed?.sourceCampaignId)return;
 const applyCount=async(path,fallback)=>{
  const ref=db.ref(path);
  const tx=await ref.transaction(current=>{
   const base=current&&typeof current==='object'&&!Array.isArray(current)?current:fallback;
   if(!base||typeof base!=='object'||Array.isArray(base))return;
   const counted=base.countedSubmissionIds&&typeof base.countedSubmissionIds==='object'?base.countedSubmissionIds:{};
   if(counted[submissionId]===true)return base;
   const completedActions=Math.max(0,Math.floor(Number(base.completedActions)||0))+1;
   const goal=Math.max(0,Math.floor(Number(base.goal)||0));
   const reached=goal>0&&completedActions>=goal;
   return {...base,completedActions,countedSubmissionIds:{...counted,[submissionId]:true},...(reached?{active:false,status:'completed',completedAt:now}:{})};
  });
  if(!tx.committed||!tx.snapshot.exists())throw new Error('Impossible de mettre à jour le compteur de campagne.');
  return tx.snapshot.val();
 };
 const taskValues=await Promise.all(taskPaths.map((path,index)=>applyCount(path,taskSnaps[index].val()||seed)));
 const campaignId=String(seed.sourceCampaignId);
 const campaignPaths=[`${DB_ROOT}/publicConfig/campaigns/${campaignId}`,`${DB_ROOT}/publicCampaigns/${campaignId}`];
 const campaignSnaps=await Promise.all(campaignPaths.map(path=>db.ref(path).get()));
 const campaignSeed=campaignSnaps.find(snap=>snap.exists())?.val();
 if(!campaignSeed)return;
 await Promise.all(campaignPaths.map((path,index)=>applyCount(path,campaignSnaps[index].val()||campaignSeed)));
}

// Review is server-authoritative: status, reward credit and journal are never trusted from browser input.
export default async function handler(req){
 if(req.method!=='POST')return json({ok:false,message:'Méthode non autorisée.'},405);
 try{
  const header=req.headers.get('authorization')||'',token=header.startsWith('Bearer ')?header.slice(7):'';
  if(!token)return json({ok:false,message:'Connexion requise.'},401);
  const app=adminApp(),identity=await getAuth(app).verifyIdToken(token,true);
  const body=await req.json().catch(()=>null),uid=String(body?.uid||''),id=String(body?.id||''),action=String(body?.action||'');
  const reviewerDb=getDatabase(app);
  if(identity.uid!==ADMIN_UID){
   const acc=(await reviewerDb.ref(`founderCenter/access/${identity.uid}`).get()).val()||{};
   const perms=Array.isArray(acc.permissions)?acc.permissions:[];
   if(acc.status!=='active'||!(perms.includes('*')||perms.includes('msdn.tasks.review')))return json({ok:false,message:'Réservé aux personnes autorisées à valider les tâches.'},403);
   if(uid===identity.uid)return json({ok:false,message:'Tu ne peux pas valider ta propre preuve.'},403);
  }
  if(!/^[A-Za-z0-9_-]{8,128}$/.test(uid)||!/^[A-Za-z0-9_-]{1,180}$/.test(id)||!['approve','reject'].includes(action))return json({ok:false,message:'Demande de revue invalide.'},400);
  const reason=String(body?.reason||'').trim().slice(0,500);
  if(action==='reject'&&!reason)return json({ok:false,message:'Motif du refus obligatoire (500 caractères maximum).'},422);
  const db=getDatabase(app);
  const versionedPath=`${DB_ROOT}/taskSubmissions/${uid}/${id}`,legacyPath=`taskSubmissions/${uid}/${id}`;
  const versionedSubRef=db.ref(versionedPath),versionedSubSnap=await versionedSubRef.get();
  const path=versionedSubSnap.exists()?versionedPath:legacyPath,subRef=db.ref(path);
  const initial=(versionedSubSnap.exists()?versionedSubSnap:await subRef.get()).val();
  if(!initial)return json({ok:false,message:'Preuve introuvable.'},404);
  if(['approved','rejected'].includes(String(initial.status||''))){if(initial.status==='approved'&&initial.taskId)await incrementCampaignCount(db,initial.taskId,id,Date.now());return json({ok:true,status:initial.status,message:'Cette preuve a déjà été traitée. Aucun crédit supplémentaire.'});}
  if(!['pending','processing'].includes(String(initial.status||'')))return json({ok:false,message:'Cette preuve ne peut pas être traitée dans son état actuel.'},409);
  const now=Date.now();
  const claim=await subRef.transaction(current=>{
   // La première exécution locale du callback Firebase peut recevoir null.
   const base=current===null?initial:current;
   if(!base||typeof base!=='object'||Array.isArray(base))return undefined;
   const st=String(base.status||'pending');
   if(st==='pending')return {...base,status:'processing',reviewStartedAt:now,reviewStartedBy:identity.uid};
   if(st==='processing'&&base.reviewStartedBy===identity.uid&&now-(Number(base.reviewStartedAt)||0)>120000)return {...base,reviewStartedAt:now,reviewStartedBy:identity.uid};
   return undefined;
  });
  if(!claim.committed)return json({ok:false,message:'Cette preuve est déjà en cours de revue.'},409);
  const claimed=claim.snapshot.val()||initial;
  if(action==='reject'){
   const rejectionReason=reason.trim().slice(0,500);
   await subRef.update({status:'rejected',rejectionReason,reviewedAt:now,reviewedBy:identity.uid,reviewStartedAt:null,reviewStartedBy:null});
   await db.ref(`msdn/v3/notifications/${uid}`).push({title:'Preuve de tâche refusée',message:String(rejectionReason||'Ta preuve n’a pas été validée.').slice(0,240),createdAt:now,read:false}).catch(()=>{});
   await enqueueNotificationEmail(db, uid, { title: "Preuve de tâche refusée", message: String(rejectionReason || "Ta preuve n’a pas été validée.").slice(0, 400), url: "/utilisateur/", app: "MSDN Membres", eventId: `task-review:${id}:rejected` }).catch(() => {});
   await pushToUid(db, uid, {title:'Preuve de tâche refusée', body:String(rejectionReason||'Ta preuve n’a pas été validée.').slice(0,160), url:'/utilisateur/'}).catch(()=>{});
  }else{
   const versionedUserRef=db.ref(`${DB_ROOT}/users/${uid}`),legacyUserRef=db.ref(`users/${uid}`),versionedUserSnap=await versionedUserRef.get();
   const userRef=versionedUserSnap.exists()?versionedUserRef:legacyUserRef;
   const initialUser=(versionedUserSnap.exists()?versionedUserSnap:await legacyUserRef.get()).val();
   // Montant exact en demi-FCFA (1,5 FCFA = 3). Les soldes restent en FCFA entiers : la moitié restante est reportée (carry), donc aucun centime n'est perdu.
const halvesEarned=Number.isSafeInteger(Number(claimed.rewardHalfFcfa))&&Number(claimed.rewardHalfFcfa)>=0?Number(claimed.rewardHalfFcfa):Math.round((Math.floor(Number(claimed.reward)||0))*2);
const reward=Math.floor(halvesEarned/2);
   if(!Number.isSafeInteger(reward)||reward<0||reward>100000000){await subRef.update({status:'pending',reviewStartedAt:null,reviewStartedBy:null});return json({ok:false,message:'Récompense invalide; le solde n’a pas été modifié.'},422)}
   if(!initialUser||typeof initialUser!=='object'||Array.isArray(initialUser)||initialUser.banned===true){await subRef.update({status:'pending',reviewStartedAt:null,reviewStartedBy:null});return json({ok:false,message:'Membre introuvable ou bloqué; aucun crédit accordé.'},409)}
   const credit=await userRef.transaction(current=>{
    const member=current===null?initialUser:current;
    if(!member||typeof member!=='object'||Array.isArray(member)||member.banned===true)return undefined;
    const applied={...(member.taskRewardIds||{})};
    if(applied[id]===true)return member;
    const currentTaskBalance=Math.max(0,Math.floor(Number(member.taskBalance)||0));
    const carry=Number(member.taskHalfRemainder)===1?1:0;
    const totalHalves=carry+halvesEarned;
    const creditWhole=Math.floor(totalHalves/2);
    const nextTaskBalance=currentTaskBalance+creditWhole;
    if(!Number.isSafeInteger(nextTaskBalance))return undefined;
    applied[id]=true;
    return {...member,taskBalance:nextTaskBalance,taskHalfRemainder:totalHalves%2,taskRewardIds:applied};
   });
   if(!credit.committed){await subRef.update({status:'pending',reviewStartedAt:null,reviewStartedBy:null});return json({ok:false,message:'Membre introuvable ou bloqué; aucun crédit accordé.'},409)}
   await incrementCampaignCount(db,claimed.taskId,id,now);
   await subRef.update({status:'approved',reviewedAt:now,reviewedBy:identity.uid,creditedAmount:reward,creditedHalfFcfa:halvesEarned,reviewStartedAt:null,reviewStartedBy:null,campaignCountedAt:claimed.taskId?now:null});
  await db.ref(`msdn/v3/notifications/${uid}`).push({title:'Tâche approuvée',message:`Ta preuve a été validée. Récompense créditée : ${Math.round(Number(reward)||0)} FCFA.`,createdAt:now,read:false}).catch(()=>{});
  await enqueueNotificationEmail(db, uid, { title: "Tâche approuvée", message: `Ta preuve a été validée. Récompense créditée : ${Math.round(Number(reward)||0)} FCFA.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `task-review:${id}:approved` }).catch(() => {});
  await pushToUid(db, uid, {title:'Tâche approuvée', body:`Ta preuve a été validée. Récompense : ${Math.round(Number(reward)||0)} FCFA.`, url:'/utilisateur/'}).catch(()=>{});
  }
  await db.ref(`${DB_ROOT}/adminLogs/${now}_${id}`).set({actorUid:identity.uid,action:action==='approve'?'task.approve':'task.reject',targetUid:uid,taskId:claimed.taskId||'',submissionId:id,...(action==='reject'?{reason}:{}),amount:action==='approve'?Math.floor(Number(claimed.reward)||0):0,createdAt:now});
  if(action==='approve'){const {creditWorkAction}=await import('./_work-credit.js');await creditWorkAction(db,identity.uid,'task_approval',`task_${id}`).catch(()=>{});}
  return json({ok:true,status:action==='approve'?'approved':'rejected',message:action==='approve'?'Preuve validée et récompense créditée une seule fois.':'Preuve refusée; le motif est enregistré.'});
 }catch(error){console.error('task review failed',String(error?.code||error?.message||'server_error').slice(0,120));return json({ok:false,message:'Impossible de traiter cette preuve pour le moment.'},500)}
}
