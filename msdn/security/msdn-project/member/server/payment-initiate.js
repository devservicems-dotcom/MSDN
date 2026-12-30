import { addedFeeOf } from "./_activation.js";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
import { sanitizeCampaign } from "./_campaign.js";
import { priceFor } from "./_promo.js";
import { parseProviderBody, readProviderJson, komipayAllowedHosts, transactionReference, transactionState, explicitSuccess, initiationDecision, safeKomiPayRedirect, safeCardAuthRedirect, encryptedCvvFrom, komipayEnvironment, redirectFrom, threeDsProtocolFrom, cardAuthenticationFlow, providerFailureMessage, deepFindReference, deepFindExternalReference, deepFindRedirect, responseKeyShape, verifiableReference, cardRedirectFrom } from "./_komipay-response.js";
import { moneyfusionApiUrl, moneyfusionEnabled, moneyfusionPayload, moneyfusionReturnUrl, moneyfusionWebhookUrl, moneyfusionStatusUrl, moneyfusionRedirectAllowed, moneyfusionPost, moneyfusionExactUrl, moneyfusionTokenIndexPath } from "./_moneyfusion.js";

const DB_ROOT = "msdn/v3";
const env = (prefix, name) => process.env[prefix + name];
const ADMIN_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
const PASS = { starter: { name: "Starter", amount: 2000 }, vip: { name: "VIP", amount: 5000 } };
// Espace Membre : MyNITA et AmanaTa passent par KomiPay (STA/Niger),
// tandis que les autres opérateurs Mobile Money restent sur le guichet MoneyFusion.
const METHODS = {
  bank_card: { label: "Visa / Mastercard", card: true, sta: false },
  moneyfusion: { label: "Mobile Money · MoneyFusion", fusion: true, sta: false },
  nita_transfert: { label: "MyNITA", sta: true },
  amana_transfert: { label: "AmanaTa", sta: true },
};
function methodEnabled(code, credentialsReady) {
  if (code === "moneyfusion") return moneyfusionEnabled();
  if (!credentialsReady) return false;
  // Décision du Fondateur (décembre 2026) : la carte bancaire n'est plus proposée, quel que soit le réglage du serveur.
  if (code === "bank_card") return false;
  const toggle = METHODS[code]?.toggle;
  return !toggle || String(env("KOMIPAY_", toggle) || "false").trim().toLowerCase() === "true";
}
const normPlan = (v) => {
  const s = String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  return ["vip", "starter"].find((k) => s.includes(k)) || s;
};
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), databaseURL = env("FIREBASE_", "DATABASE_URL");
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  let serviceAccount;
  try { serviceAccount = JSON.parse(raw); } catch { throw new Error("Service account Firebase invalide"); }
  return initializeApp({ credential: cert(serviceAccount), databaseURL });
}
const PAYMENT_PHONE_PREFIXES = ["227","225","226","223","221","229","228","234","233","237","224","241","235","242","243","250","257","254","256","255","27","231","232","220","222"];
function normalizePhone(v, dialCode = "") {
  const raw = String(v || "").trim();
  const digits = raw.replace(/\D/g, "");
  const dial = String(dialCode || "").replace(/\D/g, "");
  let full = raw.startsWith("+") ? digits : (dial ? dial + digits.replace(new RegExp("^" + dial), "").replace(/^0+/, "") : digits);
  if (!full && digits) full = digits;
  if (full.length < 8 || full.length > 15) return "";
  if (!PAYMENT_PHONE_PREFIXES.some(prefix => full.startsWith(prefix))) return "";
  return "+" + full;
}
function safeCardNumber(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return "";
  let sum = 0, doubleDigit = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (doubleDigit) { n *= 2; if (n > 9) n -= 9; }
    sum += n; doubleDigit = !doubleDigit;
  }
  if (sum % 10 !== 0) return "";
  return digits.replace(/(\d{4})(?=\d)/g, "$1-");
}
function normalizeExpiry(value) {
  const m = String(value || "").trim().match(/^(0[1-9]|1[0-2])\s*\/\s*(\d{2}|\d{4})$/);
  if (!m) return "";
  const mm = Number(m[1]), rawYear = m[2], yyyy = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
  const now = new Date(), year = now.getFullYear(), month = now.getMonth() + 1;
  if (yyyy < year || (yyyy === year && mm < month) || yyyy > year + 20) return "";
  return `${m[1]}/${String(yyyy).slice(-2)}`;
}
export function getBrowserInfo(value) {
  const b = value && typeof value === "object" ? value : {};
  const width = Math.max(1, Math.min(10000, Number(b.screenWidth) || 390));
  const height = Math.max(1, Math.min(10000, Number(b.screenHeight) || 844));
  const size = width <= 250 && height <= 400 ? "01" : width <= 390 && height <= 400 ? "02" : width <= 500 && height <= 600 ? "03" : width <= 600 && height <= 400 ? "04" : "05";
  const tzRaw = Number(b.TZ);
  return { javaEnabled: b.javaEnabled === true, javascriptEnabled: true, JavascriptEnabled: true, screenHeight: String(Math.round(height)), screenWidth: String(Math.round(width)), TZ: Number.isFinite(tzRaw) ? Math.max(-12, Math.min(14, Math.round(tzRaw))) : 1, challengeWindowSize: size };
}
function cardBrandFrom(data) {
  const raw = String(data?.dataTransaction?.carte || data?.data?.dataTransaction?.carte || data?.data?.carte || data?.carte || "").toUpperCase();
  if (raw.includes("VISA")) return { label: "Visa", code: "visa" };
  if (raw.includes("MASTER")) return { label: "Mastercard", code: "mastercard" };
  return null;
}
function errCode(e) {
  const m = String(e?.message || "");
  if (/Server Firebase non configuré/.test(m)) return "FIREBASE_ENV_MANQUANTE";
  if (/Service account Firebase invalide/.test(m)) return "FIREBASE_CLE_INVALIDE";
  if (/KomiPay non configurés/.test(m)) return "KOMIPAY_ENV_MANQUANTE";
  return String(e?.code || e?.errorInfo?.code || "ERREUR_SERVEUR").slice(0, 60);
}
function makeOrder({ uid, email, reference, payerName, payerPhone, selected, planCode, method, methodCode, now, sandbox, purpose, campaign, ebookId, aiAccessType, marketProduct }) {
  return {
    uid, userUid: uid, id: reference, name: payerName, email: email || "", purpose,
    ...(purpose === "campaign" ? { campaign } : {}), ...(purpose === "ebook" ? { ebookId } : {}), ...(purpose === "ai_access" ? { aiAccessType } : {}), ...(purpose === "marketplace_product" && marketProduct ? { productId: marketProduct.id, sellerUid: marketProduct.sellerUid, productTitle: marketProduct.title, sellerName: marketProduct.sellerName, sellerWhatsapp: marketProduct.whatsapp || marketProduct.sellerWhatsapp || "", productUrl: marketProduct.productUrl || "" } : {}), planId: planCode || "", planName: selected.name,
    amount: selected.amount, chargedAmount: selected.noFee ? selected.amount : Math.round(selected.amount * 1.15), baseAmount: selected.baseAmount ?? selected.amount,
    normalAmount: selected.normal || selected.amount, promoApplied: !!selected.promo,
    currency: "XOF", provider: method.fusion ? "moneyfusion" : "komipay", method: method.label, methodName: method.label, methodCode,
    payerName, payerPhone, recipient: method.fusion ? "MoneyFusion" : "KomiPay", referenceExterne: reference,
    referenceTransaction: "", redirectUrl: "", threeDsProtocol: "", cardBrand: "", providerAmounts: null, status: "initiating", createdAt: now,
    komipayEnvironment: sandbox ? "sandbox" : "live", referenceMissing: !verifiableReference(reference),
  };
}
 function requestMirror(order) {
  // Miroir lisible par Fondateur : références/état seulement, jamais données carte,
  // lien d'authentification OTP/3DS, code d'achat ou jeton MoneyFusion.
  const { uid, userUid, id, name, email, purpose, campaign, aiAccessType, productId, sellerUid, productTitle, sellerName, sellerWhatsapp, productUrl, planId, planName, amount, baseAmount, normalAmount, promoApplied, currency, method, methodName, methodCode, payerName, payerPhone, recipient, referenceExterne, referenceTransaction, providerReferenceExterne, cardBrand, providerAmounts, status, createdAt, komipayEnvironment, referenceMissing, initialStatusConfirmed, provider } = order;
  const result = { uid, userUid, id, name, email, purpose, provider, ...(campaign ? { campaign } : {}), ...(aiAccessType ? { aiAccessType } : {}), ...(productId ? { productId, sellerUid, productTitle, sellerName, sellerWhatsapp, productUrl } : {}), planId, planName, amount, chargedAmount: order.chargedAmount ?? amount, baseAmount, normalAmount, promoApplied, currency, method, methodName, methodCode, payerName, payerPhone, recipient, referenceExterne, referenceTransaction, providerReferenceExterne, cardBrand, providerAmounts, status, createdAt, komipayEnvironment, referenceMissing, initialStatusConfirmed };
  if (order.providerSummary) result.providerSummary = order.providerSummary;
  for (const [key, value] of Object.entries(result)) if (value === undefined) delete result[key];
  return result;
}
export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  let pendingOrderRef = null, pendingRequestRef = null;
  try {
    const app = adminApp(), h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ message: "Adresse e-mail non vérifiée." }, 403);
    const body = await req.json();
    if (body?.checkMethods === true) {
      const credentialsReady = Boolean(env("KOMIPAY_", "API_KEY") && env("KOMIPAY_", "LOGIN") && env("KOMIPAY_", "PASSWORD"));
      const db = getDatabase(app);
      const configured = (await db.ref(`${DB_ROOT}/publicConfig/paymentMethods`).get()).val() || {};
      const methods = Object.fromEntries(Object.keys(METHODS).map(code => {
        const entry = Object.values(configured).find(x => x && (x.methodCode === code || x.code === code || x.id === code));
        return [code, methodEnabled(code, credentialsReady) && entry?.active !== false];
      }));
      return json({ ok: true, integration: "b2c_standard", methods });
    }
    const kind = String(body?.kind || "").trim().toLowerCase();
    if (kind === "ai-pack" || kind === "ai-daily") return json({ message: "Le Studio IA est inclus avec un espace Partenaire actif. Aucun achat IA séparé n’est proposé. Renouvelle ton espace Partenaire pour 4 000 FCFA / 30 jours." }, 410);
    const isDeposit = kind === "deposit", isCampaign = kind === "campaign", isEbook = kind === "ebook", isMarketplace = kind === "marketplace", isAiAccess = kind === "ai-pack" || kind === "ai-daily", isPartnerRenewal = kind === "partner-renewal", isPass = !isDeposit && !isCampaign && !isEbook && !isMarketplace && !isAiAccess && !isPartnerRenewal;
    const intendedPurpose = isDeposit ? "deposit" : isPartnerRenewal ? "partner_subscription" : isCampaign ? "campaign" : isEbook ? "ebook" : isMarketplace ? "marketplace_product" : isAiAccess ? "ai_access" : "pass";
    if (isMarketplace) { const id = String(body?.productId || "").trim(); return json({ code: "SHOP_CHECKOUT_REQUIRED", message: "Tous les achats de produits Marketplace passent maintenant par MS CHOP. Ouvre ce lien pour consulter le produit et acheter en toute sécurité : https://msdigitalnetwork.site/shop/?produit=" + encodeURIComponent(id) }, 410); }
    const aiAccessType = isAiAccess ? (kind === "ai-pack" ? "unlimited30" : "daily4") : "";
    const passCode = isPass ? String(body?.passCode || "").trim().toLowerCase() : "";
    const methodCode = String(body?.mobileMoney || "").trim().toLowerCase(), method = METHODS[methodCode];
    if (isPass && !PASS[passCode]) return json({ message: "Pass invalide." }, 400);
    if (isAiAccess && !["unlimited30", "daily4"].includes(aiAccessType)) return json({ message: "Formule IA invalide." }, 400);
    const ebookId = isEbook ? String(body?.ebookId || '').trim() : '';
    if (isEbook && !/^[A-Za-z0-9_-]{1,160}$/.test(ebookId)) return json({ message: 'E-book invalide.' }, 400);
    const marketProductId = isMarketplace ? String(body?.productId || '').trim() : '';
    if (isMarketplace && !/^[A-Za-z0-9_-]{1,160}$/.test(marketProductId)) return json({ message: 'Produit Marketplace invalide.' }, 400);
    if (!method) return json({ message: "Choisis un moyen de paiement valide." }, 400);
    if (method.card) return json({ code: "CARD_NOT_ACCEPTED", message: "Le paiement par carte bancaire n’est plus proposé. Choisis Mobile Money." }, 400);
    if (isEbook && !["moneyfusion", "nita_transfert", "amana_transfert"].includes(methodCode)) {
      return json({ code: "EBOOK_METHOD_NOT_ALLOWED", message: "Pour un e-book, choisis un moyen Mobile Money actif (MoneyFusion, MyNITA ou AmanaTa)." }, 400);
    }
    if (!methodEnabled(methodCode, Boolean(env("KOMIPAY_", "API_KEY") && env("KOMIPAY_", "LOGIN") && env("KOMIPAY_", "PASSWORD")))) {
      const reason = method.fusion ? "MoneyFusion n’est pas configuré côté serveur (MONEYFUSION_API_URL)." : "KomiPay n’est pas configuré ou ce moyen est désactivé dans le Centre Fondateur.";
      return json({ code: "METHOD_DISABLED", message: `${reason} Aucun paiement n’a été lancé.` }, 403);
    }
    const camp = isCampaign ? sanitizeCampaign(body?.campaign) : null;
    if (camp && camp.pkg && camp.pkg.adminOnly && user.uid !== ADMIN_UID) return json({ message: "Pack de visibilité invalide." }, 400);
    if (isCampaign && camp.error) return json({ message: camp.error }, 400);
    const payerName = String(body?.payerName || "").trim().replace(/\s+/g, " ").slice(0, 120);
    const payerPhone = method.card ? "" : normalizePhone(body?.payerPhone, body?.dialCode);
    if (!payerName) return json({ message: "Nom et prénom du payeur obligatoires." }, 400);
    if (!method.card && !/^\+[1-9]\d{7,14}$/.test(payerPhone)) return json({ message: "Numéro invalide ou pays non pris en charge par le guichet. Vérifie le pays et son indicatif." }, 400);
    if (method.sta && !/^\+227\d{8}$/.test(payerPhone)) return json({ code: "STA_NIGER_ONLY", message: "MyNITA et AmanaTa via KomiPay sont réservés aux numéros nigériens : sélectionne Niger (+227) et saisis les 8 chiffres du numéro." }, 400);
    if (method.card && isDeposit && !/^\+[1-9]\d{7,14}$/.test(normalizePhone(body?.payerPhone, body?.dialCode))) return json({ message: "Renseigne le numéro du payeur avec le pays et son indicatif pour le reçu." }, 400);

    // Les données de carte sont validées et utilisées uniquement en mémoire pendant
    // cette requête. Elles ne sont jamais écrites dans Firebase ni dans les journaux.
    let cardNumber = "", cardExpiry = "", cvv = "";
    if (method.card) {
      cardNumber = safeCardNumber(body?.card?.number);
      cardExpiry = normalizeExpiry(body?.card?.expiry);
      cvv = String(body?.card?.cvv || "").trim();
      if (!cardNumber) return json({ message: "Numéro de carte invalide. Vérifie les chiffres saisis." }, 400);
      if (!cardExpiry) return json({ message: "Date d’expiration invalide ou dépassée. Utilise MM/AA." }, 400);
      if (!/^\d{3,4}$/.test(cvv)) return json({ message: "CVV invalide : saisis les 3 ou 4 chiffres de ta carte." }, 400);
      if (!env("KOMIPAY_", "KEYPASS")) return json({ message: "Le paiement par carte n’est pas configuré côté serveur : configure KOMIPAY_KEYPASS côté serveur." }, 503);
    }

    const db = getDatabase(app), userRef = db.ref(`${DB_ROOT}/users/${user.uid}`), snap = await userRef.get();
    {
      const pmAll = (await db.ref(`${DB_ROOT}/publicConfig/paymentMethods`).get()).val() || {};
      const pmEntry = Object.values(pmAll).find((x) => x && (x.methodCode === methodCode || x.code === methodCode || x.id === methodCode));
      if (pmEntry && pmEntry.active === false) return json({ message: "Ce moyen de paiement est temporairement indisponible. Choisis un autre moyen." }, 403);
    }
    if (!snap.exists()) return json({ message: "Profil membre introuvable." }, 404);
    const current = snap.val() || {};
    if (current.banned === true) return json({ message: "Compte bloqué. Contacte le support avant toute opération de paiement." }, 403);
    const paymentRate = await hitRateLimit(db, "paymentInitiate", user.uid, { limit: 6, windowMs: 10 * 60 * 1000 });
    if (!paymentRate.allowed) return json({ code: "PAYMENT_RATE_LIMIT", message: "Trop de tentatives de paiement. Attends quelques minutes avant de réessayer." }, 429);

    if (isPartnerRenewal) {
      const application = (await db.ref(`${DB_ROOT}/partnerApplications/${user.uid}`).get()).val() || {};
      const vipActive = String(current.planId || '').toLowerCase() === 'vip' && String(current.planStatus || '').toLowerCase() === 'active';
      const partnerApproved = current.partnerStatus === 'approved' && application.status === 'approved';
      if (!vipActive) return json({ message: "Le renouvellement Partenaire exige un abonnement VIP actif. Ton VIP doit rester actif séparément." }, 403);
      if (!partnerApproved || current.partnerTrialUsed !== true) return json({ message: "Active d’abord ton espace Partenaire (premier mois offert) avant de le renouveler." }, 403);
    }
    const configured = isPass ? ((await db.ref(`${DB_ROOT}/publicConfig/passPlans/${passCode}`).get()).val() || {}) : {};
    let ebook = null, marketProduct = null;
    if (isEbook) { const paths=[`${DB_ROOT}/publicConfig/ebooks/${ebookId}`,`${DB_ROOT}/publicEbooks/${ebookId}`]; for (const path of paths) { const snap=await db.ref(path).get(); if (snap.exists()) { ebook=snap.val(); break; } } if (!ebook || ebook.status==='removed' || ebook.active===false || ebook.published===false) return json({message:'Cet e-book n’est plus disponible.'},404); if (String(ebook.sellerUid||ebook.ownerUid||'')===user.uid) return json({message:'C’est ton e-book : tu ne peux pas l’acheter avec ton compte. Ouvre ton lien boutique partagé pour tester l’achat comme un client.', code:'SELF_PURCHASE'},403); if (Number(ebook.price)<=0) return json({message:'Cet e-book est gratuit : utilise le bouton de téléchargement.'},400); if (!ebook.fileUrl) { const privateFile=(await db.ref(`${DB_ROOT}/privateEbooks/${ebookId}`).get()).val(); if(privateFile?.fileUrl) ebook.fileUrl=privateFile.fileUrl; } if (!ebook.fileUrl) return json({message:'Le fichier PDF de cet e-book n’est pas encore disponible.'},409); const purchases=(await db.ref(`${DB_ROOT}/users/${user.uid}/ebookPurchases/${ebookId}`).get()).val(); if (purchases?.status==='paid') return json({message:'Tu as déjà acheté cet e-book.',alreadyPurchased:true},409); }
    if (isMarketplace) { const paths=[`${DB_ROOT}/publicConfig/marketplace/${marketProductId}`,`publicMarketplace/${marketProductId}`]; for (const path of paths) { const ps=await db.ref(path).get(); if (ps.exists()) { marketProduct=ps.val(); break; } } if (!marketProduct || marketProduct.active===false || marketProduct.published===false || ['removed','paused','draft'].includes(String(marketProduct.status||'').toLowerCase())) return json({message:'Ce produit n’est plus disponible à l’achat.'},404); const sellerUid=String(marketProduct.sellerUid||marketProduct.ownerUid||''); if (sellerUid && sellerUid===user.uid) return json({message:'C’est ton produit : tu ne peux pas l’acheter avec ton compte. Ouvre ton lien boutique partagé pour tester l’achat comme un client.', code:'SELF_PURCHASE'},403); if (!/^[A-Za-z0-9:_-]{6,160}$/.test(sellerUid) || sellerUid===user.uid) return json({message:'Tu ne peux pas acheter ton propre produit ou ce vendeur est invalide.'},400); const seller=await db.ref(`${DB_ROOT}/users/${sellerUid}`).get(); if (!seller.exists()) return json({message:'Le compte du vendeur est introuvable. Contacte le support.'},409); const price=Number(marketProduct.price); if (!Number.isSafeInteger(price) || price<=0) return json({message:'Ce produit n’a pas un prix payable valide.'},400); marketProduct={...marketProduct,id:marketProductId,sellerUid,title:String(marketProduct.title||marketProduct.name||'Produit MSDN').slice(0,120),sellerName:String(marketProduct.sellerName||seller.val()?.name||'Vendeur MSDN').slice(0,120),price}; const duplicate=(await db.ref(`${DB_ROOT}/marketOrders/${user.uid}`).get()).val()||{}; if (Object.values(duplicate).some(x=>x&&x.productId===marketProductId&&x.status==='paid')) return json({message:'Tu as déjà un achat confirmé pour ce produit. Écris au vendeur pour la livraison.',alreadyPurchased:true},409); }
    const selected = isDeposit
      ? { name: "Recharge portefeuille MSDN", amount: Number(body?.amount), noFee: true }
      : isPartnerRenewal
      ? { name: "Espace Partenaire · 30 jours", amount: 4000, noFee: true }
      : isAiAccess
      ? { name: aiAccessType === "unlimited30" ? "Pack IA illimité · 30 jours" : "Formule IA · 4 demandes par jour · 30 jours", amount: aiAccessType === "unlimited30" ? 3000 : 5000, noFee: true }
      : isCampaign
      ? { name: "Visibilité · " + camp.pkg.name, amount: camp.pkg.price, noFee: camp.pkg.noFee === true }
      : isEbook ? { name: String(ebook.title || 'E-book').slice(0,120), amount: Math.round(Number(ebook.price)), noFee: true }
      : isMarketplace ? { name: String(marketProduct.title || 'Produit Marketplace').slice(0,120), amount: Math.round(Number(marketProduct.price)), noFee: true }
      : { name: String(configured.name || PASS[passCode].name), amount: Number(priceFor(configured, Date.now()).price || PASS[passCode].amount), promo: priceFor(configured, Date.now()).promo, normal: Number(configured.price) || null };
    if (!Number.isSafeInteger(selected.amount) || selected.amount <= 0 || (isDeposit && selected.amount < 500)) return json({ message: isDeposit ? "Le dépôt minimum est de 500 FCFA." : "Prix de l’offre invalide dans la configuration." }, 400);
    if (isPass) {
      const feeSnap = (await db.ref(`${DB_ROOT}/publicConfig/commissionSettings`).get()).val();
      const fee = addedFeeOf(feeSnap);
      if (fee > 0) { selected.baseAmount = selected.amount; selected.amount += fee; }
    }
    const ranks = { starter: 1, vip: 2 };
    const currentRank = String(current.planStatus || "").toLowerCase() === "active" ? (ranks[normPlan(current.planId || current.planName)] || 0) : 0;
    const selectedRank = ranks[passCode] || 0;

    const prevOrders = (await db.ref(`${DB_ROOT}/paymentOrders/${user.uid}`).get()).val() || {};
    const retryUncertainReference = String(body?.retryUncertainReference || "").trim();
    let retrySourceOrder = null;
    if (retryUncertainReference) {
      const previous = prevOrders[retryUncertainReference];
      const age = Date.now() - (Number(previous?.createdAt) || 0);
      const sameIntent = previous?.purpose === intendedPurpose
        && (intendedPurpose !== "ebook" || String(previous.ebookId || "") === ebookId)
        && (intendedPurpose !== "pass" || String(previous.planId || "").toLowerCase() === passCode);
      const eligible = /^[A-Za-z0-9_-]{10,180}$/.test(retryUncertainReference)
        && ["nita_transfert", "amana_transfert"].includes(methodCode)
        && body?.confirmPreviousUnpaid === true
        && previous?.userUid === user.uid && sameIntent
        && previous?.provider === "moneyfusion" && previous?.methodCode === "moneyfusion"
        && previous?.status === "pending" && previous?.initiationUnknown === true
        && !previous?.moneyfusionToken && !previous?.redirectUrl && !previous?.providerInitiatedAt
        && !previous?.alternatePaymentAttemptReference
        && age >= 45_000 && age < 30 * 60 * 1000;
      if (!eligible) return json({ code: "UNKNOWN_PAYMENT_RETRY_NOT_ALLOWED", message: "Cette commande ne peut pas être remplacée automatiquement. Vérifie son statut et contacte le support avant toute nouvelle tentative." }, 409);
      retrySourceOrder = previous;
    }
    const openOrder = Object.values(prevOrders)
      .filter((o) => o && o.purpose === intendedPurpose && (intendedPurpose !== "ebook" || String(o.ebookId || "") === ebookId) && (intendedPurpose !== "pass" || String(o.planId || "").toLowerCase() === passCode) && (intendedPurpose !== "marketplace_product" || String(o.productId || "") === marketProductId) && !(retrySourceOrder && String(o.referenceExterne || o.id || "") === retryUncertainReference) && ["initiating", "pending"].includes(String(o.status || "").toLowerCase()) && Date.now() - (Number(o.createdAt) || 0) < 30 * 60 * 1000)
      .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))[0];
    if (openOrder) {
      const openIsCard = ["bank_card", "visa", "mastercard"].includes(String(openOrder.methodCode || ""));
      const openRedirect = openIsCard ? safeCardAuthRedirect(openOrder.redirectUrl, komipayAllowedHosts(env("KOMIPAY_", "REDIRECT_HOSTS"))) : "";
      const openReference = String(openOrder.referenceExterne || openOrder.id || "");
      // Un paiement carte déjà lancé avec sa page OTP : on rouvre cette page au lieu de bloquer le membre.
      if (openRedirect && method.card && openReference) {
        return json({ ok: true, status: "pending", resumed: true, provider: "komipay", createdAt: Number(openOrder.createdAt) || Date.now(), expiresAt: (Number(openOrder.createdAt) || Date.now()) + 30 * 60 * 1000, passName: openOrder.planName || "", amount: Number(openOrder.chargedAmount || openOrder.amount) || 0, referenceExterne: openReference, referenceTransaction: openOrder.referenceTransaction || null, method: openOrder.methodName || openOrder.method || method.label, methodCode: openOrder.methodCode || methodCode, redirectUrl: openRedirect, threeDsProtocol: openOrder.threeDsProtocol || null, cardFlow: "3ds", message: "Un paiement par carte est déjà en cours pour ce compte. Aucun nouveau débit n’a été lancé : la page sécurisée de ta banque est rouverte pour saisir le code OTP." });
      }
      // Carte sans page OTP reçue depuis plus de 3 minutes : ce paiement ne peut plus être terminé, un nouvel essai est autorisé.
      const abandonedCard = openIsCard && !openRedirect && Date.now() - (Number(openOrder.createdAt) || 0) > 3 * 60 * 1000;
      if (!abandonedCard) {
        return json({ code: "PAYMENT_IN_PROGRESS", referenceExterne: openReference || null, message: "Tu as déjà un paiement en cours. Attends quelques minutes ou vérifie son statut avant de payer une deuxième fois." }, 409);
      }
    }

    const referenceExterne = `MSDN-${user.uid.slice(0, 10)}-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const now = Date.now(), orderRef = db.ref(`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`), requestRef = db.ref(`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`);
    if (retrySourceOrder) {
      const retryRef = db.ref(`${DB_ROOT}/paymentOrders/${user.uid}/${retryUncertainReference}`);
      const reservation = await retryRef.transaction(current => {
        if (!current || current.userUid !== user.uid || current.status !== "pending" || current.initiationUnknown !== true || current.provider !== "moneyfusion" || current.methodCode !== "moneyfusion" || current.moneyfusionToken || current.redirectUrl || current.providerInitiatedAt || current.alternatePaymentAttemptReference) return;
        return { ...current, alternatePaymentAttemptReference: referenceExterne, alternatePaymentAttemptAt: now, alternatePaymentMethod: methodCode, manualReviewRequired: true, previousUnpaidConfirmedAt: now };
      });
      if (!reservation.committed) return json({ code: "UNKNOWN_PAYMENT_RETRY_ALREADY_USED", message: "Une autre tentative a déjà été préparée pour cette commande. Actualise son statut avant d’agir." }, 409);
    }
    const purpose = intendedPurpose;
    const chargedAmount = selected.noFee ? selected.amount : Math.round(selected.amount * 1.15);
    let order = makeOrder({ uid: user.uid, email: user.email, reference: referenceExterne, payerName, payerPhone, selected, planCode: isPartnerRenewal ? "partner" : passCode, method, methodCode, now, sandbox: false, purpose, campaign: isCampaign ? camp.data : undefined, ebookId: isEbook ? ebookId : undefined, aiAccessType: isAiAccess ? aiAccessType : undefined, marketProduct: isMarketplace ? marketProduct : undefined });
    if (retrySourceOrder) order = { ...order, replacesUncertainReference: retryUncertainReference, previousUnpaidConfirmed: true };
    await db.ref().update({ [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: requestMirror(order) });
    pendingOrderRef = orderRef; pendingRequestRef = requestRef;
    if (method.fusion) {
      const apiUrl = moneyfusionApiUrl();
      if (!apiUrl) return json({ message: "MoneyFusion n’est pas configuré côté serveur. Aucun paiement n’a été lancé.", code: "MONEYFUSION_ENV_MANQUANTE" }, 503);
      const fusionPayload = moneyfusionPayload({
        amount: chargedAmount,
        article: selected.name,
        userId: user.uid,
        orderId: referenceExterne,
        phone: payerPhone,
        name: payerName,
        returnUrl: moneyfusionReturnUrl(new URL(req.url).origin, referenceExterne),
        webhookUrl: moneyfusionWebhookUrl(new URL(req.url).origin),
      });
      let response, bodyData = {};
      try {
        response = await moneyfusionPost(apiUrl, fusionPayload);
        bodyData = await response.json().catch(() => ({}));
      } catch (error) {
        order = { ...order, provider: "moneyfusion", recipient: "MoneyFusion", status: "pending", initiationUnknown: true, updatedAt: Date.now() };
        await db.ref().update({ [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: requestMirror(order) });
        if (isDeposit) await db.ref(`${DB_ROOT}/depositRequests/${user.uid}/${referenceExterne}`).update({ provider: "moneyfusion", payerPhone, status: "pending", initiationUnknown: true });
        return json({ ok: true, status: "pending", provider: "moneyfusion", method: method.label, methodCode, purpose, planId: isPartnerRenewal ? "partner" : passCode, ebookId: isEbook ? ebookId : undefined, payerName, payerPhone, initiationUnknown: true, createdAt: now, referenceExterne, amount: chargedAmount, message: "MoneyFusion n’a pas renvoyé de lien de paiement. La commande reste incertaine ; vérifie d’abord qu’aucun débit n’a eu lieu avant de choisir un autre moyen." }, 202);
      }
      const token = String(bodyData?.token || bodyData?.data?.tokenPay || "").trim();
      const redirectUrl = moneyfusionExactUrl(String(bodyData?.url || bodyData?.data?.url || bodyData?.data?.payment_url || "").trim());
      if (!response.ok || bodyData?.statut !== true || !moneyfusionStatusUrl(token) || !moneyfusionRedirectAllowed(redirectUrl)) {
        order = { ...order, provider: "moneyfusion", recipient: "MoneyFusion", status: "failed", providerTerminal: true, providerMessage: String(bodyData?.message || bodyData?.data?.message || "MoneyFusion n’a pas accepté la demande ou n’a pas retourné un lien de paiement officiel.").slice(0, 220), updatedAt: Date.now() };
        await db.ref().update({ [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: { ...requestMirror(order), status: "rejected" } });
        if (isDeposit) await db.ref(`${DB_ROOT}/depositRequests/${user.uid}/${referenceExterne}`).update({ status: "rejected", provider: "moneyfusion", providerMessage: order.providerMessage, updatedAt: Date.now() });
        return json({ message: order.providerMessage, status: "failed", provider: "moneyfusion", referenceExterne }, 502);
      }
      order = { ...order, provider: "moneyfusion", recipient: "MoneyFusion", status: "pending", moneyfusionToken: token, redirectUrl, referenceMissing: false, providerInitiatedAt: Date.now(), updatedAt: Date.now() };
      await db.ref().update({ [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: requestMirror(order), [moneyfusionTokenIndexPath(token)]: { uid: user.uid, reference: referenceExterne, createdAt: Date.now() } });
      if (isCampaign) {
        const c = camp.data, pk = camp.pkg;
        await db.ref(`${DB_ROOT}/campaignRequests/${user.uid}/${referenceExterne}`).update({
          uid: user.uid, id: referenceExterne, title: c.title, category: c.category, channel: c.channel, productId: c.productId,
          description: c.description, targetUrl: c.targetUrl, packageId: c.packageId, packageName: pk.name, goal: pk.goal, price: pk.price,
          amount: pk.price, actionRate: pk.action, method: method.label, recipient: "MoneyFusion", transactionRef: "",
          referenceExterne, source: "moneyfusion", status: "pending", createdAt: now, audience: c.audience, referenceMissing: true,
        });
      }
      if (isDeposit) await db.ref(`${DB_ROOT}/depositRequests/${user.uid}/${referenceExterne}`).update({ provider: "moneyfusion", moneyfusionToken: token, redirectUrl, payerPhone, status: "pending" });
      return json({ ok: true, status: "pending", provider: "moneyfusion", createdAt: Number(order.createdAt) || now, expiresAt: (Number(order.createdAt) || now) + 30 * 60 * 1000, purpose, planId: isPartnerRenewal ? "partner" : passCode, ebookId: isEbook ? ebookId : undefined, payerName, payerPhone, passName: selected.name, amount: chargedAmount, baseAmount: selected.baseAmount ?? selected.amount, referenceExterne, moneyfusionToken: token, redirectUrl, method: method.label, methodCode, message: `Demande MoneyFusion créée pour ${chargedAmount.toLocaleString("fr-FR")} FCFA. Ouvre la page officielle pour choisir ton moyen de paiement ; MSDN vérifiera ensuite la confirmation côté serveur.` });
    }
    const apiKey = env("KOMIPAY_", "API_KEY"), login = env("KOMIPAY_", "LOGIN"), password = env("KOMIPAY_", "PASSWORD");
    if (!apiKey || !login || !password) throw new Error("Identifiants KomiPay non configurés");
    const requestedEnvironment = komipayEnvironment(env("KOMIPAY_", "ENV"));
    if (!requestedEnvironment) return json({ message: "KOMIPAY_ENV doit être exactement sandbox ou live. Aucun paiement n’a été lancé.", code: "KOMIPAY_ENV_INVALID" }, 503);
    if (requestedEnvironment === "sandbox" && String(env("KOMIPAY_", "ALLOW_SANDBOX") || "").trim().toLowerCase() !== "true") {
      return json({ message: "L’environnement Sandbox KomiPay est désactivé côté serveur. Aucun paiement n’a été lancé.", code: "KOMIPAY_SANDBOX_DISABLED" }, 503);
    }
    const paymentEnv = requestedEnvironment;
    const sandbox = paymentEnv === "sandbox";
    const apiBase = sandbox ? (env("KOMIPAY_", "SANDBOX_BASE_URL") || "http://sandbox.komipay.com:8181/APIs/mobile_money.php/customers-api-kp/v1") : (env("KOMIPAY_", "LIVE_BASE_URL") || "https://www.komipay.com/APIs/mobile_money.php/customers-api-kp/v1");
    const tokenUrl = sandbox ? (env("KOMIPAY_", "SANDBOX_TOKEN_URL") || "http://sandbox.komipay.com:8181/APIs/mobile_money.php/generateToken") : (env("KOMIPAY_", "LIVE_TOKEN_URL") || "https://www.komipay.com/APIs/mobile_money.php/generateToken");
    const tr = await fetch(tokenUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password, api_key: apiKey }), signal: AbortSignal.timeout(15000) });
    const td = await readProviderJson(tr), komiToken = String(td?.token || td?.access_token || "").trim();
    if (!tr.ok || td?.statut !== true || Number(td?.code) !== 200 || !komiToken) return json({ message: String(td?.message || "Impossible d’obtenir le jeton KomiPay.").slice(0, 220), code: "KOMIPAY_TOKEN_ERROR" }, 502);

    let encryptedCvv = "";
    if (method.card) {
      const encResponse = await fetch(`${apiBase}/crypt-cvv`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${komiToken}`, keypass: env("KOMIPAY_", "KEYPASS") }, body: JSON.stringify({ api_key: apiKey, cvv_number: cvv }), signal: AbortSignal.timeout(15000) });
      const enc = await readProviderJson(encResponse);
      encryptedCvv = encryptedCvvFrom(enc);
      if (!encResponse.ok || enc?.statut !== true || Number(enc?.code) !== 200 || !encryptedCvv) return json({ message: String(enc?.message || "KomiPay n’a pas pu chiffrer le CVV. Aucun paiement n’a été lancé.").slice(0, 220), code: "KOMIPAY_CVV_ENCRYPTION_FAILED" }, 502);
    }

    const amountText = String(chargedAmount);
    let payload;
    const requestHeaders = { "Content-Type": "application/json", Authorization: `Bearer ${komiToken}` };
    if (method.card) {
      payload = {
        // API KomiPay B2C Carte Bancaire (Visa/Mastercard) : retour protocol3ds / dataTransaction / redirect_portail_auth.
        mobile_money: "bank_card", api_key: apiKey, nom_prenom_payeur: payerName,
        numero_carte_bancaire: cardNumber, date_expiration: cardExpiry, cvv_number: encryptedCvv,
        montant_a_payer: amountText, reference_externe: referenceExterne,
        ...getBrowserInfo(body?.browserInfo),
      };
      requestHeaders.keypass = env("KOMIPAY_", "KEYPASS");
    } else {
      const komiPayerPhone = method.sta ? payerPhone : payerPhone.replace(/^\+227/, "");
      payload = { mobile_money: methodCode, api_key: apiKey, montant_a_payer: amountText, numero_telephone_payeur: komiPayerPhone, reference_externe: referenceExterne };
      if (method.sta) payload.pays_payeur = "NIGER"; else payload.nom_prenom_payeur = payerName;
      if (isCampaign) { /* campaign remains a direct mobile-money transaction */ }
    }

    let pr, pd = {}, rawHead = "", rawBody = "";
    try {
      pr = await fetch(`${apiBase}/b2c_standard`, { method: "POST", headers: requestHeaders, body: JSON.stringify(payload), signal: AbortSignal.timeout(60000) });
      rawBody = await pr.text().catch(() => "");
      { const parsedBody = parseProviderBody(rawBody); pd = parsedBody.data; if (!Object.keys(pd).length) rawHead = String(rawBody).replace(/\d{6,}/g, "[n]").slice(0, 80); }
    } catch (e) {
      // Réponse réseau incertaine : la demande reste enregistrée et on évite tout double paiement.
      order = { ...order, status: "pending", initiationUnknown: true, referenceMissing: !verifiableReference(referenceExterne), updatedAt: Date.now() };
      const mirror = requestMirror(order);
      await db.ref().update({ [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: mirror });
      return json({ ok: true, status: "pending", provider: "komipay", method: method.label, methodCode, purpose, planId: isPartnerRenewal ? "partner" : passCode, ebookId: isEbook ? ebookId : undefined, payerName, payerPhone, initiationUnknown: true, createdAt: now, referenceExterne, amount: chargedAmount, message: "La réponse de KomiPay n’a pas pu être récupérée. La commande est conservée pour vérification : ne relance pas le paiement et contacte le support si elle reste bloquée." }, 202);
    } finally {
      // Évite de garder plus longtemps que nécessaire les données carte en mémoire.
      cardNumber = ""; cardExpiry = ""; cvv = ""; encryptedCvv = ""; payload = null;
    }

    // HTTP 200 ne signifie pas que KomiPay a confirmé la transaction. Si le
    // proxy Live renvoie une réponse vide ou non JSON, conserver la demande
    // comme incertaine, avec un message explicite, sans activer le Pass.
    if (!rawBody.trim() || !pd || typeof pd !== "object" || Array.isArray(pd) || !Object.keys(pd).length) {
      const message = "KomiPay Live a renvoyé une réponse vide ou illisible. Aucun paiement n’est confirmé et le Pass reste inactif. Ne paie pas une deuxième fois ; vérifie la configuration KomiPay Live ou contacte le support.";
      const htmlTitle = (String(rawBody).match(/<title[^>]*>([^<]{0,160})/i) || [])[1] || "";
      const providerSummary = { environment: sandbox ? "sandbox" : "live", shape: rawBody.trim() ? "non_json" : "empty", bodyLength: rawBody.length, bodyKind: /^\s*</.test(rawBody) ? "html" : "text", htmlTitle, rawHead, httpStatus: pr?.status ?? null, contentType: String(pr?.headers?.get("content-type") || "").slice(0, 100), responseServer: String(pr?.headers?.get("server") || "").slice(0, 60), responseId: String(pr?.headers?.get("cf-ray") || pr?.headers?.get("x-request-id") || "").slice(0, 100), statut: null, code: null, etat: "", hasRedirect: false, hasReference: false, message: "Réponse KomiPay vide ou illisible" };
      order = { providerSummary, ...order, status: "pending", initiationUnknown: true, referenceMissing: !verifiableReference(referenceExterne), providerMessage: message, updatedAt: Date.now() };
      const mirror = requestMirror(order);
      await db.ref().update({ [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: mirror });
      return json({ ok: true, status: "pending", provider: "komipay", method: method.label, methodCode, purpose, planId: isPartnerRenewal ? "partner" : passCode, ebookId: isEbook ? ebookId : undefined, payerName, payerPhone, initiationUnknown: true, createdAt: now, referenceExterne, amount: chargedAmount, referenceTransaction: null, redirectUrl: null, komipayEnvironment: sandbox ? "sandbox" : "live", message }, 202);
    }

    const initiation = initiationDecision(pd, { httpOk: pr.ok, httpStatus: pr.status });
    if (initiation === "failed") {
      const message = providerFailureMessage(pd).slice(0, 240);
      order = { ...order, status: "failed", providerTerminal: true, referenceMissing: false, providerMessage: message, updatedAt: Date.now() };
      const mirror = { ...requestMirror(order), status: "rejected" };
      await db.ref().update({ [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: mirror });
      return json({ message, status: "failed", referenceExterne }, 400);
    }

    // La référence technique est indépendante de l’état : ne jamais remplacer
    // reference_transaction par ATTENTE/SUCCESS (régression corrigée ici).
    const state = transactionState(pd);
    const referenceTransaction = transactionReference(pd, { exclude: [referenceExterne] });
    const providerReferenceExterne = deepFindExternalReference(pd) || referenceExterne;
    const hasVerificationReference = Boolean(referenceTransaction || verifiableReference(referenceExterne));
    const initialStatusConfirmed = explicitSuccess(pd) && Boolean(referenceTransaction);
    const brand = method.card ? cardBrandFrom(pd) : null;
    const finalMethod = brand?.label || method.label, finalMethodCode = brand?.code || methodCode;
    const komipayHosts = komipayAllowedHosts(env("KOMIPAY_", "REDIRECT_HOSTS"));
    // Carte : champ redirect_portail_auth, puis tout champ « lien/url », puis un lien cité dans le message.
    // Le portail OTP peut être chez la banque (pas komipay.com) ; tout lien HTTPS sans identifiants est accepté.
    const cardRedirect = method.card ? cardRedirectFrom(pd, komipayHosts) : { raw: redirectFrom(pd) || deepFindRedirect(pd, 0, safeKomiPayRedirect), url: "" };
    const redirectRaw = cardRedirect.raw;
    const redirectUrl = cardRedirect.url;
    let refusedHost = "";
    if (method.card && redirectRaw && !redirectUrl) { try { refusedHost = new URL(String(redirectRaw)).hostname; } catch { refusedHost = "adresse illisible"; } }
    const threeDsProtocol = method.card ? threeDsProtocolFrom(pd) : "";
    const cardFlow = method.card ? cardAuthenticationFlow(pd) : null;
    const providerSummary = { environment: sandbox ? "sandbox" : "live", shape: responseKeyShape(pd), rawHead, httpStatus: pr?.status ?? null, contentType: String(pr?.headers?.get("content-type") || "").slice(0, 100), responseServer: String(pr?.headers?.get("server") || "").slice(0, 60), responseId: String(pr?.headers?.get("cf-ray") || pr?.headers?.get("x-request-id") || "").slice(0, 100), statut: pd?.statut ?? null, code: pd?.code ?? null, etat: String(pd?.etat ?? pd?.data?.transactionStatus ?? "").slice(0, 24), protocol3ds: threeDsProtocol || null, cardFlow: cardFlow?.kind || null, hasRedirect: Boolean(redirectRaw), hasReference: hasVerificationReference, message: String(pd?.message || "").replace(/(?:\d[ -]?){13,19}/g, "[masqué]").slice(0, 160) };
    order = {
      providerSummary,
      ...order, status: "pending", method: finalMethod, methodName: finalMethod, methodCode: finalMethodCode,
      referenceTransaction, providerReferenceExterne, referenceMissing: !hasVerificationReference, providerInitiatedAt: Date.now(), redirectUrl: redirectUrl || "", threeDsProtocol: threeDsProtocol || "",
      cardBrand: String(pd?.dataTransaction?.carte || pd?.data?.dataTransaction?.carte || "").slice(0, 30),
      providerAmounts: pd?.dataTransaction && typeof pd.dataTransaction === "object" ? { montant_total: Number(pd.dataTransaction.montant_total) || 0, montant_transaction: Number(pd.dataTransaction.montant_transaction) || 0, commission_totale: Number(pd.dataTransaction.commission_totale) || 0 } : null,
      codeAchat: String(pd?.code_achat || "").slice(0, 100), initialStatusConfirmed, providerState: state.slice(0, 30), updatedAt: Date.now(),
      ...(brand ? { methodVerifiedAt: Date.now() } : {}),
    };
    const mirror = requestMirror(order);
    const updates = { [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: mirror };
    if (isDeposit) updates[`${DB_ROOT}/depositRequests/${user.uid}/${referenceExterne}`] = { uid: user.uid, id: referenceExterne, amount: selected.amount, currency: "XOF", method: method.label, methodCode, status: "pending", createdAt: now, referenceExterne };
    if (isCampaign) {
      const c = camp.data, pk = camp.pkg;
      updates[`${DB_ROOT}/campaignRequests/${user.uid}/${referenceExterne}`] = {
        uid: user.uid, id: referenceExterne, title: c.title, category: c.category, channel: c.channel, productId: c.productId,
        description: c.description, targetUrl: c.targetUrl, packageId: c.packageId, packageName: pk.name, goal: pk.goal, price: pk.price,
        amount: pk.price, actionRate: pk.action, method: finalMethod, recipient: "KomiPay", transactionRef: referenceTransaction,
        referenceExterne, source: "komipay", status: "pending", createdAt: now, audience: c.audience, ...(hasVerificationReference ? {} : { referenceMissing: true }),
      };
    }
    await db.ref().update(updates);
    if (isDeposit) await db.ref(`${DB_ROOT}/depositRequests/${user.uid}/${referenceExterne}`).update({ provider: "komipay", payerPhone, status: "pending", method: finalMethod, referenceTransaction: referenceTransaction || "" });
    let message;
    if (!hasVerificationReference) message = "Aucune référence KomiPay exploitable n’est disponible. La commande reste en attente; ne paie pas une deuxième fois et contacte le support KomiPay.";
    else if (initialStatusConfirmed) message = "KomiPay indique que le paiement a été effectué. MSDN vérifie la transaction côté serveur avant d’activer le Pass.";
    else if (methodCode === "nita_transfert") message = order.codeAchat ? `Demande créée. Ouvre MyNITA → Règlement Achat → En ligne et utilise le code d’achat ${order.codeAchat}, puis reviens vérifier le paiement.` : "Demande créée. Ouvre MyNITA et valide l’achat en attente, puis reviens vérifier le paiement.";
    else if (methodCode === "amana_transfert") message = "Demande créée. Ouvre AmanaTa → Achats/Paiements pour confirmer l’opération, puis reviens vérifier le paiement.";
    else if (method.card && redirectUrl) {
      const protocolLabel = threeDsProtocol === "1" ? "3-D Secure v1" : threeDsProtocol === "2" ? "3-D Secure v2" : "3-D Secure";
      message = `${referenceTransaction ? "" : "La référence externe de cette commande sera utilisée pour la vérification. "}Authentification bancaire ${protocolLabel} requise. Le portail redirect_portail_auth de KomiPay sera affiché dans l’espace de paiement ; saisis tout code OTP uniquement sur cette page bancaire sécurisée. Garde cette page MSDN ouverte pendant le contrôle.`;
    }
    else if (method.card && initialStatusConfirmed) message = "KomiPay confirme directement le paiement de cette carte sans redirection 3-D Secure. MSDN vérifie la transaction avant d’activer le Pass.";
    else if (method.card && cardFlow?.kind === "failed") message = "KomiPay indique que le paiement par carte a échoué. Aucun Pass n’a été activé.";
    else if (method.card) message = `${referenceTransaction ? "" : "La référence externe de cette commande sera utilisée pour la vérification. "}La carte a été transmise à KomiPay. Selon la banque émettrice, l’authentification peut être 3-D Secure v1, 3-D Secure v2 ou ne pas être requise. MSDN attend une confirmation explicite avant d’activer le Pass.`;
    else message = "Demande de paiement créée. Le Pass ne sera activé qu’après confirmation côté serveur KomiPay.";

    if (method.card) message = `${message} [Diagnostic : état ${state || "inconnu"} · redirection ${redirectUrl ? "oui" : "non"}${refusedHost ? " · domaine refusé : " + refusedHost : ""} · reference_transaction ${referenceTransaction ? "oui" : "non"} · reference_externe ${verifiableReference(referenceExterne) ? "oui" : "non"}]`;
    return json({ ok: true, status: "pending", provider: "komipay", createdAt: Number(order.createdAt) || now, expiresAt: (Number(order.createdAt) || now) + 30 * 60 * 1000, purpose, planId: isPartnerRenewal ? "partner" : passCode, ebookId: isEbook ? ebookId : undefined, payerName, payerPhone, passName: selected.name, amount: chargedAmount, baseAmount: selected.baseAmount ?? selected.amount, referenceExterne, referenceTransaction: referenceTransaction || null, codeAchat: order.codeAchat || null, method: finalMethod, methodCode: finalMethodCode, initialStatusConfirmed, redirectUrl: redirectUrl || null, threeDsProtocol: threeDsProtocol || null, cardFlow: cardFlow?.kind || null, komipayEnvironment: sandbox ? "sandbox" : "live", message });
  } catch (error) {
    if (pendingOrderRef) {
      // pendingOrderRef n’existe qu’après la création d’une référence MSDN valide.
      await pendingOrderRef.update({ status: "pending", initiationUnknown: true, referenceMissing: false, updatedAt: Date.now() }).catch(() => {});
      if (pendingRequestRef) await pendingRequestRef.update({ status: "pending", initiationUnknown: true, referenceMissing: false, updatedAt: Date.now() }).catch(() => {});
    }
    console.error("payment-initiate error", error?.message || "server_error");
    const code = errCode(error);
    return json({ message: code === "KOMIPAY_ENV_MANQUANTE" ? "Identifiants KomiPay manquants côté serveur." : "Service de paiement temporairement indisponible.", code }, 503);
  }
}
