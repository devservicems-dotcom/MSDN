// Catalogue public de la page d'accueil : seuls les projets « published » sont exposés (aucune donnée privée).
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";
const env = (p, n) => process.env[p + n];
let memo = null, memoAt = 0;
const out = (d, cache) => new Response(JSON.stringify(d), { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache } });
export default async function handler() {
  if (memo && Date.now() - memoAt < 60000) return out(memo, "public, max-age=60");
  const empty = { projects: [] };
  try {
    const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), url = env("FIREBASE_", "DATABASE_URL");
    if (!raw || !url) return out(empty, "no-store");
    const app = getApps()[0] || initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: url.trim() });
    const snap = await getDatabase(app).ref("msdn/v3/publicConfig/projects").limitToLast(100).get();
    const rows = [];
    snap.forEach(child => {
      const v = child.val() || {};
      if (v.status !== "published") return;
      const link = typeof v.url === "string" && /^https:\/\//i.test(v.url) ? v.url.slice(0, 500) : "";
      rows.push({ id: String(child.key).slice(0, 80), title: String(v.title || "").slice(0, 120), description: String(v.description || "").slice(0, 600), url: link, createdAt: Number(v.createdAt) || 0 });
    });
    rows.sort((a, b) => b.createdAt - a.createdAt);
    memo = { projects: rows.slice(0, 24).map(({ createdAt, ...p }) => p) };
    memoAt = Date.now();
    return out(memo, "public, max-age=60");
  } catch (e) {
    console.error("public-projects", String(e?.code || e?.name || "ERROR").slice(0, 80));
    return out(empty, "no-store");
  }
}
