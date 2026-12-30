// Tarifs publics des Pass affichés sur la page d'accueil AVANT l'inscription.
// Même prix configuré/promotion que le paiement ; le tarif public inclut la majoration de 15 % appliquée au paiement.
// Aucune donnée privée : uniquement l’identifiant, le nom et le prix final en FCFA.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";
import { effectivePrice } from "./_pricing.js";

const DB_ROOT = "msdn/v3";
const DEFAULTS = { starter: { name: "Pass Starter", amount: 2000 }, vip: { name: "Pass VIP", amount: 5000 } };
const env = (p, n) => process.env[p + n];
let memo = null, memoAt = 0;
const out = (d, cache) => new Response(JSON.stringify(d), { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache, "x-content-type-options": "nosniff" } });

export function publicPlans(configured = {}, now = Date.now()) {
  return Object.entries(DEFAULTS).map(([id, base]) => {
    const cfg = configured && typeof configured[id] === "object" && configured[id] ? configured[id] : {};
    if (cfg.active === false) return null;
    const pr = effectivePrice(cfg, now);
    const basePrice = Number(pr.price || base.amount);
    if (!Number.isSafeInteger(basePrice) || basePrice <= 0) return null;
    const price = Math.round(basePrice * 1.15);
    const normalBase = pr.promo && Number.isSafeInteger(pr.normal) && pr.normal > basePrice ? pr.normal : null;
    const normalPrice = normalBase === null ? null : Math.round(normalBase * 1.15);
    return { id, name: base.name, price, normalPrice, currency: "XOF" };
  }).filter(Boolean);
}

export default async function handler() {
  if (memo && Date.now() - memoAt < 5 * 60 * 1000) return out(memo, "public, max-age=300");
  try {
    const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), url = env("FIREBASE_", "DATABASE_URL");
    if (!raw || !url) return out({ plans: [] }, "no-store");
    const app = getApps()[0] || initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: url.trim() });
    const configured = (await getDatabase(app).ref(`${DB_ROOT}/publicConfig/passPlans`).get()).val() || {};
    memo = { plans: publicPlans(configured) };
    memoAt = Date.now();
    return out(memo, "public, max-age=300");
  } catch (e) {
    console.error("public-pass-plans", String(e?.code || e?.name || "ERROR").slice(0, 80));
    return out({ plans: [] }, "no-store");
  }
}
