import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
import { komipayAllowedHosts, safeCardAuthRedirect } from "./_komipay-response.js";
import { moneyfusionExactUrl, moneyfusionRedirectAllowed } from "./_moneyfusion.js";

const DB_ROOT = "msdn/v3";
const env = (prefix, name) => process.env[prefix + name];
const TERMINAL = new Set(["paid", "success", "failed", "rejected", "refused", "expired", "cancelled", "canceled"]);
const ALLOWED_METHODS = new Set(["moneyfusion", "nita_transfert", "amana_transfert", "bank_card", "visa", "mastercard"]);
const ALLOWED_PURPOSES = new Set(["pass", "partner_subscription"]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON");
  const databaseURL = env("FIREBASE_", "DATABASE_URL");
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  let serviceAccount;
  try { serviceAccount = JSON.parse(raw); } catch { throw new Error("Service account Firebase invalide"); }
  return initializeApp({ credential: cert(serviceAccount), databaseURL });
}

function safeOrderForClient(order, reference, uid) {
  const provider = String(order.provider || (order.methodCode === "moneyfusion" ? "moneyfusion" : "komipay")).toLowerCase();
  const methodCode = String(order.methodCode || "").toLowerCase();
  const status = String(order.status || "pending").toLowerCase();
  let redirectUrl = "";
  if (provider === "moneyfusion" && moneyfusionRedirectAllowed(order.redirectUrl)) {
    redirectUrl = moneyfusionExactUrl(order.redirectUrl);
  } else if (provider === "komipay" && ["bank_card", "visa", "mastercard"].includes(methodCode)) {
    redirectUrl = safeCardAuthRedirect(order.redirectUrl, komipayAllowedHosts(env("KOMIPAY_", "REDIRECT_HOSTS")));
  }
  const canSwitchPayment = status === "pending" && provider === "moneyfusion" && methodCode === "moneyfusion"
    && order.initiationUnknown === true && !order.moneyfusionToken && !order.redirectUrl && !order.providerInitiatedAt
    && !order.alternatePaymentAttemptReference && Date.now() - (Number(order.createdAt) || 0) >= 45_000
    && Date.now() - (Number(order.createdAt) || 0) < 30 * 60 * 1000
    && ["pass", "partner_subscription", "ebook"].includes(String(order.purpose || "pass"));
  return {
    ok: true,
    found: true,
    uid,
    referenceExterne: reference,
    provider,
    status,
    method: String(order.methodName || order.method || (provider === "moneyfusion" ? "MoneyFusion" : "KomiPay")).slice(0, 100),
    methodCode,
    planId: String(order.planId || "").slice(0, 40),
    planName: String(order.planName || "").slice(0, 120),
    purpose: String(order.purpose || "pass").slice(0, 40),
    ebookId: order.purpose === "ebook" ? String(order.ebookId || "").slice(0, 160) : undefined,
    payerName: String(order.payerName || order.name || "").slice(0, 120),
    payerPhone: String(order.payerPhone || "").slice(0, 24),
    initiationUnknown: order.initiationUnknown === true,
    canSwitchPayment,
    amount: Number(order.chargedAmount || order.amount) || 0,
    baseAmount: Number(order.baseAmount || order.amount) || 0,
    createdAt: Number(order.createdAt) || Date.now(),
    expiresAt: (Number(order.createdAt) || Date.now()) + 30 * 60 * 1000,
    referenceTransaction: String(order.referenceTransaction || "").slice(0, 180) || null,
    codeAchat: String(order.codeAchat || "").slice(0, 100) || null,
    redirectUrl,
    message: status === "paid"
      ? "Paiement retrouvé. MSDN vérifie et synchronise la confirmation côté serveur."
      : TERMINAL.has(status)
        ? String(order.providerMessage || "Le prestataire a communiqué le statut de cette commande.").slice(0, 220)
        : order.initiationUnknown
          ? "La demande a été enregistrée, mais la réponse du prestataire est incertaine. Ne repaie pas ; vérifie le statut de cette commande."
          : provider === "moneyfusion"
            ? "Commande retrouvée. Ouvre le guichet MoneyFusion pour terminer le paiement, puis reviens vérifier le statut."
            : methodCode === "nita_transfert"
              ? (order.codeAchat ? `Commande retrouvée. Ouvre MyNITA → Règlement Achat → En ligne et utilise le code ${String(order.codeAchat).slice(0, 100)}.` : "Commande retrouvée. Ouvre MyNITA → Règlement Achat → En ligne, confirme l’achat en attente, puis actualise le statut.")
              : methodCode === "amana_transfert"
                ? "Commande retrouvée. Ouvre AmanaTa → Achats/Paiements, confirme l’opération, puis actualise le statut."
                : "Commande retrouvée. Vérifie le statut auprès du prestataire avant toute nouvelle tentative.",
  };
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const authorization = req.headers.get("authorization") || "";
    const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!bearer) return json({ message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ message: "Adresse e-mail non vérifiée." }, 403);

    const db = getDatabase(app);
    const rate = await hitRateLimit(db, "paymentRecover", user.uid, { limit: 15, windowMs: 60 * 1000 });
    if (!rate.allowed) return json({ ok: false, code: "PAYMENT_RECOVER_RATE_LIMIT", message: "Trop de recherches rapprochées. Attends quelques secondes avant de réessayer." }, 429);

    const body = await req.json().catch(() => ({}));
    const explicitReference = String(body.referenceExterne || "").trim();
    let reference = "";
    let order = null;

    if (explicitReference) {
      if (!/^MSDN-[A-Za-z0-9_-]{10,180}$/.test(explicitReference)) return json({ message: "Référence de paiement invalide." }, 400);
      const snap = await db.ref(`${DB_ROOT}/paymentOrders/${user.uid}/${explicitReference}`).get();
      if (snap.exists()) {
        const value = snap.val() || {};
        if (value.userUid !== user.uid && value.uid !== user.uid) return json({ message: "Accès refusé." }, 403);
        reference = explicitReference;
        order = value;
      }
    } else {
      const now = Date.now();
      const methodCode = String(body.methodCode || "").trim().toLowerCase();
      const planId = String(body.planId || "").trim().toLowerCase();
      const purpose = String(body.purpose || "pass").trim().toLowerCase();
      if (!ALLOWED_METHODS.has(methodCode)) return json({ message: "Moyen de paiement invalide pour la récupération." }, 400);
      if (!ALLOWED_PURPOSES.has(purpose)) return json({ message: "Type de commande invalide." }, 400);
      if (planId && !/^(starter|vip|partner)$/.test(planId)) return json({ message: "Offre de paiement invalide." }, 400);
      const rawSince = Number(body.since);
      const since = Number.isFinite(rawSince) && rawSince > 0
        ? Math.max(now - (planId ? 30 : 2) * 60 * 1000, Math.min(now + 15000, rawSince))
        : now - (planId ? 2 : 1) * 60 * 1000;
      const snapshot = await db.ref(`${DB_ROOT}/paymentOrders/${user.uid}`).get();
      const orders = snapshot.val() || {};
      const matches = Object.entries(orders).filter(([id, value]) => {
        if (!value || typeof value !== "object") return false;
        const createdAt = Number(value.createdAt) || 0;
        const status = String(value.status || "").toLowerCase();
        return (value.userUid === user.uid || value.uid === user.uid)
          && createdAt >= since - 15000
          && createdAt <= now + 15000
          && String(value.methodCode || "").toLowerCase() === methodCode
          && (!planId || String(value.planId || "").toLowerCase() === planId)
          && (!body.purpose || String(value.purpose || "pass").toLowerCase() === purpose)
          && (["initiating", "pending", ...TERMINAL].includes(status))
          && /^MSDN-[A-Za-z0-9_-]{10,180}$/.test(String(value.referenceExterne || value.id || id));
      }).sort((a, b) => (Number(b[1].createdAt) || 0) - (Number(a[1].createdAt) || 0));
      if (matches.length) {
        const [id, value] = matches[0];
        reference = String(value.referenceExterne || value.id || id);
        order = value;
      }
    }

    if (!order || !reference) {
      return json({ ok: true, found: false, message: "Aucune commande récente n’a encore été retrouvée. La connexion peut être temporairement interrompue : ne relance pas le paiement ; réessaie la recherche ou consulte Mes paiements." });
    }
    return json(safeOrderForClient(order, reference, user.uid));
  } catch (error) {
    const message = String(error?.message || "");
    console.error("payment-recover", /Firebase|configur|credential/i.test(message) ? message.slice(0, 120) : "request_failed");
    return json({ ok: false, message: "La récupération de la commande est momentanément indisponible. Ne relance pas le paiement ; réessaie dans quelques instants." }, 503);
  }
}
