// Guichet-KomiPay (paiement hébergé : cartes Visa/Mastercard et autres options KomiPay).
// Documentation KomiPay : POST {base}/generate-payment-gateway { api_key, montant_a_payer, url_retour }
// -> { code:200, statut:true, lien_guichet }. Aucune donnée de carte ne passe par MSDN.
// SÉCURITÉ : cette fonction n'active JAMAIS un Pass. Elle crée une commande « en attente » ; l'activation exige
// une confirmation vérifiée (payment-status si KomiPay fournit une référence, sinon validation du Fondateur).
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { priceFor } from "./_promo.js";
import { addedFeeOf } from "./_activation.js";

const DB_ROOT = "msdn/v3";
const env = (p, n) => process.env[p + n];
const PASS = { starter: { name: "Starter", amount: 2000 }, vip: { name: "VIP", amount: 5000 } };
const RANK = { starter: 1, vip: 2 };
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), databaseURL = env("FIREBASE_", "DATABASE_URL");
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
export const gatewayEnabled = () => String(env("KOMIPAY_", "GATEWAY_ENABLED") || "").trim().toLowerCase() === "true";
const refOf = (d) => String(d?.reference_transaction ?? d?.dataTransaction?.reference_transaction ?? d?.data?.reference_transaction ?? "").trim();
// Le lien renvoyé doit être en https et sur un domaine KomiPay avant d'être donné au navigateur.
export function safeGatewayLink(v) {
  try { const u = new URL(String(v || "")); return u.protocol === "https:" && /(^|\.)komipay\.com$/i.test(u.hostname) ? u.toString() : ""; } catch { return ""; }
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp(), h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ message: "Adresse e-mail non vérifiée." }, 403);
    const body = await req.json().catch(() => ({}));
    if (body?.check === true) return json({ enabled: gatewayEnabled() });
    if (!gatewayEnabled()) return json({ message: "Le paiement par carte n’est pas encore activé.", code: "GATEWAY_DISABLED" }, 403);

    const passCode = String(body?.passCode || "").trim().toLowerCase();
    if (!PASS[passCode]) return json({ message: "Pass invalide." }, 400);
    const payerName = String(body?.payerName || user.name || user.displayName || (user.email ? user.email.split("@")[0] : "Membre MSDN")).trim().slice(0, 120) || "Membre MSDN";

    const db = getDatabase(app), snap = await db.ref(`${DB_ROOT}/users/${user.uid}`).get();
    if (!snap.exists()) return json({ message: "Profil membre introuvable." }, 404);
    const current = snap.val() || {};
    if (current.banned === true) return json({ message: "Compte bloqué. Contacte le support." }, 403);
    const curRank = String(current.planStatus || "").toLowerCase() === "active" ? (RANK[String(current.planId || "").toLowerCase()] || 0) : 0;
    const existingOrders = (await db.ref(`${DB_ROOT}/paymentOrders/${user.uid}`).get()).val() || {};
    if (Object.values(existingOrders).some((o) => o && o.purpose === "pass" && o.status === "pending" && Date.now() - Number(o.createdAt || 0) < 10 * 60 * 1000))
      return json({ message: "Une demande de paiement est déjà en attente. Vérifie-la avant de générer un nouveau lien." }, 409);

    // Le prix vient du serveur, jamais du navigateur.
    const configured = (await db.ref(`${DB_ROOT}/publicConfig/passPlans/${passCode}`).get()).val() || {};
    const pr = priceFor(configured, Date.now());
    let amount = Number(pr.price || PASS[passCode].amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) return json({ message: "Prix du Pass invalide." }, 500);
    const baseAmount = amount;
    const fee = addedFeeOf((await db.ref(`${DB_ROOT}/publicConfig/commissionSettings`).get()).val());
    if (fee > 0) amount += fee;

    const prev = (await db.ref(`${DB_ROOT}/paymentOrders/${user.uid}`).get()).val() || {};
    if (Object.values(prev).some((o) => o && o.status === "pending" && Date.now() - Number(o.createdAt || 0) < 10 * 60 * 1000))
      return json({ message: "Une demande de paiement est déjà en cours. Vérifie-la avant d’en créer une nouvelle." }, 409);

    const apiKey = env("KOMIPAY_", "API_KEY"), login = env("KOMIPAY_", "LOGIN"), password = env("KOMIPAY_", "PASSWORD");
    if (!apiKey || !login || !password) throw new Error("Identifiants KomiPay non configurés");
    // La Sandbox n’est utilisable que si elle est explicitement autorisée par le déploiement.
    // Cela évite qu’une simple valeur ENV mal renseignée détourne un paiement réel vers la Sandbox.
    const sandbox = env("KOMIPAY_", "ALLOW_SANDBOX") === "true" && String(env("KOMIPAY_", "ENV") || "live").trim().toLowerCase() === "sandbox";
    const base = sandbox ? (env("KOMIPAY_", "SANDBOX_BASE_URL") || "http://sandbox.komipay.com:8181/APIs/mobile_money.php/customers-api-kp/v1") : (env("KOMIPAY_", "LIVE_BASE_URL") || "https://www.komipay.com/APIs/mobile_money.php/customers-api-kp/v1");
    const tokenUrl = sandbox ? (env("KOMIPAY_", "SANDBOX_TOKEN_URL") || "http://sandbox.komipay.com:8181/APIs/mobile_money.php/generateToken") : (env("KOMIPAY_", "LIVE_TOKEN_URL") || "https://www.komipay.com/APIs/mobile_money.php/generateToken");
    const tr = await fetch(tokenUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password, api_key: apiKey }) });
    const td = await tr.json().catch(() => ({})), token = String(td?.token || "").trim();
    if (!tr.ok || !token) return json({ message: "Impossible d’obtenir le jeton KomiPay." }, 502);

    // Créer la référence MSDN avant le guichet pour pouvoir la transmettre dans l'URL de retour.
    // Ce paramètre permet de retrouver la commande au retour du navigateur; ce n'est PAS une preuve de paiement.
    const referenceExterne = `MSDN-${user.uid.slice(0, 10)}-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    // url_retour : adresse sans protocole (KomiPay l’ajoute). Conserver un identifiant non secret pour le rapprochement.
    const site = String(env("SITE_", "URL") || env("URL", "") || "").replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    if (!site) throw new Error("SITE_URL manquante");
    const returnUrl = `${site}/utilisateur/?komipay_return=1&order=${encodeURIComponent(referenceExterne)}`;
    const gr = await fetch(`${base}/generate-payment-gateway`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ api_key: apiKey, montant_a_payer: String(amount), url_retour: returnUrl }),
    });
    const gd = await gr.json().catch(() => ({}));
    const link = safeGatewayLink(gd?.lien_guichet);
    if (!gr.ok || gd?.statut === false || !link) return json({ message: gd?.message || "KomiPay a refusé la création du guichet." }, 502);

    const now = Date.now(), referenceTransaction = refOf(gd);
    const order = { uid: user.uid, userUid: user.uid, id: referenceExterne, name: payerName, email: user.email || "", purpose: "pass", planId: passCode, planName: String(configured.name || PASS[passCode].name), amount, baseAmount, currency: "XOF", method: "Guichet KomiPay — moyen à confirmer", methodCode: "gateway_pending", payerName, recipient: "KomiPay", referenceExterne, referenceTransaction, referenceMissing: !referenceTransaction, status: "pending", createdAt: now, komipayEnvironment: sandbox ? "sandbox" : "live", gateway: true };
    await db.ref().update({
      [`${DB_ROOT}/paymentOrders/${user.uid}/${referenceExterne}`]: order,
      [`${DB_ROOT}/paymentRequests/${user.uid}/${referenceExterne}`]: { ...order, status: "pending" },
    });
    return json({ ok: true, status: "pending", referenceExterne, link, amount, baseAmount, autoVerify: !!referenceTransaction,
      message: "Guichet KomiPay créé. Paie par carte sur la page KomiPay. Le Pass reste inactif jusqu’à confirmation vérifiée." });
  } catch (e) {
    console.error("payment-gateway error", e?.message || "server_error");
    return json({ message: "Service de paiement temporairement indisponible." }, 503);
  }
}
