// Paramètres : comptes Cloudinary supplémentaires (fondateur principal). Chaque compte est testé auprès de Cloudinary avant enregistrement.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { saveSecret, readSecret, canStoreSecrets } from "./_secret-store.js";
import { cloudAccounts, maskAccount } from "./_cloud-accounts.js";
import { FOUNDER_UID } from "./_team.js";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
async function storedList(app) {
  try { const raw = await readSecret(app, "cloudinary"); const l = raw ? JSON.parse(raw) : []; return Array.isArray(l) ? l : []; }
  catch { return []; }
}
export default async function handler(req) {
  if (req.method !== "GET" && req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.uid !== FOUNDER_UID) return json({ ok: false, code: "FORBIDDEN", message: "Action réservée au fondateur principal." }, 403);
    const db = getDatabase(app);
    if (req.method === "GET") {
      const accounts = (await cloudAccounts(app)).map(maskAccount);
      return json({ ok: true, storeReady: await canStoreSecrets(), accounts });
    }
    const body = await req.json().catch(() => ({}));
    if (body.action === "remove") {
      const idx = Number(body.index);
      const list = await storedList(app);
      if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) return json({ ok: false, message: "Compte introuvable dans les paramètres." }, 404);
      list.splice(idx, 1);
      await saveSecret(app, "cloudinary", JSON.stringify(list));
      await db.ref("msdn/v3/adminAudit").push({ type: "settings_cloudinary_removed", by: user.uid, at: Date.now() });
      return json({ ok: true });
    }
    if (body.action !== "add") return json({ ok: false, message: "Action inconnue." }, 400);
    if (!(await canStoreSecrets())) return json({ ok: false, message: "Enregistrement désactivé : ajoute SETTINGS_ENCRYPTION_KEY (32 caractères minimum) dans Cloudflare." }, 503);
    const cloudName = String(body.cloudName || "").trim().toLowerCase();
    const apiKey = String(body.apiKey || "").trim();
    const apiSecret = String(body.apiSecret || "").trim();
    if (!/^[a-z0-9_-]{3,40}$/.test(cloudName)) return json({ ok: false, message: "Nom du cloud invalide (lettres, chiffres, tirets)." }, 400);
    if (!/^\d{6,20}$/.test(apiKey)) return json({ ok: false, message: "API Key invalide : c'est le nombre affiché dans Cloudinary, pas le secret." }, 400);
    if (apiSecret.length < 10) return json({ ok: false, message: "API Secret invalide." }, 400);
    let test;
    try { test = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/usage`, { headers: { Authorization: "Basic " + btoa(apiKey + ":" + apiSecret) }, signal: AbortSignal.timeout(7000) }); }
    catch { return json({ ok: false, message: "Cloudinary ne répond pas pour le moment. Réessaie." }, 502); }
    if (test.status === 401 || test.status === 403) return json({ ok: false, message: "Cloudinary a refusé ces identifiants. Vérifie le nom du cloud, l'API Key et l'API Secret." }, 422);
    if (!test.ok) return json({ ok: false, message: "Cloudinary n'a pas validé ce compte (" + test.status + ")." }, 422);
    const list = await storedList(app);
    if (list.some((a) => a.cloudName === cloudName && a.apiKey === apiKey)) return json({ ok: false, message: "Ce compte est déjà enregistré." }, 409);
    list.push({ cloudName, apiKey, apiSecret });
    await saveSecret(app, "cloudinary", JSON.stringify(list));
    await db.ref("msdn/v3/adminAudit").push({ type: "settings_cloudinary_added", by: user.uid, at: Date.now() });
    return json({ ok: true, accounts: (await cloudAccounts(app)).map(maskAccount) });
  } catch (e) {
    return json({ ok: false, message: "Paramètre indisponible pour le moment." }, 500);
  }
}
