import { readProviderJson } from "./_komipay-response.js";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
import { campaignUpdates } from "./_campaign.js";
import { paymentStatusDecision, safePaymentStatusSummary, komipayEnvironment, isInsufficientBalance, supportsTransactionStatus, paymentDiagnostic, komipayStatusReference, komipayStatusRequestBody, komipayStatusRequestBodies, statusLookupMiss } from "./_komipay-response.js";
import { moneyfusionStatusDecision, moneyfusionStatusUrl, moneyfusionMatchesOrder, moneyfusionSummary, moneyfusionVerifiedData, moneyfusionGet } from "./_moneyfusion.js";
import { sendWithMemberGmail, ebookPdfAttachment } from "./_gmail-sender.js";
import { enqueueNotificationEmail, notifyMember } from "./_notify.js";
import { pushToUid } from "./_push-helper.js";
import { PAYMENT_EXPIRY_MS } from "./payment-auto-verify.js";

// Même racine que l’application membre et payment-initiate.
const DB_ROOT="msdn/v3";const env=(p,n)=>process.env[p+n];
function json(d,s=200){return new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}})}
function adminApp(){if(getApps().length)return getApps()[0];const raw=env("FIREBASE_","SERVICE_ACCOUNT_JSON"),databaseURL=env("FIREBASE_","DATABASE_URL");if(!raw||!databaseURL)throw new Error("Server Firebase non configuré");let sa;try{sa=JSON.parse(raw)}catch{throw new Error("Service account Firebase invalide")}return initializeApp({credential:cert(sa),databaseURL})}
const normPlan=v=>{const s=String(v||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");return ["vip","starter"].find(k=>s.includes(k))||s};
const DEPOSIT_FEE=100;
export function verifyCardAmount(data, expectedAmount) {
 const d=data||{},tx=d.dataTransaction||d.data?.dataTransaction||{};
 const raw=[tx.montant_total,d.data?.montant_total,d.montant_total].find(v=>v!==undefined&&v!==null&&!(typeof v==='string'&&!v.trim()));
 const expected=Number(expectedAmount);
 const reported=typeof raw==='number'?raw:(typeof raw==='string'&&/^\d+$/.test(raw.trim())?Number(raw.trim()):NaN);
 if(!Number.isSafeInteger(expected)||expected<=0)return {ok:false,reason:'expected_amount_invalid',expected:Number.isSafeInteger(expected)?expected:null,reported:Number.isSafeInteger(reported)?reported:null};
 if(!Number.isSafeInteger(reported)||reported<=0)return {ok:false,reason:'reported_amount_missing',expected,reported:null};
 if(reported!==expected)return {ok:false,reason:'amount_mismatch',expected,reported};
 return {ok:true,reason:'matched',expected,reported};
}
export function paymentMethodFrom(data){
 const d=data||{},tx=d.dataTransaction||d.data?.dataTransaction||d.data||{};
 const raw=[tx.carte,tx.card,tx.mobile_money,tx.moyen_paiement,tx.payment_method,tx.paymentMethod,d.carte,d.card,d.mobile_money,d.moyen_paiement,d.payment_method,d.paymentMethod].find(v=>typeof v==='string'&&v.trim());
 if(!raw)return null;
 const v=String(raw).trim(),n=v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'_');
 if(n.includes('visa'))return {label:'Visa',code:'visa'};
 if(n.includes('master'))return {label:'Mastercard',code:'mastercard'};
 if(n.includes('bank_card')||n.includes('carte_bancaire')||n==='card')return {label:'Carte bancaire (réseau non précisé)',code:'bank_card'};
 if(n.includes('nita'))return {label:'MyNITA',code:'nita_transfert'};
 if(n.includes('amana'))return {label:'AmanaTa',code:'amana_transfert'};
 if(n.includes('airtel'))return {label:'Airtel Money',code:'airtel_money'};
 if(n.includes('zeyna'))return {label:'ZeynaCash',code:'zeyna_cash'};
 if(n.includes('zamani'))return {label:'Zamani Cash',code:'zamani_cash'};
 if(n.includes('moov'))return {label:'Moov Flooz',code:'moov_flooz'};
 return {label:v.slice(0,80),code:n.slice(0,60)||'other'};
}
function orderMethod(order){if(order?.provider==='moneyfusion')return 'MoneyFusion · paiement mobile';return String(order?.methodName||order?.method||'Moyen de paiement à confirmer');}
async function settleDepositCredit(db, userRef, uid, reference, order, provider) {
  const amount = Number(order?.amount), net = amount - DEPOSIT_FEE;
  if (!Number.isSafeInteger(amount) || amount < 500 || !Number.isSafeInteger(net) || net <= 0) throw new Error('Montant de dépôt invalide. Contacte le support sans repayer.');
  const now = Number(order?.verifiedAt) || Date.now();
  const credit = await userRef.transaction(current => {
    if (!current || current.banned === true) return;
    const refs = current.depositCreditReferences && typeof current.depositCreditReferences === 'object' ? current.depositCreditReferences : {};
    if (refs[reference]) return current;
    return { ...current, balance: Math.max(0, Number(current.balance) || 0) + net, depositCreditReferences: { ...refs, [reference]: now } };
  });
  if (!credit.committed || !credit.snapshot.exists()) throw new Error('Le crédit du dépôt n’a pas pu être confirmé. La transaction sera réessayée sans nouveau paiement.');
  const reqPath = `${DB_ROOT}/depositRequests/${uid}/${reference}`;
  await db.ref(reqPath).update({ status: 'approved', reviewedAt: now, reviewedBy: provider, creditedAmount: net, creditedAt: now, referenceExterne: reference });
  await notifyMember(db, uid, { title: "Dépôt confirmé", message: `${net.toLocaleString("fr-FR")} FCFA ont été crédités sur ton portefeuille MSDN après confirmation du paiement par ${provider}.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `deposit-credited:${reference}` }).catch(() => {});
  return { creditedAmount: net, alreadyCredited: Boolean(credit.snapshot.val()?.depositCreditReferences?.[reference] && Number(credit.snapshot.val()?.depositCreditReferences?.[reference]) !== now) };
}

async function settleMarketplacePurchase(db, order, buyerUid, reference) {
  const providerName=order.provider === 'moneyfusion' ? 'MoneyFusion' : 'KomiPay';
  const sellerUid=String(order.sellerUid||'');
  const productId=String(order.productId||'');
  const amount=Number(order.amount||0);
  if(!/^[A-Za-z0-9:_-]{6,160}$/.test(sellerUid)||sellerUid===buyerUid||!/^[A-Za-z0-9_-]{1,160}$/.test(productId)||!Number.isSafeInteger(amount)||amount<=0) throw new Error('Commande Marketplace invalide : validation du vendeur impossible.');
  const sellerRef=db.ref(`${DB_ROOT}/users/${sellerUid}`);
  const now=Date.now();
  const tx=await sellerRef.transaction(current=>{
    if(!current)return;
    const credits=current.marketplaceCreditReferences&&typeof current.marketplaceCreditReferences==='object'?current.marketplaceCreditReferences:{};
    if(credits[reference])return current;
    return {...current,balance:Math.max(0,Number(current.balance)||0)+amount,marketplaceCreditReferences:{...credits,[reference]:now}};
  });
  if(!tx.committed||!tx.snapshot.exists()) throw new Error('Le portefeuille du vendeur n’a pas pu être crédité. La commande sera retentée sans nouveau débit.');
  const sellerName=String(order.sellerName||'Vendeur MSDN').slice(0,120);
  const purchase={status:'paid',productId,title:String(order.productTitle||order.planName||'Produit MSDN').slice(0,120),sellerUid,sellerName,sellerWhatsapp:String(order.sellerWhatsapp||'').slice(0,24),productUrl:String(order.productUrl||'').slice(0,500),amount,currency:'XOF',referenceExterne:reference,method:orderMethod(order),methodCode:order.methodCode||null,purchasedAt:Number(order.verifiedAt)||now,verifiedBy:providerName,fulfillmentStatus:'contact_seller'};
  const sale={...purchase,buyerUid,buyerName:String(order.payerName||order.name||'Acheteur MSDN').slice(0,120),buyerEmail:String(order.email||'').slice(0,160)};
  const updates={};
  updates[`${DB_ROOT}/marketOrders/${buyerUid}/${reference}`]=purchase;
  updates[`${DB_ROOT}/marketSales/${sellerUid}/${reference}`]=sale;
  updates[`${DB_ROOT}/notifications/${sellerUid}/${reference}`]={id:reference,title:'Nouvelle vente confirmée',message:`${providerName} a confirmé une vente de ${amount} FCFA pour ${purchase.title}.`,type:'marketplace_sale',createdAt:now,read:false};
  updates[`${DB_ROOT}/notifications/${buyerUid}/${reference}`]={id:reference,title:'Achat confirmé',message:`Ton paiement pour ${purchase.title} est confirmé. Contacte le vendeur pour la livraison.`,type:'marketplace_purchase',createdAt:now,read:false};
  updates[`${DB_ROOT}/paymentOrders/${buyerUid}/${reference}/sellerCreditedAt`]=now;
  updates[`${DB_ROOT}/paymentOrders/${buyerUid}/${reference}/sellerCreditAmount`]=amount;
  await db.ref().update(updates);
  await Promise.all([
    pushToUid(db, sellerUid, { title: "Nouvelle vente confirmée", body: `${providerName} a confirmé une vente de ${amount} FCFA pour ${purchase.title}.`, url: "/utilisateur/" }).catch(() => {}),
    pushToUid(db, buyerUid, { title: "Achat confirmé", body: `Ton paiement pour ${purchase.title} est confirmé. Contacte le vendeur pour la livraison.`, url: "/utilisateur/" }).catch(() => {}),
    enqueueNotificationEmail(db, sellerUid, { title: "Nouvelle vente confirmée", message: `${providerName} a confirmé une vente de ${amount} FCFA pour ${purchase.title}.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `market-sale:${reference}` }).catch(() => {}),
    enqueueNotificationEmail(db, buyerUid, { title: "Achat confirmé", message: `Ton paiement pour ${purchase.title} est confirmé. Contacte le vendeur pour la livraison.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `market-purchase:${reference}` }).catch(() => {}),
  ]);
  return purchase;
}

async function activatePartnerRenewal(db, userRef, orderRef, order, uid, reference) {
  const providerName = order.provider === 'moneyfusion' ? 'MoneyFusion' : 'KomiPay';
  const fresh = (await userRef.get()).val() || {}
  if (fresh.banned === true) throw new Error("Compte bloqué : activation Partenaire suspendue, contacte le support.");
  if (String(fresh.planId || "").toLowerCase() !== "vip" || String(fresh.planStatus || "").toLowerCase() !== "active") {
    throw new Error("Le VIP doit être actif pour activer l’espace Partenaire. Le paiement est confirmé : contacte le support sans repayer.");
  }
  const app = (await db.ref(`${DB_ROOT}/partnerApplications/${uid}`).get()).val() || {};
  if (fresh.partnerStatus !== "approved" || app.status !== "approved" || fresh.partnerTrialUsed !== true) {
    throw new Error("Le dossier Partenaire n’est pas approuvé. Le paiement est confirmé : contacte le support sans repayer.");
  }
  let finalOrder = order || {};
  if (!Number(finalOrder.partnerExpiresAt)) {
    const now = Number(finalOrder.verifiedAt) || Date.now();
    const currentExpiry = Number(fresh.partnerPlan?.expiresAt || fresh.partnerExpiresAt) || 0;
    const base = Math.max(now, currentExpiry);
    const expiresAt = base + 30 * 24 * 60 * 60 * 1000;
    const lock = await orderRef.transaction(cur => {
      if (!cur || cur.status !== "paid" || cur.userUid !== uid) return;
      if (Number(cur.partnerExpiresAt)) return cur;
      cur.partnerActivatedAt = now;
      cur.partnerExpiresAt = expiresAt;
      return cur;
    });
    if (!lock.committed || !lock.snapshot.exists()) throw new Error("Impossible de sécuriser la période Partenaire. Le paiement reste enregistré : contacte le support sans repayer.");
    finalOrder = lock.snapshot.val() || finalOrder;
  }
  const activatedAt = Number(finalOrder.partnerActivatedAt) || Number(finalOrder.verifiedAt) || Date.now();
  const expiresAt = Number(finalOrder.partnerExpiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= activatedAt) throw new Error("Période Partenaire invalide. Contacte le support sans repayer.");
  await userRef.update({
    partnerStatus: "approved",
    partnerApproved: true,
    partnerVerifiedBadge: true,
    partnerActivatedAt: activatedAt,
    partnerExpiresAt: expiresAt,
    partnerPlan: { status: "active", activatedAt, expiresAt, referenceExterne: reference, amount: 4000, currency: "XOF", verifiedBy: providerName, updatedAt: Date.now() }
  });
  const renewalMessage = `${providerName} a confirmé ton renouvellement Partenaire pour 30 jours. Ton abonnement VIP reste inchangé.`;
  await db.ref(`${DB_ROOT}/notifications/${uid}/${reference}`).set({
    id: reference, title: "Espace Partenaire renouvelé", message: renewalMessage, type: "partner_subscription", createdAt: Date.now(), read: false
  });
  await Promise.all([
    pushToUid(db, uid, { title: "Espace Partenaire renouvelé", body: renewalMessage.slice(0, 160), url: "/utilisateur/" }).catch(() => {}),
    enqueueNotificationEmail(db, uid, { title: "Espace Partenaire renouvelé", message: renewalMessage, url: "/utilisateur/", app: "MSDN Membres", eventId: `partner-renewed:${reference}` }).catch(() => {}),
  ]);
  return { activatedAt, expiresAt };
}

function errCode(e){const m=String(e?.message||"");if(/Server Firebase non configuré/.test(m))return"FIREBASE_ENV_MANQUANTE";if(/Service account Firebase invalide/.test(m))return"FIREBASE_CLE_INVALIDE";if(/KomiPay non configurés/.test(m))return"KOMIPAY_ENV_MANQUANTE";return String(e?.code||e?.errorInfo?.code||"ERREUR_SERVEUR").slice(0,60)}
export default async function handler(req){
 if(req.method!=="POST")return json({message:"Méthode non autorisée."},405);
 try{
  const app=adminApp(),h=req.headers.get("authorization")||"",bearer=h.startsWith("Bearer ")?h.slice(7):"";if(!bearer)return json({message:"Authentification requise."},401);
  const user=await getAuth(app).verifyIdToken(bearer,true);if(user.email_verified!==true)return json({message:"Adresse e-mail non vérifiée."},403);
  const db=getDatabase(app);
  const statusRate = await hitRateLimit(db, "paymentStatus", user.uid, { limit: 30, windowMs: 60 * 1000 });
  if (!statusRate.allowed) return json({ ok: false, code: "PAYMENT_STATUS_RATE_LIMIT", message: "Trop de vérifications rapprochées. Attends une minute avant de réessayer." }, 429);
  const body=await req.json(),reference=String(body?.referenceExterne||"").trim();if(!/^MSDN-[A-Za-z0-9_-]{10,180}$/.test(reference))return json({message:"Référence de paiement invalide."},400);
  const rootRef=db.ref(DB_ROOT),userRef=db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}`),userSnap=await userRef.get(),profile=userSnap.val()||{};
  if(!userSnap.exists())return json({message:"Profil membre introuvable."},404);
  if(profile.banned===true)return json({message:"Compte bloqué. Contacte le support avant toute opération de paiement."},403);
  const orderRef=db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}paymentOrders/${user.uid}/${reference}`),snap=await orderRef.get();if(!snap.exists())return json({message:"Paiement introuvable."},404);
  let order=snap.val()||{};if(order.userUid!==user.uid)return json({message:"Accès refusé."},403);const providerName=order.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay";
  const createdAt=Number(order.createdAt)||0;
  if (createdAt > 0 && Date.now() - createdAt >= PAYMENT_EXPIRY_MS && !["paid","success","failed","rejected","refused","expired","cancelled","canceled"].includes(String(order.status||"").toLowerCase())) {
    const expiredAt=Date.now();
    // À l’échéance, on ferme immédiatement les commandes jamais transmises. Si le prestataire
    // a reçu la demande, on interroge encore son statut une fois : un paiement effectué à temps
    // mais confirmé avec retard doit pouvoir être crédité sans créer une seconde commande.
    const reachedProvider = Boolean(String(order.moneyfusionToken || order.referenceTransaction || order.providerInitiatedAt || "").trim());
    const stalePatch={status:"expired",providerTerminal:!reachedProvider,autoExpired:true,expiredAt,updatedAt:expiredAt,providerMessage:"Délai de 30 minutes dépassé. Vérification finale auprès du prestataire avant clôture. Si tu as été débité, ne repaie pas."};
    const lock=await orderRef.transaction(current=>{
      if(!current||["paid","success","failed","rejected","refused","expired","cancelled","canceled"].includes(String(current.status||"").toLowerCase()))return;
      return {...current,...stalePatch};
    });
    const fresh=lock.snapshot?.val()||{};
    if(fresh.status==="expired" && !reachedProvider){
      await db.ref(`${DB_ROOT}/paymentRequests/${user.uid}/${reference}`).update({status:"expired",...stalePatch}).catch(()=>{});
      if(fresh.purpose==="deposit")await db.ref(`${DB_ROOT}/depositRequests/${user.uid}/${reference}`).update({status:"expired",...stalePatch}).catch(()=>{});
      if(fresh.purpose==="campaign")await db.ref(`${DB_ROOT}/campaignRequests/${user.uid}/${reference}`).update({status:"expired",...stalePatch}).catch(()=>{});
      return json({ok:true,status:"expired",provider:providerName.toLowerCase(),createdAt:Number(fresh.createdAt)||createdAt,expiresAt:createdAt+PAYMENT_EXPIRY_MS,method:orderMethod(fresh),methodCode:fresh.methodCode||null,message:"Paiement non transmis au prestataire : commande expirée après 30 minutes. Tu peux créer une nouvelle commande."});
    }
    order=fresh;
  }
  if(order.status==="paid"){
    if (order.purpose === "deposit") {
      const settled = await settleDepositCredit(db, userRef, user.uid, reference, order, order.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay");
      return json({ ok:true, status:"paid", purpose:"deposit", creditedAmount:settled.creditedAmount, provider:order.provider||"komipay", message:`Dépôt confirmé. ${settled.creditedAmount} FCFA sont crédités sur ton portefeuille.` });
    }
    if(order.purpose==="campaign"){
      const verifiedAt=Number(order.verifiedAt)||Date.now();
      const campaignRequestRef=db.ref(`${DB_ROOT}/campaignRequests/${user.uid}/${reference}`);
      const campaignRequestSnap=await campaignRequestRef.get();
      const campaignRequest=campaignRequestSnap.val()||{};
      // Reprise idempotente : un paiement déjà confirmé doit pouvoir terminer sa publication
      // même si le Worker s'est arrêté après le verrou "paid".
      const publication=campaignUpdates(db,order,user.uid,verifiedAt,{
        campaignId:order.campaignId||campaignRequest.campaignId,
        taskId:order.taskId||campaignRequest.taskId
      });
      const paths={
        campaignConfig:`${DB_ROOT}/publicConfig/campaigns/${publication.campaignId}`,
        campaignPublic:`${DB_ROOT}/publicCampaigns/${publication.campaignId}`,
        taskConfig:`${DB_ROOT}/publicConfig/tasks/${publication.taskId}`,
        taskPublic:`${DB_ROOT}/publicTasks/${publication.taskId}`
      };
      const snaps=await Promise.all(Object.values(paths).map(path=>db.ref(path).get()));
      const [campaignConfig,campaignPublic,taskConfig,taskPublic]=snaps;
      const campaignValue=campaignConfig.val()||campaignPublic.val()||publication.campaign;
      const taskValue=taskConfig.val()||taskPublic.val()||publication.task;
      const repair={};
      if(!campaignConfig.exists())repair[paths.campaignConfig]=campaignValue;
      if(!campaignPublic.exists())repair[paths.campaignPublic]=campaignValue;
      if(!taskConfig.exists())repair[paths.taskConfig]=taskValue;
      if(!taskPublic.exists())repair[paths.taskPublic]=taskValue;
      repair[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/status`]="approved";
      repair[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/reviewedAt`]=verifiedAt;
      repair[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/reviewedBy`]=providerName;
      repair[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/verifiedAt`]=verifiedAt;
      repair[`${DB_ROOT}/paymentOrders/${user.uid}/${reference}/campaignId`]=publication.campaignId;
      repair[`${DB_ROOT}/paymentOrders/${user.uid}/${reference}/taskId`]=publication.taskId;
      if(campaignRequestSnap.exists()){
        repair[`${DB_ROOT}/campaignRequests/${user.uid}/${reference}/status`]="approved";
        repair[`${DB_ROOT}/campaignRequests/${user.uid}/${reference}/campaignId`]=publication.campaignId;
        repair[`${DB_ROOT}/campaignRequests/${user.uid}/${reference}/taskId`]=publication.taskId;
      }else{
        repair[`${DB_ROOT}/campaignRequests/${user.uid}/${reference}`]=publication.updates[`${DB_ROOT}/campaignRequests/${user.uid}/${reference}`];
      }
      if(!campaignConfig.exists()&&!campaignPublic.exists()&&!taskConfig.exists()&&!taskPublic.exists()){
        const notificationKey=Object.keys(publication.updates).find(key=>key.startsWith(`${DB_ROOT}/notifications/${user.uid}/`));
        if(notificationKey)repair[notificationKey]=publication.updates[notificationKey];
      }
      await db.ref().update(repair);
      await Promise.all([
        pushToUid(db, user.uid, { title: "Campagne publiée", body: `Ta campagne « ${publication.campaignTitle} » est publiée dans Diffuseur.`.slice(0, 160), url: "/utilisateur/" }).catch(() => {}),
        enqueueNotificationEmail(db, user.uid, { title: "Campagne publiée", message: `Paiement confirmé par ${providerName} : ta campagne « ${publication.campaignTitle} » est publiée dans Diffuseur.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `campaign-paid:${reference}` }).catch(() => {}),
      ]);
      return json({ok:true,status:"paid",purpose:"campaign",campaignId:publication.campaignId,taskId:publication.taskId,message:`✅ Paiement confirmé par ${providerName}. La campagne et sa mission sont publiées.`});
    }
    if(order.purpose==="partner_subscription"){
      const partner = await activatePartnerRenewal(db, userRef, orderRef, order, user.uid, reference);
      return json({ok:true,status:"paid",purpose:"partner_subscription",expiresAt:partner.expiresAt,message:"✅ Paiement confirmé. Ton espace Partenaire est renouvelé pour 30 jours. Ton VIP reste actif."});
    }
    if(order.purpose==="marketplace_product"){const purchase=await settleMarketplacePurchase(db,order,user.uid,reference);return json({ok:true,status:"paid",purpose:"marketplace_product",productId:purchase.productId,creditedAmount:purchase.amount,message:`✅ ${providerName} a confirmé ton achat. Le vendeur a été crédité dans son portefeuille MSDN. Contacte-le pour organiser la livraison.`});}
    if(order.purpose==="ai_access"){
      return json({message:"Les anciens packs IA séparés ne sont plus disponibles. Le Studio IA est désormais inclus uniquement avec un espace Partenaire actif. Le renouvellement Partenaire coûte 4 000 FCFA pour 30 jours."},410);
    }
    if(order.purpose==="ebook"){
      const ebookId=String(order.ebookId||"");
      if(!/^[A-Za-z0-9_-]{1,160}$/.test(ebookId))return json({message:"Référence de l’e-book invalide. Contacte le support."},409);
      const ownedRef=db.ref(`${DB_ROOT}/users/${user.uid}/ebookPurchases/${ebookId}`),owned=await ownedRef.get();
      let ebook=null;
      const paths=[`${DB_ROOT}/publicConfig/ebooks/${ebookId}`,`${DB_ROOT}/publicEbooks/${ebookId}`];
      for(const path of paths){const es=await db.ref(path).get();if(es.exists()){ebook=es.val();break;}}
      if(!ebook)return json({message:"E-book introuvable après confirmation du paiement. Contacte le support sans repayer."},409);
      if(!owned.exists()){
        const privateFile = (await db.ref(`${DB_ROOT}/privateEbooks/${ebookId}`).get()).val();
        if (privateFile?.fileUrl) ebook.fileUrl = privateFile.fileUrl;
        if(!ebook.fileUrl)return json({message:"Paiement confirmé, mais le fichier PDF est indisponible. Contacte le support sans repayer."},409);
        await ownedRef.set({status:"paid",ebookId,title:String(ebook.title||order.planName||"E-book").slice(0,120),amount:Number(order.amount)||0,currency:"XOF",referenceExterne:reference,method:orderMethod(order),methodCode:order.methodCode||null,purchasedAt:Number(order.verifiedAt)||Date.now(),verifiedBy: order.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay"});
      }
      if(!ebook.fileUrl){const privateFile=(await db.ref(`${DB_ROOT}/privateEbooks/${ebookId}`).get()).val();if(privateFile?.fileUrl)ebook.fileUrl=privateFile.fileUrl;}
      let emailDelivery=String((await ownedRef.child("emailDelivery").get()).val()?.status||"")==="sent"?"sent":"failed";
      if(emailDelivery!=="sent"&&user.email&&user.email_verified===true){
        try{
          const claim=await ownedRef.child("emailDelivery").transaction(cur=>{if(cur?.status==="sent")return;if(cur?.status==="sending"&&Date.now()-Number(cur.startedAt||0)<5*60*1000)return;return {status:"sending",startedAt:Date.now(),recipient:String(user.email).slice(0,254)}});
          if(!claim.committed){const state=(await ownedRef.child("emailDelivery").get()).val();emailDelivery=state?.status==="sent"?"sent":"sending";}else{
            const escMail=v=>String(v||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
            const title=String(owned.val()?.title||order.planName||"E-book MSDN").slice(0,120),url="https://msdn-membres.msdigitalnetwork.workers.dev/utilisateur/",attachment=await ebookPdfAttachment(ebook.fileUrl,title);
            await sendWithMemberGmail({db,attachments:attachment?[attachment]:[],to:user.email,subject:`MSDN — ton e-book « ${title} » est disponible`,text:`Bonjour ${user.name||""},\n\nTon paiement est confirmé. « ${title} » est disponible dans ta bibliothèque MSDN.${attachment?" Le PDF est joint à cet e-mail.":" Le PDF reste téléchargeable depuis ta bibliothèque."} Connecte-toi avec cette adresse e-mail, ouvre E-books, puis sélectionne le livre.\n\nRéférence : ${reference}\n${url}`,html:`<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0b1f44"><h2>Paiement confirmé</h2><p>Bonjour ${escMail(user.name||"")},</p><p>Ton achat de <strong>${escMail(title)}</strong> est confirmé.</p><p>Le PDF est disponible dans ta bibliothèque MSDN. Connecte-toi avec cette adresse e-mail, ouvre <strong>E-books</strong>, puis sélectionne ton livre pour télécharger le fichier.</p><p><a href="${url}" style="display:inline-block;background:#155eef;color:#fff;padding:13px 20px;border-radius:9px;text-decoration:none">Accéder à ma bibliothèque</a></p><p style="font-size:12px;color:#526987">Référence : ${escMail(reference)}<br>MS DIGITAL NETWORK</p></div>`});
            await ownedRef.child("emailDelivery").set({status:"sent",sentAt:Date.now(),recipient:user.email});emailDelivery="sent";
          }
        }catch(mailError){await ownedRef.child("emailDelivery").set({status:"failed",failedAt:Date.now(),reason:String(mailError?.message||mailError).slice(0,120),recipient:String(user.email).slice(0,254)}).catch(()=>{});emailDelivery="failed";console.error("ebook-delivery-email",String(mailError?.message||mailError).slice(0,120));}
      }
      const deliveryMessage=emailDelivery==="sent"?"Un e-mail de téléchargement a été envoyé.":"L’e-mail n’a pas pu être envoyé ; le PDF reste accessible dans ta bibliothèque MSDN.";
      return json({ok:true,status:"paid",purpose:"ebook",ebookId,emailDelivery,method:orderMethod(order),methodCode:order.methodCode||null,message:`✅ Paiement confirmé par ${order.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay"}. Ton e-book est accessible dans ta bibliothèque. ${deliveryMessage}`});
    }
    const recent=Number(order.verifiedAt)>Date.now()-24*60*60*1000,stuck=recent&&(order.purpose==="pass"||!order.purpose)&&String(profile.planStatus||"").toLowerCase()!=="active";return json({ok:true,status:"paid",passName:order.planName,method:orderMethod(order),methodCode:order.methodCode||null,activationPending:stuck||undefined,message:stuck?`⚠️ Paiement confirmé par ${providerName}, mais ton Pass n’apparaît pas encore actif. Ne repaie pas : contacte le support en indiquant la référence ${reference}.`:"✅ Payé : ce paiement est déjà confirmé."});
  }
  // Un refus enregistré à l'initiation n'a pas besoin d'une seconde interrogation.
  // Refus automatique avec référence KomiPay (ancienne règle des 30 min) : on revérifie auprès de KomiPay au lieu de figer le refus.
  if((order.status==="expired"||order.status==="failed")&&order.providerTerminal===true&&!(order.autoExpired===true&&order.provider!=="moneyfusion"&&komipayStatusReference(order)))return json({ok:true,status:order.status==="expired"?"expired":"failed",method:orderMethod(order),methodCode:order.methodCode||null,message:String(order.providerMessage||(order.status==="expired"?"Paiement expiré après 30 minutes sans confirmation. Tu peux créer une nouvelle commande.":`Paiement refusé explicitement par ${providerName}. Aucun Pass n’a été activé.`)).slice(0,240)});
  if(order.status==="failed"||order.status==="expired"){
    const reopenedAt=Date.now(),mirrorUpdates={};
    mirrorUpdates[`${DB_ROOT}/paymentOrders/${user.uid}/${reference}`]={...order,status:"pending",providerTerminal:false,verificationRequired:true,manualReviewRequired:true,reviewReopenedAt:reopenedAt};
    mirrorUpdates[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/status`]="pending";
    mirrorUpdates[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/verificationRequired`]=true;
    mirrorUpdates[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/manualReviewRequired`]=true;
    if(order.purpose==="campaign")mirrorUpdates[`${DB_ROOT}/campaignRequests/${user.uid}/${reference}/status`]="pending";
    if(order.purpose==="deposit")mirrorUpdates[`${DB_ROOT}/depositRequests/${user.uid}/${reference}/status`]="pending";
    await db.ref().update(mirrorUpdates);
    order.status="pending";
  }
  if(order.status!=="pending")return json({message:"État de paiement non traitable."},409);
  const cardMethod = ["bank_card","visa","mastercard"].includes(String(order.methodCode||""));
  // KomiPay accepte reference_transaction ou notre reference_externe MSDN.
  const komipayCheckReference = komipayStatusReference(order);
  if(order.provider !== "moneyfusion" && !komipayCheckReference){
    await orderRef.update({status:"pending",lastCheckedAt:Date.now()});
    const card=["bank_card","visa","mastercard"].includes(String(order.methodCode||""));
    const missingReferenceMessage = card
      ? "⏳ Aucune référence_transaction ni référence_externe exploitable n’est disponible pour cette commande. Le paiement reste en attente et aucun Pass n’est activé. Ne repaie pas. Contacte le support KomiPay et MSDN avec la référence MSDN, le montant exact et l’heure de l’opération."
      : "⏳ Aucune référence technique exploitable n’est disponible. La commande reste en attente. Ne relance pas le paiement; contacte le support MSDN/KomiPay avec la référence MSDN, le montant exact et l’heure de l’opération.";
    return json({ok:true,status:"pending",method:orderMethod(order),methodCode:order.methodCode||null,referenceMissing:true,verificationAvailable:false,diagnostic:paymentDiagnostic(order.providerSummary),message:missingReferenceMessage});
  }
  let sr,sd={};
  const methodSupportsStatus=supportsTransactionStatus(order.methodCode)||(order.gateway===true&&Boolean(komipayStatusReference(order)));
  if(order.provider === "moneyfusion") {
    const statusUrl = moneyfusionStatusUrl(order.moneyfusionToken);
    if (!statusUrl) {
      const canSwitchPayment = order.initiationUnknown === true && !order.redirectUrl && !order.providerInitiatedAt
        && !order.alternatePaymentAttemptReference && Date.now() - createdAt >= 45_000
        && Date.now() - createdAt < 30 * 60 * 1000
        && ["pass", "partner_subscription", "ebook"].includes(String(order.purpose || "pass"));
      const message = order.initiationUnknown
        ? "MoneyFusion n’a pas renvoyé de lien de paiement. Si aucun débit n’a eu lieu, tu peux choisir MyNITA ou AmanaTa ci-dessous ; si tu as été débité, ne recommence pas et contacte le support."
        : "Le jeton MoneyFusion est manquant ou invalide. La commande reste en attente ; contacte le support sans repayer.";
      return json({ ok: true, status: "pending", provider: "moneyfusion", purpose: order.purpose || null, planId: order.planId || null, ebookId: order.purpose === "ebook" ? order.ebookId || null : null, initiationUnknown: order.initiationUnknown === true, canSwitchPayment, amount: Number(order.chargedAmount || order.amount) || 0, verificationAvailable: false, message });
    }
    let raw = {};
    try {
      sr = await moneyfusionGet(statusUrl);
      raw = await readProviderJson(sr);
      if (!sr.ok) {
        const alternate = statusUrl.replace("https://pay.moneyfusion.net/", "https://www.pay.moneyfusion.net/");
        if (alternate !== statusUrl) { sr = await moneyfusionGet(alternate, { timeoutMs: 10000 }); raw = await readProviderJson(sr); }
      }
    } catch (error) {
      await orderRef.update({ lastCheckedAt: Date.now(), providerCheckTimeout: true });
      return json({ ok: true, status: "pending", provider: "moneyfusion", amount: Number(order.chargedAmount || order.amount) || 0, message: "MoneyFusion n’est pas joignable pour le moment. Ne relance pas le paiement ; une nouvelle vérification sera possible." });
    }
    const verified = moneyfusionVerifiedData(raw, { httpOk: Boolean(sr?.ok) });
    if (!verified.ok) {
      await orderRef.update({ lastCheckedAt: Date.now(), moneyfusionCheckUnavailable: true, moneyfusionCheckReason: verified.reason });
      return json({ ok: true, status: "pending", provider: "moneyfusion", amount: Number(order.chargedAmount || order.amount) || 0, verificationAvailable: false, message: "MoneyFusion n’a pas fourni de confirmation exploitable. Le paiement reste en attente ; aucun crédit ni refus automatique n’a été effectué. Réessaie la vérification plus tard sans repayer." });
    }
    const fusion = verified.data;
    const check = moneyfusionMatchesOrder(fusion, order, reference);
    if (!check.ok) {
      // Une incohérence de données est mise en revue : elle ne prouve pas un échec
      // financier. Seul un statut négatif explicite d'une réponse officielle
      // correspondant exactement à la commande peut clôturer le paiement.
      await orderRef.update({ status: "pending", lastCheckedAt: Date.now(), moneyfusionValidation: check.reason, moneyfusionManualReviewRequired: true, moneyfusionSummary: moneyfusionSummary(fusion), updatedAt: Date.now() });
      const amountMessage = check.reason === 'amount_unavailable'
        ? `MoneyFusion n’a pas encore communiqué le montant vérifiable de cette commande (attendu ${check.expected} FCFA). Le statut reste en attente ; aucun crédit n’a été effectué. Ne repaie pas et réessaie la vérification plus tard.`
        : `La réponse MoneyFusion ne correspond pas exactement à cette commande (motif : ${check.reason}${check.expected!==undefined?", attendu "+check.expected+", reçu "+check.actual:""}). Aucun crédit n’a été effectué. Ne repaie pas ; envoie cette référence au support.`;
      return json({ ok: true, status: "pending", provider: "moneyfusion", amount: Number(order.chargedAmount || order.amount) || 0, expectedAmount: check.expected, receivedAmount: Number.isFinite(check.actual) ? check.actual : null, method: 'MoneyFusion · paiement mobile', methodCode: 'moneyfusion', moneyfusion: moneyfusionSummary(fusion), manualReviewRequired: true, message: amountMessage });
    }
    const fusionDecision = moneyfusionStatusDecision(fusion.statut);
    sd = { code: sr?.status || 200, statut: true, data: { transactionStatus: fusionDecision === "success" ? "Success" : fusionDecision === "failed" ? "Failed" : "Pending" }, moneyfusion: moneyfusionSummary(fusion) };
    await orderRef.update({ lastCheckedAt: Date.now(), moneyfusionStatus: String(fusion.statut || "").slice(0, 40), moneyfusionSummary: moneyfusionSummary(fusion) });
  } else if(order.initialStatusConfirmed===true&&!methodSupportsStatus){
    // Seulement pour les méthodes sans route de statut : dès que KomiPay permet de vérifier,
    // la confirmation vient de check-transaction-status, jamais de la réponse d’initiation.
    // Réponse API B2C précédente : KomiPay a renvoyé explicitement « paiement effectué avec succès »
    // et une référence de transaction. Cette preuve serveur est conservée sans stocker les données carte.
    sr={ok:true,status:200};sd={code:200,statut:true,message:"Confirmation explicite du paiement reçue de KomiPay lors de l’initiation.",data:{transactionStatus:"Success"}};
  }else if(!methodSupportsStatus){
    // Airtel/Moov/Zamani : aucune route de statut n'est documentée par KomiPay.
    // Surtout ne pas interpréter une erreur d'API comme un rejet du paiement.
    await orderRef.update({status:"pending",lastCheckedAt:Date.now(),statusCheckUnsupported:true});
    return json({ok:true,status:"pending",method:orderMethod(order),methodCode:order.methodCode||null,diagnostic:paymentDiagnostic(order.providerSummary),message:"⏳ Cette méthode ne dispose pas d’un endpoint de vérification de statut documenté dans l’API KomiPay. La commande reste en attente : aucun Pass n’est activé sans confirmation explicite. Contacte le support MSDN avec la référence KomiPay si le paiement a été débité."});
  }else{
    const apiKey=env("KOMIPAY_","API_KEY"),login=env("KOMIPAY_","LOGIN"),password=env("KOMIPAY_","PASSWORD");if(!apiKey||!login||!password)throw new Error("Identifiants KomiPay non configurés");
    const requestedEnv=order.komipayEnvironment==="sandbox"?"sandbox":"live";
    if(!requestedEnv)return json({message:"Environnement KomiPay invalide pour cette commande. Contacte le support sans relancer le paiement."},503);
    const sandbox=requestedEnv==="sandbox";
    const base=sandbox?(env("KOMIPAY_","SANDBOX_BASE_URL")||"http://sandbox.komipay.com:8181/APIs/mobile_money.php/customers-api-kp/v1"):(env("KOMIPAY_","LIVE_BASE_URL")||"https://www.komipay.com/APIs/mobile_money.php/customers-api-kp/v1");
    const tokenUrl=sandbox?(env("KOMIPAY_","SANDBOX_TOKEN_URL")||"http://sandbox.komipay.com:8181/APIs/mobile_money.php/generateToken"):(env("KOMIPAY_","LIVE_TOKEN_URL")||"https://www.komipay.com/APIs/mobile_money.php/generateToken");
    const tr=await fetch(tokenUrl,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({login,password,api_key:apiKey}),signal:AbortSignal.timeout(15000)}),td=await readProviderJson(tr),token=String(td?.token||td?.access_token||"").trim();if(!tr.ok||td?.statut!==true||Number(td?.code)!==200||!token)return json({message:String(td?.message||"Impossible d'obtenir le jeton KomiPay.").slice(0,220)},502);
    // KomiPay peut maintenir check-transaction-status en attente jusqu’à cinq minutes,
    // alors qu’une fonction serveur a une durée limitée. On interrompt l’appel avant la limite.
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),9000);
    try{
      // reference_transaction en priorité ; sinon la référence externe MSDN, sous les deux formes acceptées par KomiPay.
      for(const statusBody of komipayStatusRequestBodies(apiKey,order)){
        sr=await fetch(`${base}/check-transaction-status`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify(statusBody),signal:controller.signal});sd=await readProviderJson(sr);
        if(!statusLookupMiss(sd))break;
      }
    }
    catch(err){if(err?.name==="AbortError"){await orderRef.update({status:"pending",lastCheckedAt:Date.now(),statusCheckTimeout:true});return json({ok:true,status:"pending",method:orderMethod(order),methodCode:order.methodCode||null,diagnostic:paymentDiagnostic(order.providerSummary),message:"⏳ KomiPay n’a pas encore confirmé le paiement. Valide-le dans ton application mobile money ou termine l’authentification bancaire, puis vérifie à nouveau."});}throw err;}
    finally{clearTimeout(timeout)}
  }
  // Uniquement un état transactionnel explicite permet de conclure. Une erreur
  // API (notamment une méthode que le point de statut ne prend pas en charge)
  // reste en attente et ne déclenche jamais l'activation ni le refus automatique.
  const decision = paymentStatusDecision(sd, { httpOk: sr.ok });
  if (decision === "pending" && order.autoExpired === true) {
    const expiredAt=Date.now();
    const message="Paiement non confirmé par le prestataire dans le délai de 30 minutes. La commande est expirée ; aucun Pass ni crédit n’a été activé.";
    await orderRef.update({status:"expired",providerTerminal:true,autoExpired:true,expiredAt,updatedAt:expiredAt,providerMessage:message,statusResponse:safePaymentStatusSummary(sd,expiredAt)});
    await db.ref(`${DB_ROOT}/paymentRequests/${user.uid}/${reference}`).update({status:"expired",providerTerminal:true,autoExpired:true,expiredAt,updatedAt:expiredAt,providerMessage:message}).catch(()=>{});
    if(order.purpose==="deposit")await db.ref(`${DB_ROOT}/depositRequests/${user.uid}/${reference}`).update({status:"expired",expiredAt,updatedAt:expiredAt,providerMessage:message}).catch(()=>{});
    if(order.purpose==="campaign")await db.ref(`${DB_ROOT}/campaignRequests/${user.uid}/${reference}`).update({status:"expired",expiredAt,updatedAt:expiredAt,providerMessage:message}).catch(()=>{});
    await notifyMember(db, user.uid, { title: "Paiement expiré", message: `Le prestataire n’a pas confirmé le paiement ${reference} dans les 30 minutes. Aucun Pass ni crédit n’a été activé.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `payment-expired:${reference}` }).catch(() => {});
    return json({ok:true,status:"expired",provider:order.provider||"komipay",createdAt,expiresAt:createdAt+PAYMENT_EXPIRY_MS,method:orderMethod(order),methodCode:order.methodCode||null,message});
  }
  // Si KomiPay renvoie le montant total dans le statut carte, il doit correspondre
  // au montant exact débité attendu. Une incohérence reste en revue et ne crédite rien.
  if (decision === "success" && cardMethod) {
    const amountCheck = verifyCardAmount(sd, order.chargedAmount || order.amount);
    if (!amountCheck.ok) {
      const unverified = amountCheck.reason === 'reported_amount_missing';
      await orderRef.update({ status: "pending", lastCheckedAt: Date.now(), cardAmountMismatch: !unverified, cardAmountUnverified: unverified, cardReportedAmount: amountCheck.reported, cardExpectedAmount: amountCheck.expected, manualReviewRequired: true });
      const detail = unverified ? `KomiPay n’a pas communiqué le montant vérifiable de cette transaction (attendu ${amountCheck.expected ?? 'inconnu'} FCFA).` : `KomiPay indique un montant différent de la commande (attendu ${amountCheck.expected ?? 'inconnu'} FCFA${amountCheck.reported === null ? '' : `, reçu ${amountCheck.reported} FCFA`}).`;
      return json({ ok: true, status: "pending", provider: "komipay", amount: amountCheck.expected, expectedAmount: amountCheck.expected, receivedAmount: amountCheck.reported, method: orderMethod(order), methodCode: order.methodCode || null, manualReviewRequired: true, message: `${detail} Aucun achat ni Pass n’a été activé. Le support doit vérifier cette transaction ; ne repaie pas.` });
    }
  }
  const txStatus = String(sd?.data?.transactionStatus ?? sd?.transactionStatus ?? sd?.data?.etat ?? sd?.etat ?? sd?.data?.state ?? sd?.state ?? sd?.data?.status ?? sd?.status ?? "").trim().toUpperCase();
  const methodInfo=paymentMethodFrom(sd);
  if(methodInfo){order.method=methodInfo.label;order.methodName=methodInfo.label;order.methodCode=methodInfo.code;order.methodVerifiedAt=Date.now();await orderRef.update({method:methodInfo.label,methodName:methodInfo.label,methodCode:methodInfo.code,methodVerifiedAt:order.methodVerifiedAt});}
  const success = decision === "success";
  const failed = decision === "failed";
  if(success&&order.purpose==="partner_subscription"){
    const now = Date.now();
    const fresh = (await userRef.get()).val() || {};
    if (fresh.banned === true) return json({message:"Paiement confirmé, mais le compte est bloqué. Contacte le support sans repayer."},403);
    if (String(fresh.planId || "").toLowerCase() !== "vip" || String(fresh.planStatus || "").toLowerCase() !== "active") return json({message:"Paiement confirmé, mais un VIP actif est nécessaire pour réactiver l’espace Partenaire. Contacte le support sans repayer."},409);
    const app = (await db.ref(`${DB_ROOT}/partnerApplications/${user.uid}`).get()).val() || {};
    if (fresh.partnerStatus !== "approved" || app.status !== "approved" || fresh.partnerTrialUsed !== true) return json({message:"Paiement confirmé, mais le dossier Partenaire n’est pas approuvé. Contacte le support sans repayer."},409);
    const currentExpiry = Number(fresh.partnerPlan?.expiresAt || fresh.partnerExpiresAt) || 0;
    const expiresAt = Math.max(now, currentExpiry) + 30*24*60*60*1000;
    const lock = await orderRef.transaction(cur=>{if(cur===null||cur.userUid!==user.uid||cur.status!=="pending"&&cur.status!=="failed")return;cur.status="paid";cur.updatedAt=now;cur.statusResponse=safePaymentStatusSummary(sd,now);cur.verifiedBy=providerName;cur.verifiedAt=now;cur.partnerActivatedAt=now;cur.partnerExpiresAt=expiresAt;return cur;});
    if(!lock.committed||!lock.snapshot.exists()||lock.snapshot.val()?.status!=="paid")return json({message:"Cette réactivation a déjà été traitée. Vérifie ton espace avant de repayer."},409);
    const partner = await activatePartnerRenewal(db,userRef,orderRef,lock.snapshot.val(),user.uid,reference);
    await db.ref(`${DB_ROOT}/paymentRequests/${user.uid}/${reference}`).update({status:"approved",reviewedAt:now,reviewedBy:providerName,verifiedAt:now}).catch(()=>{});
    return json({ok:true,status:"paid",provider:order.provider||"komipay",amount:Number(order.chargedAmount||order.amount)||0,moneyfusion:sd.moneyfusion||undefined,purpose:"partner_subscription",expiresAt:partner.expiresAt,message:`✅ Paiement confirmé par ${order.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay"}. Ton espace Partenaire est réactivé pour 30 jours. Ton VIP reste actif.`});
  }
  if(success&&order.purpose==="marketplace_product"){
    const now=Date.now();
    const lock=await orderRef.transaction(cur=>{if(cur===null||cur.userUid!==user.uid||cur.status!=="pending"&&cur.status!=="failed")return;cur.status="paid";cur.updatedAt=now;cur.statusResponse=safePaymentStatusSummary(sd,now);cur.verifiedBy=providerName;cur.verifiedAt=now;return cur;});
    if(!lock.committed||!lock.snapshot.exists()||lock.snapshot.val()?.status!=="paid")return json({message:"Cet achat a déjà été traité. Vérifie ton historique avant de repayer."},409);
    const purchase=await settleMarketplacePurchase(db,lock.snapshot.val()||order,user.uid,reference);
    await db.ref(`${DB_ROOT}/paymentRequests/${user.uid}/${reference}`).update({status:"approved",reviewedAt:now,reviewedBy:providerName,creditedSellerUid:purchase.sellerUid}).catch(()=>{});
    return json({ok:true,status:"paid",provider:order.provider||"komipay",amount:Number(order.chargedAmount||order.amount)||0,moneyfusion:sd.moneyfusion||undefined,purpose:"marketplace_product",productId:purchase.productId,creditedAmount:purchase.amount,message:"✅ Paiement KomiPay confirmé. Le vendeur a été crédité dans son portefeuille MSDN. Contacte-le pour organiser la livraison."});
  }
  if(success&&order.purpose==="ai_access"){
    return json({message:"Les paiements IA séparés ne sont plus acceptés. Active ou renouvelle ton espace Partenaire pour bénéficier du Studio IA."},410);
  }
  if(success&&order.purpose==="campaign"){
    const now=Date.now();
    const lock=await orderRef.transaction(cur=>{if(cur===null)return cur;if(cur.userUid!==user.uid||cur.status!=="pending"&&cur.status!=="failed")return;cur.status="paid";cur.updatedAt=now;cur.statusResponse=safePaymentStatusSummary(sd, now);cur.verifiedBy=providerName;cur.verifiedAt=now;return cur;});
    if(!lock.committed||!lock.snapshot.exists()||lock.snapshot.val()?.status!=="paid")return json({message:"Cette campagne a déjà été traitée."},409);
    let campaignTitle = "ta campagne";
    try{const cu=campaignUpdates(db,order,user.uid,now);campaignTitle=cu.campaignTitle||campaignTitle;cu.updates[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/status`]="approved";cu.updates[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/reviewedAt`]=now;cu.updates[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/reviewedBy`]=providerName;cu.updates[`${DB_ROOT}/paymentRequests/${user.uid}/${reference}/verifiedAt`]=now;await db.ref().update(cu.updates)}catch(err){await orderRef.update({status:"pending"}).catch(()=>{});throw err}
    await Promise.all([
      pushToUid(db, user.uid, { title: "Campagne publiée", body: `Ta campagne « ${campaignTitle} » est publiée dans Diffuseur.`.slice(0, 160), url: "/utilisateur/" }).catch(() => {}),
      enqueueNotificationEmail(db, user.uid, { title: "Campagne publiée", message: `Paiement confirmé par ${providerName} : ta campagne « ${campaignTitle} » est publiée dans Diffuseur.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `campaign-paid:${reference}` }).catch(() => {}),
    ]);
    return json({ok:true,status:"paid",provider:order.provider||"komipay",amount:Number(order.chargedAmount||order.amount)||0,moneyfusion:sd.moneyfusion||undefined,purpose:"campaign",method:orderMethod(order),methodCode:order.methodCode||null,message:`✅ Payé : ${providerName} a confirmé le paiement. Ta campagne est publiée automatiquement.`});
  }
  if(success&&order.purpose==="ebook"){
    const now=Date.now();
    const lock=await orderRef.transaction(cur=>{if(cur===null||cur.userUid!==user.uid||cur.status!=="pending"&&cur.status!=="failed")return;cur.status="paid";cur.updatedAt=now;cur.statusResponse=safePaymentStatusSummary(sd,now);cur.verifiedBy=providerName;cur.verifiedAt=now;return cur;});
    if(!lock.committed||!lock.snapshot.exists()||lock.snapshot.val()?.status!=="paid")return json({message:"Cet achat a déjà été traité."},409);
    const ebookId=String(order.ebookId||"");
    if(!/^[A-Za-z0-9_-]{1,160}$/.test(ebookId)){await orderRef.update({status:"pending"});return json({message:"Référence de l’e-book invalide. Contacte le support."},409);}
    const paths=[`${DB_ROOT}/publicConfig/ebooks/${ebookId}`,`${DB_ROOT}/publicEbooks/${ebookId}`];let ebook=null;for(const path of paths){const es=await db.ref(path).get();if(es.exists()){ebook=es.val();break;}}
    // Les PDF payants sont volontairement absents des nœuds publics : lire le fichier privé après confirmation KomiPay.
    const privateFile=(await db.ref(`${DB_ROOT}/privateEbooks/${ebookId}`).get()).val()||{};
    const protectedFileUrl=String(privateFile.fileUrl||ebook?.fileUrl||"");
    if(!ebook||!protectedFileUrl){await orderRef.update({status:"pending"}).catch(()=>{});return json({message:"Paiement confirmé, mais le fichier de l’e-book est indisponible. Contacte le support sans repayer."},409);}
    const purchase={status:"paid",ebookId,title:String(ebook.title||order.planName||"E-book").slice(0,120),amount:Number(order.amount)||0,currency:"XOF",referenceExterne:reference,method:orderMethod(order),methodCode:order.methodCode||null,purchasedAt:now,verifiedBy: order.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay"};
    const purchaseRef=db.ref(`${DB_ROOT}/users/${user.uid}/ebookPurchases/${ebookId}`);
    await purchaseRef.set(purchase);
    let emailDelivery="failed";
    if(user.email && user.email_verified===true){
      try{
        const claim=await purchaseRef.child("emailDelivery").transaction(cur=>{if(cur?.status==="sent")return;if(cur?.status==="sending"&&Date.now()-Number(cur.startedAt||0)<5*60*1000)return;return {status:"sending",startedAt:Date.now(),recipient:String(user.email).slice(0,254)}});
        if(!claim.committed){const state=(await purchaseRef.child("emailDelivery").get()).val();emailDelivery=state?.status==="sent"?"sent":"sending";}else{
          const escMail=v=>String(v||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
          const title=String(ebook.title||order.planName||"E-book MSDN").slice(0,120),url="https://msdn-membres.msdigitalnetwork.workers.dev/utilisateur/",attachment=await ebookPdfAttachment(protectedFileUrl,title);
          await sendWithMemberGmail({db,attachments:attachment?[attachment]:[],to:user.email,subject:`MSDN — ton e-book « ${title} » est disponible`,text:`Bonjour ${user.name||""},\n\nTon paiement est confirmé. « ${title} » est disponible dans ta bibliothèque MSDN.${attachment?" Le PDF est joint à cet e-mail.":" Le PDF reste téléchargeable depuis ta bibliothèque."} Connecte-toi avec cette adresse e-mail, ouvre E-books, puis sélectionne le livre.\n\nRéférence : ${reference}\n${url}`,html:`<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0b1f44"><h2>Paiement confirmé</h2><p>Bonjour ${escMail(user.name||"")},</p><p>Ton achat de <strong>${escMail(title)}</strong> est confirmé.</p><p>Le PDF est disponible dans ta bibliothèque MSDN. Connecte-toi avec cette adresse e-mail, ouvre <strong>E-books</strong>, puis sélectionne ton livre pour télécharger le fichier.</p><p><a href="${url}" style="display:inline-block;background:#155eef;color:#fff;padding:13px 20px;border-radius:9px;text-decoration:none">Accéder à ma bibliothèque</a></p><p style="font-size:12px;color:#526987">Référence : ${escMail(reference)}<br>MS DIGITAL NETWORK</p></div>`});
          await purchaseRef.child("emailDelivery").set({status:"sent",sentAt:Date.now(),recipient:user.email});emailDelivery="sent";
        }
      }catch(mailError){await purchaseRef.child("emailDelivery").set({status:"failed",failedAt:Date.now(),reason:String(mailError?.message||mailError).slice(0,120),recipient:String(user.email).slice(0,254)}).catch(()=>{});console.error("ebook-delivery-email",String(mailError?.message||mailError).slice(0,120));}
    }else{await purchaseRef.child("emailDelivery").set({status:"failed",reason:"VERIFIED_EMAIL_REQUIRED"}).catch(()=>{});}
    const deliveryMessage=emailDelivery==="sent"?"Un e-mail avec les instructions de téléchargement a été envoyé.":"L’e-mail n’a pas pu être envoyé ; le PDF reste accessible dans ta bibliothèque MSDN.";
    return json({ok:true,status:"paid",provider:order.provider||"komipay",amount:Number(order.chargedAmount||order.amount)||0,moneyfusion:sd.moneyfusion||undefined,purpose:"ebook",ebookId,emailDelivery,method:orderMethod(order),message:`✅ Paiement confirmé par ${providerName}. Ton e-book est accessible dans ta bibliothèque. ${deliveryMessage}`});
  }
  if(success&&order.purpose==="deposit"){
    const now=Date.now();
    const lock=await orderRef.transaction(cur=>{if(cur===null)return cur;if(cur.userUid!==user.uid||!['pending','failed','paid'].includes(String(cur.status||'')))return;cur.status="paid";cur.updatedAt=now;cur.statusResponse=safePaymentStatusSummary(sd, now);cur.verifiedBy=order.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay";cur.verifiedAt=Number(cur.verifiedAt)||now;return cur;});
    if(!lock.committed||!lock.snapshot.exists()||lock.snapshot.val()?.status!=="paid")return json({message:"Ce dépôt a déjà été traité ou nécessite une vérification."},409);
    const settled=await settleDepositCredit(db,userRef,user.uid,reference,lock.snapshot.val(),order.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay");
    return json({ok:true,status:"paid",provider:order.provider||"komipay",amount:Number(order.chargedAmount||order.amount)||0,moneyfusion:sd.moneyfusion||undefined,purpose:"deposit",creditedAmount:settled.creditedAmount,method:orderMethod(order),methodCode:order.methodCode||null,message:`Dépôt confirmé. ${settled.creditedAmount} FCFA ont été crédités sur ton portefeuille.`});
  }
  if(success){
    const rank={starter:1,vip:2},currentRank=String(profile.planStatus||"").toLowerCase()==="active"?(rank[normPlan(profile.planId||profile.planName)]||0):0,orderRank=rank[String(order.planId||"").toLowerCase()]||0;
    if(currentRank>0&&orderRank<=currentRank)return json({message:`Ton Pass ${profile.planName||profile.planId||"actuel"} est déjà actif. Cette transaction ne peut pas l’abaisser ni le remplacer.`},409);
    const now=Date.now();
    const fresh=(await userRef.get()).val()||{};
    if(fresh.banned===true)return json({message:"Compte bloqué. Contacte le support avant toute opération de paiement."},403);
    const liveRank=String(fresh.planStatus||"").toLowerCase()==="active"?(rank[normPlan(fresh.planId||fresh.planName)]||0):0;
    // Verrou atomique sur la seule commande : un seul appel peut passer de pending à paid.
    // Le cas null (aucune valeur en cache) est géré pour que le SDK relance avec la vraie valeur.
    const lock=await orderRef.transaction(cur=>{if(cur===null)return cur;if(cur.userUid!==user.uid||cur.status!=="pending"&&cur.status!=="failed")return;cur.status="paid";cur.updatedAt=now;cur.statusResponse=safePaymentStatusSummary(sd, now);cur.verifiedBy=providerName;cur.verifiedAt=now;return cur;});
    if(!lock.committed||!lock.snapshot.exists()||lock.snapshot.val()?.status!=="paid")return json({message:"Le paiement a changé entre-temps ou ne peut plus activer ce Pass."},409);
    try{
      const reqPath=`${DB_ROOT ? DB_ROOT + "/" : ""}paymentRequests/${user.uid}/${reference}`,updates={};
      updates[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/planId`]=order.planId;
      updates[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/planName`]=order.planName;
      updates[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/planStatus`]="active";
      updates[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/passActivatedAt`]=now;
      { const pc=(await db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}publicConfig/passPlans/${order.planId}`).get()).val()||{}; updates[`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/planAccess`]=Array.isArray(pc.access)?pc.access:null; }
      if((await db.ref(reqPath).get()).exists()){updates[`${reqPath}/status`]="approved";updates[`${reqPath}/reviewedAt`]=now;updates[`${reqPath}/reviewedBy`]=providerName;updates[`${reqPath}/verifiedAt`]=now;}
      // Aucun bonus de recrutement n’est versé sur l’achat d’un Pass.
      await db.ref().update(updates);
    }catch(err){await orderRef.update({status:"pending"}).catch(()=>{});throw err;}
    // Commission de parrainage (une seule fois par référence) : n'empêche jamais l'activation du Pass.
    try{const {creditReferralCommission}=await import("./_commission-credit.js");const refSnap=(await db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}users/${user.uid}/referrerUid`).get()).val();await creditReferralCommission(db,{root:DB_ROOT||"msdn/v3",reference:order.reference||reference,buyerUid:user.uid,referrerUid:refSnap,planId:order.planId,amount:order.amount,channel:order.provider === "moneyfusion" ? "moneyfusion" : "komipay"});}catch(commissionError){console.error("commission",commissionError?.code||"erreur");}
    await notifyMember(db, user.uid, { title: "Pass MSDN activé", message: `Ton Pass ${String(order.planName || order.planId || "MSDN").slice(0, 80)} est maintenant actif après confirmation de ${providerName}.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `pass-paid:${reference}` }).catch(() => {});

    return json({ok:true,status:"paid",provider:order.provider||"komipay",amount:Number(order.chargedAmount||order.amount)||0,moneyfusion:sd.moneyfusion||undefined,passName:order.planName,method:orderMethod(order),methodCode:order.methodCode||null,message:`✅ Payé : ${providerName} a confirmé le paiement. Ton Pass est activé.`});
  }
  if(failed){const now=Date.now();const providerText=String(sd?.message||sd?.data?.message||"").replace(/\s+/g," ").trim().slice(0,240);if(providerText)order.providerMessage=providerText;await orderRef.update({status:"failed",providerTerminal:true,updatedAt:now,statusResponse:safePaymentStatusSummary(sd, now),...(providerText?{providerMessage:providerText}:{})});await db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}${order.purpose==="deposit"?"depositRequests":order.purpose==="campaign"?"campaignRequests":"paymentRequests"}/${user.uid}/${reference}`).update({status:"rejected",reviewedAt:now,reviewedBy:order.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay"});await db.ref(`${DB_ROOT ? DB_ROOT + "/" : ""}paymentRequests/${user.uid}/${reference}`).update({status:"failed",updatedAt:now,providerMessage:order.providerMessage||""}).catch(()=>{});const detail=isInsufficientBalance(sd)?`Le solde marchand du prestataire ${providerName} est insuffisant.`:providerText||`${providerName} a renvoyé un échec, un refus ou une annulation.`;await notifyMember(db, user.uid, { title: "Paiement refusé", message: `Le paiement MSDN ${reference} a été refusé par ${providerName}. ${detail} Aucun Pass ni service n’a été activé. Vérifie ton historique avant de recommencer.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `payment-failed:${reference}` }).catch(() => {});return json({ok:true,status:"failed",provider:order.provider||"komipay",amount:Number(order.chargedAmount||order.amount)||0,moneyfusion:sd.moneyfusion||undefined,method:orderMethod({...order,statusResponse:safePaymentStatusSummary(sd, now)}),methodCode:order.methodCode||null,message:`❌ Paiement refusé : ${detail} Aucun Pass n’a été activé et aucun gain n’a été versé.`})}
  const checkedAt=Date.now();await orderRef.update({status:"pending",lastCheckedAt:checkedAt,statusResponse:safePaymentStatusSummary(sd, checkedAt)});return json({ok:true,status:"pending",provider:order.provider||"komipay",amount:Number(order.chargedAmount||order.amount)||0,createdAt:Number(order.createdAt)||null,expiresAt:(Number(order.createdAt)||Date.now())+PAYMENT_EXPIRY_MS,moneyfusion:sd.moneyfusion||undefined,method:orderMethod(order),methodCode:order.methodCode||null,referenceTransaction:order.referenceTransaction||null,redirectUrl:order.redirectUrl||null,threeDsProtocol:order.threeDsProtocol||null,diagnostic:paymentDiagnostic(order.providerSummary),message:`⏳ Paiement toujours en attente chez ${providerName}. Vérifie la page du prestataire ou attends sa confirmation, puis réessaie. Ne relance pas le paiement tant que cette commande n’est pas résolue.`});
 }catch(error){console.error("payment-status error",error?.message||"server_error");return json({message:"Impossible de contacter le prestataire de paiement pour le moment. Réessaie dans un instant.",code:errCode(error)},503)}
}
