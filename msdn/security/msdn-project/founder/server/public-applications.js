// Catalogue public des applications publiées. Seules les colonnes approuvées sont exposées.
// La lecture utilise Firebase Admin côté serveur afin de conserver les règles RTDB privées.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";

const DB_ROOT = "msdn/v3";
const env = (prefix, name) => process.env[prefix + name];
const json = (data, status = 200, cache = "no-store") => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": cache,
    "x-content-type-options": "nosniff"
  }
});
const memo = { at: 0, apps: null };

function adminApp() {
  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON");
  const databaseURL = env("FIREBASE_", "DATABASE_URL");
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  const existing = getApps().find(app => app.name === "msdn-public-applications");
  return existing || initializeApp({
    credential: cert(JSON.parse(raw)),
    databaseURL: databaseURL.trim()
  }, "msdn-public-applications");
}

function safeHttps(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" ? url.href.slice(0, 1200) : "";
  } catch { return ""; }
}

function publicRecord(value, key) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const name = String(value.name || value.title || "").trim().slice(0, 100);
  const status = String(value.status || "").toLowerCase();
  if (!name || value.active === false || !["published", "active"].includes(status)) return null;
  return {
    id: String(value.id || key || "").slice(0, 100),
    name,
    title: name,
    description: String(value.description || "").slice(0, 1200),
    category: String(value.category || "Application").slice(0, 80),
    platform: String(value.platform || "").slice(0, 80),
    type: String(value.type || "app").slice(0, 30),
    version: String(value.version || "").slice(0, 40),
    logo: safeHttps(value.logo) || safeHttps(value.iconUrl) || safeHttps(value.image),
    iconUrl: safeHttps(value.iconUrl),
    image: safeHttps(value.image),
    downloadUrl: safeHttps(value.downloadUrl),
    storeUrl: safeHttps(value.storeUrl),
    url: safeHttps(value.url),
    active: true,
    status
  };
}

export default async function handler(request) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ message: "Méthode non autorisée." }, 405);
  if (memo.apps && Date.now() - memo.at < 30000) return json({ apps: memo.apps }, 200, "public, max-age=30");
  try {
    const db = getDatabase(adminApp());
    let raw = null;
    for (const path of [
      `${DB_ROOT}/publicConfig/appCenter/apps`,
      `${DB_ROOT}/publicConfig/apps`,
      "publicConfig/appCenter/apps"
    ]) {
      const snap = await db.ref(path).get();
      if (snap.exists() && snap.val() && typeof snap.val() === "object") { raw = snap.val(); break; }
    }
    const entries = Array.isArray(raw) ? raw.map((item, index) => [String(index), item]) : Object.entries(raw || {});
    const apps = entries.map(([key, value]) => publicRecord(value, key)).filter(Boolean);
    memo.apps = apps;
    memo.at = Date.now();
    return json({ apps }, 200, "public, max-age=30");
  } catch (error) {
    const message = String(error?.message || "");
    const status = /Server Firebase non configuré/.test(message) ? 503 : 500;
    return json({ message: status === 503 ? "Le catalogue n’est pas configuré côté serveur." : "Catalogue temporairement indisponible." }, status);
  }
}
