import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase, ServerValue } from "./_cloudflare-database.js";
import { campaignUpdates } from "./_campaign.js";
import { notifyMember, enqueueNotificationEmail } from "./_notify.js";
import { komipayStatusReference, komipayStatusRequestBodies, paymentStatusDecision, readProviderJson, safePaymentStatusSummary, statusLookupMiss, supportsTransactionStatus } from "./_komipay-response.js";

// Même racine que l’application membre et payment-initiate.
const DB_ROOT="msdn/v3";const env=(p,n)=>process.env[p+n];
function json(d,s=200){return new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}})}
function adminApp(){if(getApps().length)return getApps()[0];const raw=env("FIREBASE_","SERVICE_ACCOUNT_JSON"),databaseURL=env("FIREBASE_","DATABASE_URL");if(!raw||!databaseURL)throw new Error("Server Firebase non configuré");let sa;try{sa=JSON.parse(raw)}catch{throw new Error("Service account Firebase invalide")}return initializeApp({credential:cert(sa),databaseURL})}
const normPlan=v=>{const s=String(v||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");return ["vip","starter"].find(k=>s.includes(k))||s};
const DEPOSIT_FEE=100;
export function paymentMethodFrom(data){
 const d=data||{},tx=d.dataTransaction||d.data?.dataTransaction||d.data||{};
 const raw=[tx.carte,tx.card,tx.mobile_money,tx.moyen_paiement,tx.payment_method,tx.paymentMethod,d.carte,d.card,d.mobile_money,d.moyen_paiement,d.payment_method,d.paymentMethod].find(v=>typeof v==='string'&&v.trim());
 if(!raw)return null;
 const v=String(raw).trim(),n=v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'_');
 if(n.includes('visa'))return {label:'Visa',code:'visa'};
 if(n.includes('master'))return {label:'Mastercard',code:'mastercard'};
 if(n.includes('bank_card')||n.includes('carte_bancaire')||n==='card')return {label:'Carte bancaire (réseau non précisé)',code:'bank_card'};
 if(n.includes('nita'))return {label:'MyNITA',code:'nita_transfert'};
 if(n.includes('amana'))return {label:'Amanata',code:'amana_transfert'};
 if(n.includes('airtel'))return {label:'Airtel Money',code:'airtel_money'};
 if(n.includes('zeyna'))return {label:'ZeynaCash',code:'zeyna_cash'};
 if(n.includes('zamani'))return {label:'Zamani Cash',code:'zamani_cash'};
 if(n.includes('moov'))return {label:'Moov Flooz',code:'moov_flooz'};
 return {label:v.slice(0,80),code:n.slice(0,60)||'other'};
}
function orderMethod(order){return String(order?.methodName||order?.method||'Guichet KomiPay — moyen à confirmer');}
function errCode(e){const m=String(e?.message||"");if(/Server Firebase non configuré/.test(m))return"FIREBASE_ENV_MANQUANTE";if(/Service account Firebase invalide/.test(m))return"FIREBASE_CLE_INVALIDE";if(/KomiPay non configurés/.test(m))return"KOMIPAY_ENV_MANQUANTE";return String(e?.code||e?.errorInfo?.code||"ERREUR_SERVEUR").slice(0,60)}
export default async function handler(req){
 if(req.method!=="POST")return json({message:"Méthode non autorisée."},405);
 try{
  const app=adminApp(),h=req.headers.get("authorization")||"",bearer=h.startsWith("Bearer ")?h.slice(7):"";if(!bearer)return json({message:"Authentification requise."},401);
  const user=await getAuth(app).verifyIdToken(bearer,true);if(user.email_verified!==true)return json({message:"Adresse e-mail non vérifiée."},403);
  const body=await req.json(),reference=String(body?.referenceExterne||"").trim();if(!/^MSDN-[A-Za-z0-9_-]{10,180}$/.test(reference))return json({message:"Référence de paiement invalide."},400);
  const db=getDatabase(app),rootRef=db.ref(DB_ROOT),userRef=db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}`),userSnap=await userRef.get(),profile=userSnap.val()||{};
  if(!userSnap.exists())return json({message:"Profil membre introuvable."},404);
  if(profile.banned===true)return json({message:"Compte bloqué. Contacte le support avant toute opération de paiement."},403);
  const orderRef=db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}paymentOrders/${user.uid}/${reference}`),snap=await orderRef.get();if(!snap.exists())return json({message:"Paiement introuvable."},404);
  const order=snap.val()||{};if(order.userUid!==user.uid)return json({message:"Accès refusé."},403);
  if(order.status==="paid"){const recent=Number(order.verifiedAt)>Date.now()-24*60*60*1000,stuck=recent&&(order.purpose==="pass"||!order.purpose)&&String(profile.planStatus||"").toLowerCase()!=="active";return json({ok:true,status:"paid",passName:order.planName,method:orderMethod(order),methodCode:order.methodCode||null,activationPending:stuck||undefined,message:stuck?"⚠️ Paiement confirmé par KomiPay, mais ton Pass n’apparaît pas encore actif. Ne repaie pas : contacte le support en indiquant la référence "+reference+".":"✅ Payé : ce paiement est déjà confirmé."});}
  // Commande sans référence KomiPay après 60 minutes : KomiPay n'a jamais confirmé, elle expire.
  // Aucun Pass n'est activé ; le membre peut relancer un paiement. Une confirmation ultérieure
  // avec référence reste traitée normalement tant que la commande n'a pas expiré.
  if(order.status==="expired"||order.status==="failed"&&order.refusedAt)return json({ok:true,status:"failed",message:"Refusé : KomiPay n’a pas confirmé le paiement. Ton Pass n’est pas activé ; tu peux recommencer. Si ton compte mobile money a été débité, contacte le support avec la référence."});
  if(order.status==="pending"&&!komipayStatusReference(order)&&Date.now()-(Number(order.createdAt)||0)>(order.gateway===true?30:15)*60*1000){
    const now=Date.now();
    await orderRef.update({status:"failed",refusedAt:now,providerMessage:"Refusé : KomiPay n’a pas confirmé le paiement dans le délai prévu."});
    await notifyMember(db,user.uid,{title:"Paiement expiré",message:`KomiPay n’a pas confirmé le paiement ${reference} dans le délai prévu. Aucun Pass ni crédit n’a été activé. Vérifie ton historique avant de recommencer.`,eventId:`founder-payment-timeout:${reference}`}).catch(()=>{});
    return json({ok:true,status:"failed",message:"Refusé : KomiPay n’a pas confirmé le paiement. Ton Pass n’est pas activé ; tu peux recommencer. Si ton compte mobile money a été débité, contacte le support avec la référence."});
  }
  if(order.status!=="pending"&&order.status!=="failed")return json({message:"État de paiement non traitable."},409);
  // La référence externe MSDN est également utilisable par KomiPay lorsque la référence transactionnelle n’est pas renvoyée.
  if(!komipayStatusReference(order)){
    if(order.gateway===true){await orderRef.update({lastCheckedAt:Date.now(),status:"pending"});return json({ok:true,status:"pending",method:orderMethod(order),methodCode:order.methodCode||null,message:"⏳ Retour du guichet reçu. KomiPay n’a pas fourni de référence vérifiable. Le statut reste en attente : ne paie pas une deuxième fois. Ton Pass reste inactif jusqu’à confirmation côté KomiPay."});}
    if(order.referenceMissing===true)return json({ok:true,status:"pending",message:"KomiPay n’a pas fourni de référence. Ne relance pas le paiement; contacte le support pour rapprocher cette commande. Ton Pass reste inactif."});
    return json({message:"Référence KomiPay indisponible."},400);
  }
  let sr,sd={};
  const methodSupportsStatus=supportsTransactionStatus(order.methodCode)||(order.gateway===true&&Boolean(komipayStatusReference(order)));
  if(order.initialStatusConfirmed===true&&!methodSupportsStatus){
    // La confirmation à l’initiation ne sert que pour les méthodes sans endpoint de statut documenté.
    sr={ok:true,status:200};sd={code:200,statut:true,message:"Confirmation explicite du paiement reçue de KomiPay lors de l’initiation.",data:{transactionStatus:"Success"}};
  }else if(!methodSupportsStatus){
    // Ne jamais interpréter une route de statut non documentée comme un refus.
    await orderRef.update({status:"pending",lastCheckedAt:Date.now(),statusCheckUnsupported:true});
    return json({ok:true,status:"pending",method:orderMethod(order),methodCode:order.methodCode||null,message:"⏳ Cette méthode ne dispose pas d’un endpoint de vérification de statut documenté par KomiPay. La commande reste en attente : aucun Pass ni crédit n’est activé sans confirmation explicite. Contacte le support avec la référence MSDN si ton compte a été débité."});
  }else{
    const apiKey=env("KOMIPAY_","API_KEY"),login=env("KOMIPAY_","LOGIN"),password=env("KOMIPAY_","PASSWORD");if(!apiKey||!login||!password)throw new Error("Identifiants KomiPay non configurés");
    const requestedEnv=String(order.komipayEnvironment||"live").trim().toLowerCase();
    if(requestedEnv!=="live"&&requestedEnv!=="sandbox")return json({message:"Environnement KomiPay invalide pour cette commande. Contacte le support sans relancer le paiement."},503);
    const sandbox=requestedEnv==="sandbox"&&env("KOMIPAY_","ALLOW_SANDBOX")==="true";
    if(requestedEnv==="sandbox"&&!sandbox)return json({message:"Le mode Sandbox n’est pas autorisé côté serveur pour cette commande."},503);
    const base=sandbox?(env("KOMIPAY_","SANDBOX_BASE_URL")||"http://sandbox.komipay.com:8181/APIs/mobile_money.php/customers-api-kp/v1"):(env("KOMIPAY_","LIVE_BASE_URL")||"https://www.komipay.com/APIs/mobile_money.php/customers-api-kp/v1");
    const tokenUrl=sandbox?(env("KOMIPAY_","SANDBOX_TOKEN_URL")||"http://sandbox.komipay.com:8181/APIs/mobile_money.php/generateToken"):(env("KOMIPAY_","LIVE_TOKEN_URL")||"https://www.komipay.com/APIs/mobile_money.php/generateToken");
    const tr=await fetch(tokenUrl,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({login,password,api_key:apiKey}),signal:AbortSignal.timeout(12000)}),td=await readProviderJson(tr),token=String(td?.token||td?.access_token||"").trim();
    if(!tr.ok||td?.statut!==true||(td?.code!==undefined&&Number(td.code)!==200)||!token)return json({message:String(td?.message||"Impossible d'obtenir le jeton KomiPay.").slice(0,220)},502);
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),9000);
    try{
      for(const statusBody of komipayStatusRequestBodies(apiKey,order)){
        sr=await fetch(`${base}/check-transaction-status`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify(statusBody),signal:controller.signal,redirect:"manual"});
        if(sr.status>=300&&sr.status<400){sd={};break;}
        sd=await readProviderJson(sr);
        if(!statusLookupMiss(sd))break;
      }
    }catch(err){
      if(err?.name==="AbortError"){
        const checkedAt=Date.now();await orderRef.update({status:"pending",lastCheckedAt:checkedAt,statusCheckTimeout:true,statusResponse:safePaymentStatusSummary(sd,checkedAt)});
        return json({ok:true,status:"pending",method:orderMethod(order),methodCode:order.methodCode||null,message:"⏳ KomiPay n’a pas encore confirmé le paiement. Termine la validation dans ton application ou sur la page bancaire, puis vérifie à nouveau sans repayer."});
      }
      throw err;
    }finally{clearTimeout(timeout)}
  }
  const decision=paymentStatusDecision(sd,{httpOk:Boolean(sr?.ok)});
  const cardMethod=["bank_card","visa","mastercard"].includes(String(order.methodCode||"").toLowerCase());
  if(decision==="success"&&cardMethod){
    const amountCandidates=[sd?.dataTransaction?.montant_total,sd?.data?.dataTransaction?.montant_total,sd?.data?.montant_total,sd?.montant_total];
    const reportedAmount=amountCandidates.map(Number).find(Number.isSafeInteger);
    const expectedAmount=Number(order.chargedAmount||order.amount);
    if(reportedAmount!==undefined&&Number.isSafeInteger(expectedAmount)&&reportedAmount!==expectedAmount){
      const checkedAt=Date.now();await orderRef.update({status:"pending",lastCheckedAt:checkedAt,cardAmountMismatch:true,cardReportedAmount:reportedAmount,cardExpectedAmount:expectedAmount,manualReviewRequired:true,statusResponse:safePaymentStatusSummary(sd,checkedAt)});
      return json({ok:true,status:"pending",amount:expectedAmount,expectedAmount,receivedAmount:reportedAmount,method:orderMethod(order),methodCode:order.methodCode||null,manualReviewRequired:true,message:`KomiPay indique un montant différent de la commande (attendu ${expectedAmount} FCFA, reçu ${reportedAmount} FCFA). Aucun Pass ni crédit n’a été activé. Le support doit vérifier cette transaction ; ne repaie pas.`});
    }
  }
  const success=decision==="success";
  const failed=decision==="failed";
  const methodInfo=paymentMethodFrom(sd);
  if(methodInfo){order.method=methodInfo.label;order.methodName=methodInfo.label;order.methodCode=methodInfo.code;order.methodVerifiedAt=Date.now();await orderRef.update({method:methodInfo.label,methodName:methodInfo.label,methodCode:methodInfo.code,methodVerifiedAt:order.methodVerifiedAt});}
  if(success&&order.purpose==="campaign"){
    const now=Date.now();
    const lock=await orderRef.transaction(cur=>{if(cur===null)return cur;if(cur.userUid!==user.uid||cur.status!=="pending"&&cur.status!=="failed")return;cur.status="paid";cur.updatedAt=now;cur.statusResponse=safePaymentStatusSummary(sd,now);cur.verifiedBy="KomiPay";cur.verifiedAt=now;return cur;});
    if(!lock.committed||!lock.snapshot.exists()||lock.snapshot.val()?.status!=="paid")return json({message:"Cette campagne a déjà été traitée."},409);
    let campaignTitle = "ta campagne";
    try{const cu=campaignUpdates(db,order,user.uid,now);campaignTitle=cu.campaignTitle||campaignTitle;await db.ref().update(cu.updates)}catch(err){await orderRef.update({status:"pending"}).catch(()=>{});throw err}
    await enqueueNotificationEmail(db, user.uid, { title: "Campagne publiée", message: `Paiement confirmé par KomiPay : ta campagne « ${campaignTitle} » est publiée dans Diffuseur.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `founder-campaign-paid:${reference}` }).catch(() => {});
    return json({ok:true,status:"paid",purpose:"campaign",method:orderMethod(order),methodCode:order.methodCode||null,message:"✅ Payé : KomiPay a confirmé le paiement. Ta campagne est publiée automatiquement."});
  }
  if(success&&order.purpose==="deposit"){
    const now=Date.now();
    const lock=await orderRef.transaction(cur=>{if(cur===null)return cur;if(cur.userUid!==user.uid||cur.status!=="pending"&&cur.status!=="failed")return;cur.status="paid";cur.updatedAt=now;cur.statusResponse=safePaymentStatusSummary(sd,now);cur.verifiedBy="KomiPay";cur.verifiedAt=now;return cur;});
    if(!lock.committed||!lock.snapshot.exists()||lock.snapshot.val()?.status!=="paid")return json({message:"Ce dépôt a déjà été traité."},409);
    const net=Number(order.amount)-DEPOSIT_FEE,reqPath=`${DB_ROOT ? DB_ROOT + "/" : ""}depositRequests/${user.uid}/${reference}`;
    try{const u={};u[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/balance`]=ServerValue.increment(net);u[`${reqPath}/status`]="approved";u[`${reqPath}/reviewedAt`]=now;u[`${reqPath}/reviewedBy`]="KomiPay";u[`${reqPath}/creditedAmount`]=net;u[`${reqPath}/creditedAt`]=now;await db.ref().update(u)}catch(err){await orderRef.update({status:"pending"}).catch(()=>{});throw err}
    await notifyMember(db, user.uid, { title: "Dépôt confirmé", message: `${net} FCFA ont été crédités sur ton solde principal après confirmation de KomiPay.`, eventId: `founder-deposit-paid:${reference}` }).catch(() => {});
    return json({ok:true,status:"paid",purpose:"deposit",creditedAmount:net,method:orderMethod(order),methodCode:order.methodCode||null,message:`Dépôt confirmé par KomiPay. ${net} FCFA ont été crédités sur ton solde principal.`});
  }
  if(success){
    const rank={starter:1,vip:2},currentRank=String(profile.planStatus||"").toLowerCase()==="active"?(rank[normPlan(profile.planId||profile.planName)]||0):0,orderRank=rank[String(order.planId||"").toLowerCase()]||0;
    if(currentRank>0&&orderRank<=currentRank)return json({message:`Ton Pass ${profile.planName||profile.planId||"actuel"} est déjà actif. Cette transaction ne peut pas l’abaisser ni le remplacer.`},409);
    const now=Date.now();
    const fresh=(await userRef.get()).val()||{};
    if(fresh.banned===true)return json({message:"Compte bloqué. Contacte le support avant toute opération de paiement."},403);
    const liveRank=String(fresh.planStatus||"").toLowerCase()==="active"?(rank[normPlan(fresh.planId||fresh.planName)]||0):0;
    if(false&&liveRank>0&&orderRank<=liveRank)return json({message:`Ton Pass ${fresh.planName||fresh.planId||"actuel"} est déjà actif. Cette transaction ne peut pas l’abaisser ni le remplacer.`},409);
    // Verrou atomique sur la seule commande : un seul appel peut passer de pending à paid.
    // Le cas null (aucune valeur en cache) est géré pour que le SDK relance avec la vraie valeur.
    const lock=await orderRef.transaction(cur=>{if(cur===null)return cur;if(cur.userUid!==user.uid||cur.status!=="pending"&&cur.status!=="failed")return;cur.status="paid";cur.updatedAt=now;cur.statusResponse=safePaymentStatusSummary(sd,now);cur.verifiedBy="KomiPay";cur.verifiedAt=now;return cur;});
    if(!lock.committed||!lock.snapshot.exists()||lock.snapshot.val()?.status!=="paid")return json({message:"Le paiement a changé entre-temps ou ne peut plus activer ce Pass."},409);
    try{
      const reqPath=`${DB_ROOT ? DB_ROOT + "/" : ""}paymentRequests/${user.uid}/${reference}`,updates={};
      updates[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/planId`]=order.planId;
      updates[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/planName`]=order.planName;
      updates[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/planStatus`]="active";
      updates[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/passActivatedAt`]=now;
      { const pc=(await db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}publicConfig/passPlans/${order.planId}`).get()).val()||{}; updates[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/planAccess`]=Array.isArray(pc.access)?pc.access:null; }
      if((await db.ref(reqPath).get()).exists()){updates[`${reqPath}/status`]="approved";updates[`${reqPath}/reviewedAt`]=now;updates[`${reqPath}/reviewedBy`]="KomiPay";updates[`${reqPath}/verifiedAt`]=now;}
      // Aucun bonus de recrutement n’est versé sur l’achat d’un Pass.
      await db.ref().update(updates);
    }catch(err){await orderRef.update({status:"pending"}).catch(()=>{});throw err;}
    // Commission de parrainage (une seule fois par référence) : n'empêche jamais l'activation du Pass.
    try{const {creditReferralCommission}=await import("./_commission-credit.js");const refSnap=(await db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/referrerUid`).get()).val();await creditReferralCommission(db,{root:DB_ROOT||"msdn/v3",reference:order.reference||reference,buyerUid:user.uid,referrerUid:refSnap,planId:order.planId,amount:order.amount,channel:"komipay"});}catch(commissionError){console.error("commission",commissionError?.code||"erreur");}
    await notifyMember(db, user.uid, { title: "Pass activé", message: `Ton Pass ${String(order.planName || "MSDN").slice(0, 80)} est actif après confirmation de KomiPay.`, eventId: `founder-pass-paid:${reference}` }).catch(() => {});
    return json({ok:true,status:"paid",passName:order.planName,method:orderMethod(order),methodCode:order.methodCode||null,message:"✅ Payé : KomiPay a confirmé le paiement. Ton Pass est activé."});
  }
  if(failed){const now=Date.now();await orderRef.update({status:"failed",updatedAt:now,statusResponse:safePaymentStatusSummary(sd,now)});await db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}${order.purpose==="deposit"?"depositRequests":order.purpose==="campaign"?"campaignRequests":"paymentRequests"}/${user.uid}/${reference}`).update({status:"rejected",reviewedAt:now,reviewedBy:"KomiPay"});await notifyMember(db,user.uid,{title:"Paiement non confirmé",message:"KomiPay a refusé ou annulé cette opération. Aucun Pass ni crédit n’a été activé. Vérifie ton historique avant de recommencer.",eventId:`founder-payment-failed:${reference}`}).catch(()=>{});return json({ok:true,status:"failed",method:orderMethod({...order,statusResponse:safePaymentStatusSummary(sd,now)}),methodCode:order.methodCode||null,message:"❌ Paiement échoué, refusé ou annulé selon la réponse KomiPay. Aucun Pass n’a été activé pour cette commande. Tu peux recommencer depuis Abonnements."})}
  const checkedAt=Date.now();await orderRef.update({status:"pending",lastCheckedAt:checkedAt,statusResponse:safePaymentStatusSummary(sd,checkedAt)});return json({ok:true,status:"pending",method:orderMethod(order),methodCode:order.methodCode||null,message:"⏳ Paiement toujours en attente chez KomiPay. Si tu as déjà validé l’opération, patiente puis vérifie à nouveau. Ne relance pas le paiement tant que cette commande n’est pas résolue."});
 }catch(error){console.error("payment-status error",error?.message||"server_error");return json({message:"Impossible de contacter KomiPay pour le moment. Réessaie dans un instant.",code:errCode(error)},503)}
}
