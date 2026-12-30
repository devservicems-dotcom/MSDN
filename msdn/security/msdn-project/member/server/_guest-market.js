import { readProviderJson } from "./_komipay-response.js";
// Paiements publics MSDN (sans compte) : commandes invitées, séparation stricte des prestataires.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
import { enqueueNotificationEmail } from "./_notify.js";
import { pushToUid } from "./_push-helper.js";
import { deepFindRedirect, komipayEnvironment, initiationDecision, transactionReference, deepFindReference, redirectFrom, safeKomiPayRedirect, safeCardAuthRedirect, providerFailureMessage, paymentStatusDecision, supportsTransactionStatus, encryptedCvvFrom, komipayAllowedHosts } from "./_komipay-response.js";
import { moneyfusionApiUrl, moneyfusionEnabled, moneyfusionPayload, moneyfusionWebhookUrl, moneyfusionStatusUrl, moneyfusionRedirectAllowed, moneyfusionExactUrl, moneyfusionPost, moneyfusionGet, moneyfusionVerifiedData, moneyfusionMatchesOrder, moneyfusionStatusDecision, moneyfusionSummary } from "./_moneyfusion.js";

export const ROOT = "msdn/v3";
export const GUEST_METHODS = {
  bank_card: { label: "Visa / Mastercard · KomiPay 3-D Secure", provider: "komipay", card: true },
  moneyfusion: { label: "MoneyFusion · paiement mobile", provider: "moneyfusion", fusion: true },
  // Compatibilité des anciennes commandes MyNITA/Amanata encore en attente.
  nita_transfert: { label: "MyNITA", provider: "komipay", sta: true },
  amana_transfert: { label: "Amanata", provider: "komipay", sta: true },
};
export const env = (p, n) => process.env[p + n];
export const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const httpsOnly = (u) => { try { const x = new URL(String(u || "").trim()); return x.protocol === "https:" && !x.username && !x.password ? x.href : ""; } catch { return ""; } };

export function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), databaseURL = env("FIREBASE_", "DATABASE_URL");
  if (!raw || !databaseURL) throw new Error("Configuration Firebase serveur manquante.");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

export function credentialsReady() { return Boolean(env("KOMIPAY_", "API_KEY") && env("KOMIPAY_", "LOGIN") && env("KOMIPAY_", "PASSWORD")); }
export function methodEnabled(code) {
  const m = GUEST_METHODS[code];
  if (!m) return false;
  if (m.fusion) return moneyfusionEnabled();
  if (!credentialsReady()) return false;
  // Décision du Fondateur (décembre 2026) : la carte bancaire n'est plus proposée.
  if (m.card) return false;
  const toggle = m.toggle;
  return !toggle || String(env("KOMIPAY_", toggle) || "false").trim().toLowerCase() === "true";
}

export function normalizeGuestPhone(v) {
  const s = String(v || "").trim().replace(/[\s().-]/g, "");
  if (/^\+227\d{8}$/.test(s)) return s;
  if (/^227\d{8}$/.test(s)) return `+${s}`;
  if (/^\d{8}$/.test(s)) return `+227${s}`;
  return "";
}
export function safeCardNumber(value) {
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
export function normalizeGuestExpiry(value) {
  const m = String(value || "").trim().match(/^(0[1-9]|1[0-2])\s*\/\s*(\d{2}|\d{4})$/);
  if (!m) return "";
  const mm = Number(m[1]), rawYear = m[2], yyyy = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
  const now = new Date(), year = now.getFullYear(), month = now.getMonth() + 1;
  if (yyyy < year || (yyyy === year && mm < month) || yyyy > year + 20) return "";
  return `${m[1]}/${String(yyyy).slice(-2)}`;
}
export function guestBrowserInfo(value) {
  const b = value && typeof value === "object" ? value : {};
  const width = Math.max(1, Math.min(10000, Number(b.screenWidth) || 390));
  const height = Math.max(1, Math.min(10000, Number(b.screenHeight) || 844));
  const size = width <= 250 && height <= 400 ? "01" : width <= 390 && height <= 400 ? "02" : width <= 500 && height <= 600 ? "03" : width <= 600 && height <= 400 ? "04" : "05";
  const tzRaw = Number(b.TZ);
  return { javaEnabled: b.javaEnabled === true, javascriptEnabled: true, JavascriptEnabled: true, screenHeight: String(Math.round(height)), screenWidth: String(Math.round(width)), TZ: Number.isFinite(tzRaw) ? Math.max(-12, Math.min(14, Math.round(tzRaw))) : 1, challengeWindowSize: size };
}

// Produit publié : recherche dans les emplacements Marketplace et catalogue e-books.
export async function findPublishedProduct(db, id) {
  for (const path of [`${ROOT}/publicMarketplace/${id}`, `${ROOT}/publicConfig/marketplace/${id}`, `${ROOT}/publicConfig/ebooks/${id}`, `${ROOT}/publicEbooks/${id}`]) {
    const v = (await db.ref(path).get()).val();
    if (v && typeof v === "object" && v.active !== false && v.status !== "removed" && v.status !== "hidden" && v.published !== false) return v;
  }
  return null;
}
export function productView(p, id) {
  const rawPrice = Number(p.price), price = Number.isFinite(rawPrice) ? Math.floor(rawPrice) : NaN;
  const sellerWhatsapp = String(p.sellerWhatsapp || p.whatsapp || "").replace(/\D/g, "");
  const ebookKind = String(p.kind || p.type || p.productType || "").toLowerCase().replace(/[\s_-]+/g, "");
  const sellerType = String(p.sellerType || "").toLowerCase(), contentSource = String(p.contentSource || "").toLowerCase();
  const explicitProvider = String(p.paymentProvider || p.payment_provider || p.provider || "").toLowerCase();
  const isChariow = explicitProvider === "chariow" || sellerType === "chariow" || contentSource === "chariow" || Boolean(p.chariowUrl || p.checkoutUrl);
  const paymentProvider = isChariow ? "chariow" : (explicitProvider === "moneyfusion" ? "moneyfusion" : "komipay");
  return {
    id, title: String(p.title || p.name || "Produit MSDN").slice(0, 120), price,
    isEbook: ebookKind.includes("ebook") || Boolean(String(p.author || "").trim()) || isChariow,
    sellerUid: String(p.sellerUid || p.ownerUid || p.uid || "").slice(0, 128), sellerName: String(p.sellerName || "Vendeur MSDN").slice(0, 120),
    sellerWhatsapp: sellerWhatsapp.length >= 8 ? sellerWhatsapp.slice(0, 15) : "",
    paymentProvider,
    fileUrl: httpsOnly(p.fileUrl || p.downloadUrl || ""),
  };
}

export async function komipayToken() {
  const apiKey = env("KOMIPAY_", "API_KEY"), login = env("KOMIPAY_", "LOGIN"), password = env("KOMIPAY_", "PASSWORD");
  const requested = komipayEnvironment(env("KOMIPAY_", "ENV"));
  if (!requested) return { error: json({ message: "KOMIPAY_ENV doit être exactement sandbox ou live. Aucun paiement n’a été lancé.", code: "KOMIPAY_ENV_INVALID" }, 503) };
  const sandbox = requested === "sandbox";
  if (sandbox && String(env("KOMIPAY_", "ALLOW_SANDBOX") || "").trim().toLowerCase() !== "true") return { error: json({ message: "L’environnement Sandbox KomiPay est désactivé côté serveur. Aucun paiement n’a été lancé.", code: "KOMIPAY_SANDBOX_DISABLED" }, 503) };
  const base = sandbox ? (env("KOMIPAY_", "SANDBOX_BASE_URL") || "http://sandbox.komipay.com:8181/APIs/mobile_money.php/customers-api-kp/v1") : (env("KOMIPAY_", "LIVE_BASE_URL") || "https://www.komipay.com/APIs/mobile_money.php/customers-api-kp/v1");
  const tokenUrl = sandbox ? (env("KOMIPAY_", "SANDBOX_TOKEN_URL") || "http://sandbox.komipay.com:8181/APIs/mobile_money.php/generateToken") : (env("KOMIPAY_", "LIVE_TOKEN_URL") || "https://www.komipay.com/APIs/mobile_money.php/generateToken");
  const tr = await fetch(tokenUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password, api_key: apiKey }), signal: AbortSignal.timeout(15000) });
  const td = await readProviderJson(tr);
  const token = String(td?.token || td?.access_token || "").trim();
  if (!tr.ok || td?.statut !== true || Number(td?.code) !== 200 || !token) return { error: json({ message: String(td?.message || "Impossible d’obtenir le jeton KomiPay.").slice(0, 220), code: "KOMIPAY_TOKEN_ERROR" }, 502) };
  return { token, apiKey, base, sandbox, environment: requested };
}

export async function guestRateLimit(db, req, scope, limit = 8) {
  const ip = String(req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim().slice(0, 100);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip || "unknown"));
  const key = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
  return hitRateLimit(db, scope, key, { limit, windowMs: 60 * 60 * 1000 });
}

// Crédit vendeur idempotent. Le nom du prestataire est conservé pour les audits.
export async function settleGuestOrder(db, reference, order, now) {
  const amount = Number(order.amount) || 0, sellerUid = String(order.sellerUid || ""), providerName = order.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay";
  if (!/^[A-Za-z0-9:_-]{6,160}$/.test(sellerUid) || !Number.isSafeInteger(amount) || amount <= 0) throw new Error("Commande vendeur invalide : crédit refusé.");
  const tx = await db.ref(`${ROOT}/users/${sellerUid}`).transaction(current => {
    if (!current) return;
    const credits = current.marketplaceCreditReferences && typeof current.marketplaceCreditReferences === "object" ? current.marketplaceCreditReferences : {};
    if (credits[reference]) return current;
    return { ...current, balance: Math.max(0, Number(current.balance) || 0) + amount, marketplaceCreditReferences: { ...credits, [reference]: now } };
  });
  if (!tx.committed) throw new Error("Le portefeuille du vendeur n’a pas pu être crédité. Le paiement sera revérifié sans nouveau débit.");
  const lock = await db.ref(`${ROOT}/guestOrders/${reference}`).transaction(cur => {
    if (!cur || cur.status !== "pending") return;
    return { ...cur, status: "paid", paidAt: now, updatedAt: now, verifiedBy: providerName };
  });
  if (!lock.committed || !lock.snapshot.exists()) return false;
  const sale = { reference, productId: order.productId, title: order.title, amount, sellerUid, sellerName: order.sellerName || "Vendeur MSDN", buyerName: order.payerName || "Acheteur MSDN", buyerEmail: order.payerEmail || "", buyerPhone: order.payerPhone || "", status: "paid", provider: order.provider || "komipay", verifiedBy: providerName, createdAt: now, guest: true };
  await db.ref().update({
    [`${ROOT}/marketSales/${sellerUid}/${reference}`]: sale,
    [`${ROOT}/notifications/${sellerUid}/${reference}`]: { id: reference, title: "Nouvelle vente confirmée", message: `${providerName} a confirmé une vente de ${amount} FCFA pour ${order.title}.`, type: "marketplace_sale", createdAt: now, read: false },
  });
  await Promise.all([
    pushToUid(db, sellerUid, { title: "Nouvelle vente confirmée", body: `${providerName} a confirmé une vente de ${amount} FCFA pour ${order.title}.`.slice(0, 160), url: "/utilisateur/" }).catch(() => {}),
    enqueueNotificationEmail(db, sellerUid, { title: "Nouvelle vente confirmée", message: `${providerName} a confirmé une vente de ${amount} FCFA pour ${order.title}.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `guest-sale:${reference}` }).catch(() => {}),
  ]);
  return true;
}

export { deepFindRedirect, initiationDecision, transactionReference, deepFindReference, redirectFrom, safeKomiPayRedirect, safeCardAuthRedirect, providerFailureMessage, paymentStatusDecision, supportsTransactionStatus, encryptedCvvFrom, komipayAllowedHosts, moneyfusionApiUrl, moneyfusionEnabled, moneyfusionPayload, moneyfusionWebhookUrl, moneyfusionStatusUrl, moneyfusionRedirectAllowed, moneyfusionExactUrl, moneyfusionPost, moneyfusionGet, moneyfusionVerifiedData, moneyfusionMatchesOrder, moneyfusionStatusDecision, moneyfusionSummary, getDatabase, adminApp as _adminApp };
