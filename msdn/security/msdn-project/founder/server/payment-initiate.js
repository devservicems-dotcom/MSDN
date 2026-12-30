import { addedFeeOf } from "./_activation.js";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { sanitizeCampaign } from "./_campaign.js";
import { priceFor } from "./_promo.js";
import { parseProviderBody, cardRedirectFrom, transactionReference as kpTransactionReference } from "./_komipay-response.js";

const DB_ROOT = "msdn/v3";
const env = (prefix, name) => process.env[prefix + name];
const PASS = { starter: { name: "Starter", amount: 2000 }, vip: { name: "VIP", amount: 5000 } };
const METHODS = {
  nita_transfert: { label: "MyNITA", sta: true },
  amana_transfert: { label: "Amanata", sta: true },
  bank_card: { label: "Visa / Mastercard", card: true, sta: false },
};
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
function normalizePhone(v) {
  const s = String(v || "").trim().replace(/[\s().-]/g, "");
  if (/^\+227\d{8}$/.test(s)) return s;
  if (/^227\d{8}$/.test(s)) return `+${s}`;
  if (/^\d{8}$/.test(s)) return `+227${s}`;
  return s;
}
function transactionReference(data) {
  const candidates = [data?.reference_transaction, data?.dataTransaction?.reference_transaction, data?.data?.reference_transaction, data?.transaction?.reference_transaction, data?.transaction?.referenceTransaction, data?.referenceTransaction, data?.reference, data?.dataTransaction?.reference, data?.data?.reference];
  return String(candidates.find((v) => v !== undefined && v !== null && String(v).trim() !== "") || "").trim();
}
function transactionState(data) {
  return String(data?.etat ?? data?.status ?? data?.state ?? data?.dataTransaction?.etat ?? data?.data?.etat ?? data?.data?.transactionStatus ?? "").trim().toUpperCase();
}
function explicitSuccess(data, methodCode) {
  const state = transactionState(data), message = String(data?.message || "");
  if (["SUCCESS", "SUCCES", "PAID", "COMPLETED"].includes(state)) return true;
  // Dans sa documentation B2C, KomiPay décrit le paiement opérateur terminé par
  // code 200 + statut vrai + message explicite de règlement effectué. Une réponse
  // « en attente » ne passe jamais cette vérification.
  return data?.statut === true && /paiement\s+effectu[eé]\s+avec\s+succ[eè]s/i.test(message) && !/attente|pending/i.test(message);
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
function getBrowserInfo(value) {
  const b = value && typeof value === "object" ? value : {};
  const width = Math.max(1, Math.min(10000, Number(b.screenWidth) || 390));
  const height = Math.max(1, Math.min(10000, Number(b.screenHeight) || 844));
  const size = width <= 250 && height <= 400 ? "01" : width <= 390 && height <= 400 ? "02" : width <= 500 && height <= 600 ? "03" : width <= 600 && height <= 400 ? "04" : "05";
  const tzRaw = Number(b.TZ);
  return { javaEnabled: b.javaEnabled === true, javascriptEnabled: true, screenHeight: String(Math.round(height)), screenWidth: String(Math.round(width)), TZ: Number.isFinite(tzRaw) ? Math.max(-12, Math.min(14, Math.round(tzRaw))) : 1, challengeWindowSize: size };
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
function makeOrder({ uid, email, reference, payerName, payerPhone, selected, planCode, method, methodCode, now, sandbox, purpose, campaign }) {
  return {
    uid, userUid: uid, id: reference, name: payerName, email: email || "", purpose,
    ...(purpose === "campaign" ? { campaign } : {}), planId: planCode || "", planName: selected.name,
    amount: selected.amount, baseAmount: selected.baseAmount ?? selected.amount,
    normalAmount: selected.normal || selected.amount, promoApplied: !!selected.promo,
    currency: "XOF", method: method.label, methodName: method.label, methodCode,
    payerName, payerPhone, recipient: "KomiPay", referenceExterne: reference,
    referenceTransaction: "", providerReferenceExterne: reference, redirectUrl: "", threeDsProtocol: "", status: "initiating", createdAt: now,
    komipayEnvironment: sandbox ? "sandbox" : "live", referenceMissing: true,
  };
}
function requestMirror(order) {
  // Important : cette copie n'inclut jamais numéro de carte, expiration ni CVV.
  const { uid, userUid, id, name, email, purpose, campaign, planId, planName, amount, baseAmount, normalAmount, promoApplied, currency, method, methodName, methodCode, payerName, payerPhone, recipient, referenceExterne, referenceTransaction, providerReferenceExterne, status, createdAt, komipayEnvironment, referenceMissing, initialStatusConfirmed } = order;
  // Le miroir partagé avec Fondateur ne contient jamais de lien 3DS/OTP ni de code d'achat.
  const result = { uid, userUid, id, name, email, purpose, ...(campaign ? { campaign } : {}), planId, planName, amount, baseAmount, normalAmount, promoApplied, currency, method, methodName, methodCode, payerName, payerPhone, recipient, referenceExterne, referenceTransaction, providerReferenceExterne, status, createdAt, komipayEnvironment, referenceMissing, initialStatusConfirmed };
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
    const kind = String(body?.kind || "").trim().toLowerCase();
    const isDeposit = kind === "deposit", isCampaign = kind === "campaign", isPass = !isDeposit && !isCampaign;
    const passCode = isPass ? String(body?.passCode || "").trim().toLowerCase() : "";
    const methodCode = String(body?.mobileMoney || "").trim().toLowerCase(), method = METHODS[methodCode];
    if (isDeposit) return json({ message: "Les dépôts de portefeuille ne sont pas disponibles dans ce parcours." }, 410);
    if (isPass && !PASS[passCode]) return json({ message: "Pass invalide." }, 400);
    if (!method) return json({ message: "Choisis un moyen de paiement KomiPay valide." }, 400);
    if (isCampaign && method.card) return json({ message: "Le paiement par carte n’est pas proposé pour cette opération de campagne dans ce formulaire." }, 400);

    const camp = isCampaign ? sanitizeCampaign(body?.campaign) : null;
    if (isCampaign && camp.error) return json({ message: camp.error }, 400);
    const payerName = String(body?.payerName || "").trim().replace(/\s+/g, " ").slice(0, 120);
    const payerPhone = normalizePhone(body?.payerPhone);
    if (!payerName) return json({ message: "Nom et prénom du payeur obligatoires." }, 400);
    if (!/^\+227\d{8}$/.test(payerPhone)) return json({ message: "Numéro nigérien invalide. Utilise +227XXXXXXXX." }, 400);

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
    if (!snap.exists()) return json({ message: "Profil membre introuvable." }, 404);
    const current = snap.val() || {};
    if (current.banned === true) return json({ message: "Compte bloqué. Contacte le support avant toute opération de paiement." }, 403);
    const configured = isPass ? ((await db.ref(`${DB_ROOT}/publicConfig/passPlans/${passCode}`).get()).val() || {}) : {};
    const selected = isCampaign
      ? { name: "Visibilité · " + camp.pkg.name, amount: camp.pkg.price }
      : { name: String(configured.name || PASS[passCode].name), amount: Number(priceFor(configured, Date.now()).price || PASS[passCode].amount), promo: priceFor(configured, Date.now()).promo, normal: Number(configured.price) || null };
    if (!Number.isSafeInteger(selected.amount) || selected.amount <= 0) return json({ message: "Prix de l’offre invalide dans la configuration." }, 500);
    if (isPass) {
      const feeSnap = (await db.ref(`${DB_ROOT}/publicConfig/commissionSettings`).get()).val();
      const fee = addedFeeOf(feeSnap);
      if (fee > 0) { selected.baseAmount = selected.amount; selected.amount += fee; }
    }
    const ranks = { starter: 1, vip: 2 };
    const currentRank = String(current.planStatus || "").toLowerCase() === "active" ? (ranks[normPlan(current.planId || current.planName)] || 0) : 0;
    const selectedRank = ranks[passCode] || 0;

    const prevOrders = (await db.ref(`${DB_ROOT}/paymentOrders/${user.uid}`).get()).val() || {};
    if (Object.values(prevOrders).some((o) => o && ["initiating", "pending"].includes(String(o.status || "").toLowerCase()))) {
      return json({ message: "Tu as déjà un paiement en cours. Ouvre la commande en attente et vérifie son statut avant de payer une deuxième fois." }, 409);
    }

    const referenceExterne = `MSDN-${user.uid.slice(0, 10)}-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const now = Date.now(), orderRef = db.ref(`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`), requestRef = db.ref(`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`);
    const apiKey = env("KOMIPAY_", "API_KEY"), login = env("KOMIPAY_", "LOGIN"), password = env("KOMIPAY_", "PASSWORD");
    if (!apiKey || !login || !password) throw new Error("Identifiants KomiPay non configurés");
    // La Sandbox doit être autorisée séparément pour éviter toute mauvaise configuration Live.
    const sandbox = env("KOMIPAY_", "ALLOW_SANDBOX") === "true" && String(env("KOMIPAY_", "ENV") || "live").trim().toLowerCase() === "sandbox";
    const apiBase = sandbox ? (env("KOMIPAY_", "SANDBOX_BASE_URL") || "http://sandbox.komipay.com:8181/APIs/mobile_money.php/customers-api-kp/v1") : (env("KOMIPAY_", "LIVE_BASE_URL") || "https://www.komipay.com/APIs/mobile_money.php/customers-api-kp/v1");
    const tokenUrl = sandbox ? (env("KOMIPAY_", "SANDBOX_TOKEN_URL") || "http://sandbox.komipay.com:8181/APIs/mobile_money.php/generateToken") : (env("KOMIPAY_", "LIVE_TOKEN_URL") || "https://www.komipay.com/APIs/mobile_money.php/generateToken");
    const tr = await fetch(tokenUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password, api_key: apiKey }), signal: AbortSignal.timeout(7000) });
    const td = await tr.json().catch(() => ({})), komiToken = String(td?.token || td?.access_token || "").trim();
    if (!tr.ok || !komiToken) return json({ message: String(td?.message || "Impossible d’obtenir le jeton KomiPay.").slice(0, 220), code: "KOMIPAY_TOKEN_ERROR" }, 502);

    let encryptedCvv = "";
    if (method.card) {
      const encResponse = await fetch(`${apiBase}/crypt-cvv`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${komiToken}`, keypass: env("KOMIPAY_", "KEYPASS") }, body: JSON.stringify({ api_key: apiKey, cvv_number: cvv }), signal: AbortSignal.timeout(7000) });
      const enc = await encResponse.json().catch(() => ({}));
      encryptedCvv = String(enc?.cvv_encrpyt || enc?.cvv_encrypt || "").trim();
      if (!encResponse.ok || enc?.statut !== true || !encryptedCvv) return json({ message: String(enc?.message || "KomiPay n’a pas pu chiffrer le CVV. Aucun paiement n’a été lancé.").slice(0, 220), code: "KOMIPAY_CVV_ENCRYPTION_FAILED" }, 502);
    }

    const purpose = isCampaign ? "campaign" : "pass";
    let order = makeOrder({ uid: user.uid, email: user.email, reference: referenceExterne, payerName, payerPhone, selected, planCode: passCode, method, methodCode, now, sandbox, purpose, campaign: isCampaign ? camp.data : undefined });
    await db.ref().update({ [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: requestMirror(order) });
    pendingOrderRef = orderRef; pendingRequestRef = requestRef;

    const amountText = String(selected.amount);
    let payload;
    const requestHeaders = { "Content-Type": "application/json", Authorization: `Bearer ${komiToken}` };
    if (method.card) {
      payload = {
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

    let pr, pd = {};
    try {
      pr = await fetch(`${apiBase}/b2c_standard`, { method: "POST", headers: requestHeaders, body: JSON.stringify(payload), signal: AbortSignal.timeout(60000) });
      pd = parseProviderBody(await pr.text().catch(() => "")).data;
    } catch (e) {
      // Réponse réseau incertaine : la demande reste enregistrée et on évite tout double paiement.
      order = { ...order, status: "pending", initiationUnknown: true, referenceMissing: true, updatedAt: Date.now() };
      const mirror = requestMirror(order);
      await db.ref().update({ [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: mirror });
      return json({ ok: true, status: "pending", referenceExterne, message: "La réponse de KomiPay n’a pas pu être récupérée. La commande est conservée pour vérification : ne relance pas le paiement et contacte le support si elle reste bloquée." }, 202);
    } finally {
      // Évite de garder plus longtemps que nécessaire les données carte en mémoire.
      cardNumber = ""; cardExpiry = ""; cvv = ""; encryptedCvv = ""; payload = null;
    }

    const code = Number(pd?.code || pr.status || 0), rejected = !pr.ok || pd?.statut === false || code >= 400 || /solde|insuffisant|insufficient|fonds/i.test(String(pd?.message || ""));
    if (rejected) {
      const message = String(pd?.message || "KomiPay a refusé la demande de paiement.").slice(0, 220);
      order = { ...order, status: "failed", referenceMissing: false, providerMessage: message, updatedAt: Date.now() };
      const mirror = { ...requestMirror(order), status: "rejected" };
      await db.ref().update({ [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: mirror });
      return json({ message, status: "failed", referenceExterne }, 400);
    }

    const referenceTransaction = kpTransactionReference(pd, { exclude: [referenceExterne] }) || transactionReference(pd), state = transactionState(pd);
    const initialStatusConfirmed = explicitSuccess(pd, methodCode) && Boolean(referenceTransaction);
    const brand = method.card ? cardBrandFrom(pd) : null;
    const finalMethod = brand?.label || method.label, finalMethodCode = brand?.code || methodCode;
    // Lien de la page OTP : champ redirect_portail_auth ou variante, nettoyé, HTTPS obligatoire.
    const redirectUrl = method.card ? cardRedirectFrom(pd).url : "";
    order = {
      ...order, status: "pending", method: finalMethod, methodName: finalMethod, methodCode: finalMethodCode,
      referenceTransaction, providerReferenceExterne: String(pd?.reference_externe || pd?.dataTransaction?.reference_externe || referenceExterne).slice(0, 180), referenceMissing: !referenceTransaction, codeAchat: String(pd?.code_achat || "").slice(0, 100), redirectUrl: redirectUrl || "", threeDsProtocol: String(pd?.protocol3ds || pd?.data?.protocol3ds || "").slice(0, 12),
      initialStatusConfirmed, providerState: state.slice(0, 30), updatedAt: Date.now(),
      ...(brand ? { methodVerifiedAt: Date.now() } : {}),
    };
    const mirror = requestMirror(order);
    const updates = { [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order, [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: mirror };
    if (isCampaign) {
      const c = camp.data, pk = camp.pkg;
      updates[`${DB_ROOT}/campaignRequests/${user.uid}/${referenceExterne}`] = {
        uid: user.uid, id: referenceExterne, title: c.title, category: c.category, channel: c.channel, productId: c.productId,
        description: c.description, targetUrl: c.targetUrl, packageId: c.packageId, packageName: pk.name, goal: pk.goal, price: pk.price,
        amount: pk.price, actionRate: pk.action, method: finalMethod, recipient: "KomiPay", transactionRef: referenceTransaction,
        referenceExterne, source: "komipay", status: "pending", createdAt: now, audience: c.audience, ...(referenceTransaction ? {} : { referenceMissing: true }),
      };
    }
    await db.ref().update(updates);
    let message;
    if (!referenceTransaction) message = "KomiPay n’a pas renvoyé de référence vérifiable. La commande reste en attente; ne paie pas une deuxième fois et contacte le support KomiPay.";
    else if (initialStatusConfirmed) message = "KomiPay indique que le paiement a été effectué. MSDN vérifie la transaction côté serveur avant d’activer le Pass.";
    else if (methodCode === "nita_transfert") message = order.codeAchat ? `Demande créée. Ouvre MyNITA → Règlement Achat → En ligne et utilise le code d’achat ${order.codeAchat}, puis reviens vérifier le paiement.` : "Demande créée. Ouvre MyNITA et valide l’achat en attente, puis reviens vérifier le paiement.";
    else if (methodCode === "amana_transfert") message = "Demande créée. Ouvre Amanata → Achats/Paiements pour confirmer l’opération, puis reviens vérifier le paiement.";
    else if (method.card && state === "ATTENTE" && redirectUrl) message = "Authentification bancaire requise. Tu vas être redirigé vers le portail sécurisé 3‑D Secure de KomiPay.";
    else message = "Demande de paiement créée. Le Pass ne sera activé qu’après confirmation côté serveur KomiPay.";

    return json({ ok: true, status: "pending", provider: "komipay", passName: selected.name, amount: selected.amount, baseAmount: selected.baseAmount ?? selected.amount, referenceExterne, referenceTransaction: referenceTransaction || null, codeAchat: order.codeAchat || null, method: finalMethod, methodCode: finalMethodCode, initialStatusConfirmed, redirectUrl: redirectUrl || null, threeDsProtocol: order.threeDsProtocol || null, komipayEnvironment: sandbox ? "sandbox" : "live", message });
  } catch (error) {
    if (pendingOrderRef) {
      await pendingOrderRef.update({ status: "pending", initiationUnknown: true, referenceMissing: true, updatedAt: Date.now() }).catch(() => {});
      if (pendingRequestRef) await pendingRequestRef.update({ status: "pending", initiationUnknown: true, referenceMissing: true, updatedAt: Date.now() }).catch(() => {});
    }
    console.error("payment-initiate error", error?.message || "server_error");
    const code = errCode(error);
    return json({ message: code === "KOMIPAY_ENV_MANQUANTE" ? "Identifiants KomiPay manquants côté serveur." : "Service de paiement temporairement indisponible.", code }, 503);
  }
}
