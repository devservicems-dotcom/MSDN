// Lit le pool central chiffré défini dans Founder Center. La clé de chiffrement et
// le compte de service restent exclusivement dans les secrets du Worker.
import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getDatabase } from './_cloudflare-database.js';
import { readSecret } from './_secret-store.js';

let cachedEntries = null;
let cachedUntil = 0;
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '');
  const databaseURL = String(process.env.FIREBASE_DATABASE_URL || '').trim();
  if (!raw || !databaseURL) throw new Error('Firebase service account unavailable');
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
export async function getSharedAiProviderEntries({ force = false } = {}) {
  if (!force && cachedEntries && cachedUntil > Date.now()) return cachedEntries.map(x => ({ ...x }));
  try {
    const raw = await readSecret(adminApp(), 'ai-provider-pool');
    let parsed = null;
    try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
    const allowed = new Set(['groq','gemini','openrouter','openai','anthropic','xai','mistral','deepseek','nvidia','huggingface','lovable']);
    const rows = Array.isArray(parsed?.entries) ? parsed.entries : [];
    cachedEntries = rows.filter(x => x && allowed.has(String(x.provider || '')) && x.enabled !== false && typeof x.key === 'string' && x.key.length >= 8)
      .slice(0, 50).map((x, index) => ({ id: String(x.id || `pool-${index}`), provider: String(x.provider), name: String(x.name || x.provider), key: String(x.key), model: String(x.model || '') }));
    cachedUntil = Date.now() + 12_000;
    return cachedEntries.map(x => ({ ...x }));
  } catch {
    // Les clés historiques en variables Cloudflare restent disponibles en secours.
    cachedEntries = [];
    cachedUntil = Date.now() + 5_000;
    return [];
  }
}
