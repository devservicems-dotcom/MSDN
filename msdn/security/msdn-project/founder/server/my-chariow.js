// Boutique Chariow personnelle : chaque cofondateur ou membre connecte SA clé API (chiffrée, testée auprès de Chariow).
// Le fondateur principal utilise les variables Cloudflare (CHARIOW_API_KEY) : cette route ne l'enregistre pas.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { saveSecret, readSecret, deleteSecret, canStoreSecrets } from "./_secret-store.js";
import { getDatabase } from "./_cloudflare-database.js";
import { FOUNDER_UID } from "./_team.js";
const BASE = "https://api.chariow.com/v1";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
const https = (value) => {
  try {
    const url = new URL(String(value || "").trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.href.slice(0, 500) : "";
  } catch { return ""; }
};
function storeHttps(value) {
  let raw = String(value || "").trim();
  if (!raw) return "";
  if (!/^https:\/\//i.test(raw)) raw = "https://" + raw.replace(/^\/+/, "");
  const valid = https(raw);
  if (!valid) return "";
  try { const url = new URL(valid); return (url.origin + url.pathname).replace(/\/+$/, ""); }
  catch { return ""; }
}
function norm(p, storeUrl) {
  const slug = String(p?.slug || "").slice(0, 120), id = String(p?.id || slug).slice(0, 120);
  const pr = p?.pricing || {}, cur = pr.current_price || pr.effective || pr.price || {};
  const free = p?.is_free === true || pr.type === "free";
  const rawPrice = Number(cur.value);
  const price = free ? 0 : (Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : null);
  // Ne construit pas d'URL produit à partir du slug : l'API ne garantit pas ce permalink.
  const url = https(p?.url || p?.public_url || p?.product_url || p?.checkout_url || p?.links?.public || p?.seo?.url);
  return {
    id, title: String(p?.name || "Produit").slice(0, 120), price,
    currency: String(cur.currency || "").slice(0, 6), isFree: free,
    image: https(p?.pictures?.cover) || https(p?.pictures?.thumbnail),
    url, storeUrl, published: String(p?.status || "").toLowerCase() === "published",
  };
}
async function chariowGet(path, key) {
  const r = await fetch(BASE + path, { headers: { Authorization: "Bearer " + key, Accept: "application/json" }, signal: AbortSignal.timeout(7000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Chariow HTTP " + r.status);
  return d;
}
async function listProducts(key) {
  const products = [];
  let cursor = "";
  for (let page = 0; page < 5; page++) {
    const query = new URLSearchParams({ per_page: "50" });
    if (cursor) query.set("cursor", cursor);
    const response = await chariowGet("/products?" + query.toString(), key);
    const box = response?.data;
    const items = Array.isArray(box) ? box : Array.isArray(box?.data) ? box.data : [];
    products.push(...items);
    const pagination = box?.pagination || response?.pagination || {};
    const next = String(pagination.next_cursor || "");
    if (!(pagination.has_more_pages ?? pagination.has_more) || !next || next === cursor) break;
    cursor = next;
  }
  return products;
}

export default async function handler(req) {
  if (req.method !== "GET" && req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const isOwner = user.uid === FOUNDER_UID;
    const name = `chariowUsers/${user.uid}`;
    if (req.method === "GET") {
      if (isOwner) return json({ ok: true, mode: "variables", storeReady: await canStoreSecrets() });
      const key = await readSecret(app, name);
      if (!key) return json({ ok: true, mode: "personal", stored: false, storeReady: await canStoreSecrets() });
      let storeUrl = "", products = [], error = "";
      try {
        const s = await chariowGet("/store", key);
        const raw = s?.data || s;
        storeUrl = storeHttps(raw?.url);
        const items = await listProducts(key);
        products = items.slice(0, 250).map((p) => norm(p, storeUrl)).filter((p) => p.id && p.title);
      } catch (e) { error = "Chariow ne répond pas pour le moment. Réessaie plus tard."; }
      return json({ ok: true, mode: "personal", stored: true, last4: key.slice(-4), storeUrl, products, error, storeReady: true });
    }
    const body = await req.json().catch(() => ({}));
    if (isOwner) return json({ ok: false, message: "Ta clé est gérée dans les variables Cloudflare." }, 403);
    if (body.action === "delete") { await deleteSecret(app, name); return json({ ok: true, stored: false }); }
    if (body.action !== "save") return json({ ok: false, message: "Action inconnue." }, 400);
    if (!(await canStoreSecrets())) return json({ ok: false, message: "Enregistrement désactivé : la variable SETTINGS_ENCRYPTION_KEY est absente." }, 503);
    const apiKey = String(body.apiKey || "").trim();
    if (!/^[A-Za-z0-9_.\-]{20,200}$/.test(apiKey)) return json({ ok: false, message: "Clé Chariow invalide. Copie-la depuis app.chariow.com (Paramètres → API)." }, 400);
    let test;
    try { test = await fetch(`${BASE}/store`, { headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(7000) }); }
    catch { return json({ ok: false, message: "Chariow ne répond pas pour le moment. Réessaie." }, 502); }
    if (test.status === 401 || test.status === 403) return json({ ok: false, message: "Chariow a refusé cette clé. Vérifie-la et réessaie." }, 422);
    if (!test.ok) return json({ ok: false, message: "Chariow n'a pas validé la clé (" + test.status + ")." }, 422);
    await saveSecret(app, name, apiKey);
    return json({ ok: true, stored: true, last4: apiKey.slice(-4) });
  } catch (e) {
    return json({ ok: false, message: "Boutique Chariow indisponible pour le moment." }, 500);
  }
}
