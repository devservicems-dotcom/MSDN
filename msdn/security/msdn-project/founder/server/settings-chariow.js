// Paramètres : clé API Chariow (fondateur principal uniquement). La clé est testée auprès de Chariow avant enregistrement.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { FOUNDER_UID } from "./_team.js";
import { saveSecret, deleteSecret, secretStatus, canStoreSecrets } from "./_secret-store.js";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
export default async function handler(req) {
  if (req.method !== "GET" && req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const founderUid = FOUNDER_UID;
    if (!founderUid || user.uid !== founderUid) return json({ ok: false, code: "FORBIDDEN", message: "Action réservée au fondateur principal." }, 403);
    const db = getDatabase(app);
    const storeReady = await canStoreSecrets();
    if (req.method === "GET") {
      const st = await secretStatus(app, "chariow");
      const fromEnv = !!(process.env.CHARIOW_API_KEY || "").trim();
      return json({ ok: true, storeReady, stored: st.stored, last4: st.last4 || "", source: st.stored ? "paramètres" : fromEnv ? "variable Cloudflare" : "aucune" });
    }
    const body = await req.json().catch(() => ({}));
    if (body.action === "delete") {
      await deleteSecret(app, "chariow");
      await db.ref("msdn/v3/adminAudit").push({ type: "settings_chariow_removed", by: user.uid, at: Date.now() });
      return json({ ok: true, stored: false });
    }
    if (body.action !== "save") return json({ ok: false, message: "Action inconnue." }, 400);
    if (!storeReady) return json({ ok: false, message: "Enregistrement désactivé : ajoute la variable SETTINGS_ENCRYPTION_KEY (32 caractères minimum) dans Cloudflare." }, 503);
    const apiKey = String(body.apiKey || "").trim();
    if (!/^[A-Za-z0-9_.\-]{20,200}$/.test(apiKey)) return json({ ok: false, message: "Clé Chariow invalide. Copie-la depuis app.chariow.com (Paramètres → API)." }, 400);
    // Test réel auprès de Chariow avant d'enregistrer.
    let test;
    try { test = await fetch("https://api.chariow.com/v1/store", { headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(7000) }); }
    catch { return json({ ok: false, message: "Chariow ne répond pas pour le moment. Réessaie." }, 502); }
    if (test.status === 401 || test.status === 403) return json({ ok: false, message: "Chariow a refusé cette clé. Vérifie-la et réessaie." }, 422);
    if (!test.ok) return json({ ok: false, message: "Chariow n'a pas validé la clé (" + test.status + ")." }, 422);
    await saveSecret(app, "chariow", apiKey);
    await db.ref("msdn/v3/adminAudit").push({ type: "settings_chariow_saved", by: user.uid, at: Date.now() });
    return json({ ok: true, stored: true, last4: apiKey.slice(-4) });
  } catch (e) {
    return json({ ok: false, message: "Paramètre indisponible pour le moment." }, 500);
  }
}
