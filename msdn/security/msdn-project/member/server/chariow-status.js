// Vérification serveur des achats Chariow après le retour du client.
// Un paramètre de retour URL ne suffit jamais : seule la Sales API Chariow confirme l'achat.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";
import { chariowKey, readSecret } from "./_secret-store.js";
import { hitRateLimit } from "./_ratelimit.js";

const ROOT = "msdn/v3";
const BASE = "https://api.chariow.com/v1";
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const env = (p, n) => process.env[p + n];
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), databaseURL = env("FIREBASE_", "DATABASE_URL");
  if (!raw || !databaseURL) throw new Error("Configuration Firebase serveur manquante.");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
async function privacyKey(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value || "unknown")));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function saleTime(sale) {
  const raw = sale?.created_at || sale?.awaiting_payment_at || sale?.completed_at || "";
  const value = Date.parse(raw);
  return Number.isFinite(value) ? value : 0;
}
function saleMatches(sale, order, reference) {
  if (!sale || typeof sale !== "object") return false;
  const productId = String(sale?.product?.id || "");
  const email = String(sale?.customer?.email || sale?.buyer?.email || "").trim().toLowerCase();
  const metadata = sale?.custom_metadata && typeof sale.custom_metadata === "object" ? sale.custom_metadata : {};
  const explicitRef = String(metadata.msdn_order_ref || metadata.order_ref || "");
  if (explicitRef) return explicitRef === reference && productId === String(order.productId) && email === String(order.email).toLowerCase();
  return productId === String(order.productId) && email === String(order.email).toLowerCase() && saleTime(sale) >= Number(order.createdAt || 0) - 120000;
}
async function apiJson(url, key) {
  const response = await fetch(url, { method: "GET", headers: { Authorization: `Bearer ${key}`, Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}
function salesApiMessage(status) {
  if (status === 401) return "La clé API Chariow du vendeur est invalide ou expirée. Le vendeur doit la reconnecter ; ne repaie pas.";
  if (status === 403) return "La clé API Chariow du vendeur doit inclure le droit sales.read. Active la lecture des ventes dans Chariow puis vérifie à nouveau sans repayer.";
  return "La vérification des ventes Chariow est momentanément indisponible. Ta référence est conservée ; ne repaie pas.";
}
export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const reference = String(body?.reference || "").trim();
    if (!/^MSDN-CHW-[0-9]{10,16}-[A-F0-9]{32}$/.test(reference)) return json({ message: "Référence Chariow invalide." }, 400);
    const app = adminApp(), db = getDatabase(app);
    const ip = String(req.headers.get("cf-connecting-ip") || "unknown").slice(0, 80);
    const rate = await hitRateLimit(db, "chariowGuestStatus", await privacyKey(ip), { limit: 180, windowMs: 60 * 60 * 1000 });
    if (!rate.allowed) return json({ ok: true, reference, provider: "chariow", status: "pending", message: "Trop de vérifications rapprochées. Réessaie dans une minute sans repayer." }, 429);
    const orderRef = db.ref(`${ROOT}/chariowGuestOrders/${reference}`);
    const order = (await orderRef.get()).val();
    if (!order || order.reference !== reference) return json({ message: "Commande Chariow introuvable." }, 404);
    if (order.status === "paid") return json({ ok: true, reference, provider: "chariow", status: "paid", message: "Achat déjà confirmé par Chariow. Consulte l'e-mail de confirmation ou ta bibliothèque Chariow pour accéder au contenu." });
    if (order.status === "expired" && order.providerTerminal === true) return json({ ok: false, reference, provider: "chariow", status: "expired", message: order.providerMessage || "Paiement Chariow expiré après 30 minutes sans confirmation. Tu peux créer une nouvelle commande." });
    if (Date.now() - Number(order.createdAt || 0) > 14 * 24 * 60 * 60 * 1000) return json({ ok: true, reference, provider: "chariow", status: "pending", manualReviewRequired: true, message: "Cette demande date de plus de 14 jours. Vérifie l'achat dans ton compte Chariow ou contacte le vendeur avec cette référence." });

    const catalog = (await db.ref(`${ROOT}/publicEbooks/${String(order.catalogId || "")}`).get()).val();
    if (!catalog || catalog.sellerUid !== order.sellerUid || String(catalog.apiId) !== String(order.productId)) return json({ ok: true, reference, provider: "chariow", status: "pending", manualReviewRequired: true, message: "La fiche Chariow n'est plus synchronisée. Le vendeur doit vérifier cette commande dans sa boutique Chariow." });
    const personalKey = await readSecret(app, `chariowUsers/${order.sellerUid}`);
    const key = personalKey || (order.sellerUid === "8hq8VLvE3VXVPNANM6kyuWmw4k43" ? await chariowKey(app) : "");
    if (!key) return json({ ok: true, reference, provider: "chariow", status: "pending", manualReviewRequired: true, message: "La clé API du vendeur est indisponible. Aucun achat n'est déclaré confirmé ; contacte le vendeur sans repayer." });

    const from = new Date(Math.max(0, Number(order.createdAt || Date.now()) - 24 * 60 * 60 * 1000)).toISOString().slice(0, 10);
    const to = new Date().toISOString().slice(0, 10);
    let cursor = "", match = null, pages = 0, detailedSale = null;
    const knownSaleId = String(order.chariowSaleId || "");
    if (/^[A-Za-z0-9_-]{4,120}$/.test(knownSaleId)) {
      const direct = await apiJson(`${BASE}/sales/${encodeURIComponent(knownSaleId)}`, key);
      if (direct.response.ok) {
        const candidate = direct.data?.data && typeof direct.data.data === "object" ? direct.data.data : direct.data;
        if (saleMatches(candidate, order, reference)) { match = candidate; detailedSale = candidate; }
      } else if (direct.response.status === 401 || direct.response.status === 403) {
        return json({ ok: true, reference, provider: "chariow", status: "pending", manualReviewRequired: true, code: `CHARIOW_SALES_HTTP_${direct.response.status}`, message: salesApiMessage(direct.response.status) });
      }
    }
    if (!match) {
      do {
        const query = new URLSearchParams({ from, to, per_page: "100" });
        if (cursor) query.set("cursor", cursor);
        const listed = await apiJson(`${BASE}/sales?${query}`, key);
        if (!listed.response.ok) return json({ ok: true, reference, provider: "chariow", status: "pending", manualReviewRequired: true, code: `CHARIOW_SALES_HTTP_${listed.response.status}`, message: salesApiMessage(listed.response.status) });
        const rows = Array.isArray(listed.data?.data) ? listed.data.data : Array.isArray(listed.data?.data?.data) ? listed.data.data.data : [];
        match = rows.find(sale => saleMatches(sale, order, reference)) || null;
        cursor = String(listed.data?.pagination?.next_cursor || "");
        pages++;
      } while (!match && cursor && pages < 4);
    }

    if (!match) {
      await orderRef.update({ lastCheckedAt: Date.now(), updatedAt: Date.now() });
      return json({ ok: true, reference, provider: "chariow", status: "pending", message: "Chariow n'a pas encore enregistré une vente confirmée correspondant à cet achat. Si tu as terminé le paiement, attends quelques instants puis vérifie à nouveau. Ne repaie pas." });
    }

    const saleId = String(match.id || "");
    if (!/^[A-Za-z0-9_-]{4,120}$/.test(saleId)) return json({ ok: true, reference, provider: "chariow", status: "pending", manualReviewRequired: true, message: "Une vente potentielle existe, mais Chariow n'a pas fourni une référence de vente vérifiable. Contacte le vendeur sans repayer." });
    let sale = detailedSale;
    if (!sale) {
      const detail = await apiJson(`${BASE}/sales/${encodeURIComponent(saleId)}`, key);
      if (!detail.response.ok) return json({ ok: true, reference, provider: "chariow", status: "pending", manualReviewRequired: detail.response.status === 401 || detail.response.status === 403, code: `CHARIOW_SALES_HTTP_${detail.response.status}`, message: salesApiMessage(detail.response.status) });
      sale = detail.data?.data && typeof detail.data.data === "object" ? detail.data.data : detail.data;
    }
    const saleStatus = String(sale?.status || "").toLowerCase();
    const paymentStatus = String(sale?.payment?.status || "").toLowerCase();
    const confirmed = ["completed", "settled"].includes(saleStatus) && paymentStatus === "success" && saleMatches(sale, order, reference);
    if (!confirmed) {
      await orderRef.update({ lastCheckedAt: Date.now(), chariowSaleId: saleId, chariowSaleStatus: saleStatus, chariowPaymentStatus: paymentStatus, updatedAt: Date.now() });
      return json({ ok: true, reference, provider: "chariow", status: "pending", message: "La vente Chariow n'est pas encore confirmée comme payée. Le statut reste en attente ; ne repaie pas." });
    }
    const now = Date.now();
    const lock = await orderRef.transaction(current => {
      if (!current) return;
      if (current.status === "paid") return current;
      return { ...current, status: "paid", chariowSaleId: saleId, chariowSaleStatus: saleStatus, chariowPaymentStatus: paymentStatus, confirmedAt: now, updatedAt: now, verifiedBy: "Chariow Sales API" };
    });
    if (!lock.snapshot.exists() || lock.snapshot.val()?.status !== "paid") return json({ ok: true, reference, provider: "chariow", status: "pending", message: "Chariow a confirmé une vente, mais l'enregistrement MSDN est encore en cours. Vérifie à nouveau sans repayer." });
    return json({ ok: true, reference, provider: "chariow", status: "paid", saleId, message: "Paiement confirmé par la Sales API Chariow. Chariow gère directement la livraison : consulte l'e-mail utilisé lors de l'achat ou ta bibliothèque Chariow." });
  } catch (error) {
    console.error("chariow-status", String(error?.message || error).slice(0, 180));
    return json({ ok: false, message: "Vérification Chariow indisponible pour le moment. Ta référence est conservée ; ne repaie pas." }, 503);
  }
}
