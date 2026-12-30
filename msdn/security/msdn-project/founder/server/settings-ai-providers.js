// Pool central des fournisseurs IA. Les clés sont chiffrées dans Firebase et ne sont jamais renvoyées au navigateur.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { saveSecret, readSecret, canStoreSecrets } from "./_secret-store.js";
import { FOUNDER_UID } from "./_team.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const PROVIDERS = {
  groq: { label: "Groq", test: "https://api.groq.com/openai/v1/models", auth: "bearer", model: "openai/gpt-oss-120b" },
  gemini: { label: "Google Gemini", test: "https://generativelanguage.googleapis.com/v1beta/models", auth: "google", model: "gemini-2.5-flash" },
  openrouter: { label: "OpenRouter", test: "https://openrouter.ai/api/v1/models", auth: "bearer", model: "openrouter/auto" },
  openai: { label: "OpenAI", test: "https://api.openai.com/v1/models", auth: "bearer", model: "gpt-4.1-mini" },
  anthropic: { label: "Anthropic", test: "https://api.anthropic.com/v1/models?limit=1", auth: "anthropic", model: "claude-3-5-haiku-latest" },
  xai: { label: "xAI / Grok", test: "https://api.x.ai/v1/models", auth: "bearer", model: "grok-3-mini" },
  mistral: { label: "Mistral AI", test: "https://api.mistral.ai/v1/models", auth: "bearer", model: "mistral-small-latest" },
  deepseek: { label: "DeepSeek", test: "https://api.deepseek.com/models", auth: "bearer", model: "deepseek-chat" },
  nvidia: { label: "NVIDIA NIM", test: "https://integrate.api.nvidia.com/v1/models", auth: "bearer", model: "meta/llama-3.3-70b-instruct" },
  huggingface: { label: "Hugging Face", test: "https://huggingface.co/api/whoami-v2", auth: "bearer", model: "meta-llama/Llama-3.3-70B-Instruct" },
  lovable: { label: "Lovable AI Gateway", test: "https://ai.gateway.lovable.dev/v1/models", auth: "bearer", model: "google/gemini-2.5-flash" },
};
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Firebase serveur non configuré.");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
function normalizePool(value) {
  let parsed = value;
  try { if (typeof value === "string") parsed = JSON.parse(value); } catch { parsed = null; }
  const rows = Array.isArray(parsed?.entries) ? parsed.entries : [];
  return rows.filter(x => x && typeof x === "object" && Object.hasOwn(PROVIDERS, x.provider) && typeof x.key === "string" && x.key.length >= 4)
    .slice(0, 50).map((x, i) => ({
      id: String(x.id || `legacy-${i}`), provider: x.provider, name: String(x.name || PROVIDERS[x.provider].label).slice(0, 80),
      key: x.key, model: String(x.model || "").slice(0, 120), enabled: x.enabled !== false,
      createdAt: Number(x.createdAt) || 0,
    }));
}
async function storedPool(app) {
  const raw = await readSecret(app, "ai-provider-pool");
  return normalizePool(raw || "");
}
function publicRows(rows) {
  return rows.map((row, index) => ({ id: row.id, provider: row.provider, providerLabel: PROVIDERS[row.provider]?.label || row.provider, name: row.name, last4: row.key.slice(-4), enabled: row.enabled !== false, model: row.model || PROVIDERS[row.provider]?.model || "", position: index + 1, createdAt: row.createdAt || 0 }));
}
async function testKey(provider, key) {
  const spec = PROVIDERS[provider];
  if (!spec) return { ok: false, status: 400, message: "Fournisseur non pris en charge." };
  const headers = { accept: "application/json" };
  if (spec.auth === "google") headers["x-goog-api-key"] = key;
  else if (spec.auth === "anthropic") { headers["x-api-key"] = key; headers["anthropic-version"] = "2023-06-01"; }
  else headers.authorization = `Bearer ${key}`;
  try {
    const response = await fetch(spec.test, { method: "GET", headers, redirect: "manual", signal: AbortSignal.timeout(8000) });
    if (response.ok) return { ok: true, status: response.status, message: "Clé acceptée par le fournisseur." };
    if (response.status === 429) return { ok: true, status: 429, message: "Clé reconnue, mais quota actuellement limité. Elle sera conservée comme clé de secours." };
    const body = await response.text().catch(() => "");
    if ([401, 403].includes(response.status)) return { ok: false, status: response.status, message: "Le fournisseur refuse cette clé. Vérifie-la avant de l'enregistrer." };
    if ([404, 405].includes(response.status)) return { ok: true, status: response.status, message: "Le point de contrôle n'est pas disponible pour ce compte ; clé conservée, un test réel sera effectué à la première utilisation." };
    return { ok: false, status: response.status, message: `Le test du fournisseur a échoué (HTTP ${response.status}).` };
  } catch {
    return { ok: false, status: 502, message: "Le fournisseur ne répond pas au test. Réessaie avec une connexion Internet stable." };
  }
}
export default async function handler(req) {
  if (!['GET', 'POST'].includes(req.method)) return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const auth = req.headers.get("authorization") || "";
    const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Connexion requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.uid !== FOUNDER_UID) return json({ ok: false, message: "Gestion réservée au fondateur principal." }, 403);
    const db = getDatabase(app);
    if (req.method === 'GET') {
      const rows = await storedPool(app);
      return json({ ok: true, storeReady: await canStoreSecrets(), providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, label: p.label, defaultModel: p.model })), entries: publicRows(rows) });
    }
    if (!(await canStoreSecrets())) return json({ ok: false, message: "Ajoute SETTINGS_ENCRYPTION_KEY ou SECRETS_ENCRYPTION_KEY (32 caractères minimum) dans Cloudflare pour activer l'enregistrement chiffré." }, 503);
    const body = await req.json().catch(() => ({}));
    const rows = await storedPool(app);
    if (body.action === 'add') {
      const provider = String(body.provider || '').trim().toLowerCase();
      const name = String(body.name || '').trim().slice(0, 80);
      const key = String(body.apiKey || '').trim();
      const model = String(body.model || '').trim().slice(0, 120);
      if (!Object.hasOwn(PROVIDERS, provider)) return json({ ok: false, message: "Choisis un fournisseur de la liste." }, 400);
      if (name.length < 2) return json({ ok: false, message: "Donne un nom à cette connexion." }, 400);
      if (key.length < 8 || key.length > 4000 || /\s/.test(key)) return json({ ok: false, message: "Clé API invalide : vérifie les espaces et la longueur." }, 400);
      if (rows.length >= 50) return json({ ok: false, message: "Maximum 50 connexions API. Supprime une ancienne clé avant d'en ajouter une." }, 400);
      if (rows.some(x => x.provider === provider && x.key === key)) return json({ ok: false, message: "Cette clé est déjà enregistrée pour ce fournisseur." }, 409);
      const check = await testKey(provider, key);
      if (!check.ok) return json({ ok: false, message: check.message, status: check.status }, 422);
      rows.push({ id: crypto.randomUUID(), provider, name, key, model: model || PROVIDERS[provider].model, enabled: true, createdAt: Date.now() });
      await saveSecret(app, "ai-provider-pool", JSON.stringify({ version: 1, entries: rows }));
      await db.ref("msdn/v3/adminAudit").push({ type: "settings_ai_provider_added", by: user.uid, provider, at: Date.now() });
      return json({ ok: true, message: check.message, entries: publicRows(rows) });
    }
    if (body.action === 'remove') {
      const index = rows.findIndex(x => x.id === String(body.id || ''));
      if (index < 0) return json({ ok: false, message: "Connexion introuvable." }, 404);
      const [removed] = rows.splice(index, 1);
      await saveSecret(app, "ai-provider-pool", JSON.stringify({ version: 1, entries: rows }));
      await db.ref("msdn/v3/adminAudit").push({ type: "settings_ai_provider_removed", by: user.uid, provider: removed.provider, at: Date.now() });
      return json({ ok: true, entries: publicRows(rows) });
    }
    if (body.action === 'toggle') {
      const item = rows.find(x => x.id === String(body.id || ''));
      if (!item) return json({ ok: false, message: "Connexion introuvable." }, 404);
      item.enabled = body.enabled === true;
      await saveSecret(app, "ai-provider-pool", JSON.stringify({ version: 1, entries: rows }));
      return json({ ok: true, entries: publicRows(rows) });
    }
    if (body.action === 'move') {
      const index = rows.findIndex(x => x.id === String(body.id || ''));
      const next = Number(body.to);
      if (index < 0 || !Number.isInteger(next) || next < 0 || next >= rows.length) return json({ ok: false, message: "Position invalide." }, 400);
      const [item] = rows.splice(index, 1); rows.splice(next, 0, item);
      await saveSecret(app, "ai-provider-pool", JSON.stringify({ version: 1, entries: rows }));
      return json({ ok: true, entries: publicRows(rows) });
    }
    if (body.action === 'test') {
      const item = rows.find(x => x.id === String(body.id || ''));
      if (!item) return json({ ok: false, message: "Connexion introuvable." }, 404);
      const check = await testKey(item.provider, item.key);
      return json({ ok: check.ok, message: check.message, status: check.status });
    }
    return json({ ok: false, message: "Action inconnue." }, 400);
  } catch (error) {
    console.error("settings-ai-providers", String(error?.message || error).slice(0, 180));
    return json({ ok: false, message: "Paramètres IA indisponibles. Vérifie la base Firebase et le chiffrement des clés." }, 503);
  }
}
