import { generateTextWithProviderPool, getGeminiKeysFromSettings, hasServerProviderConfiguration } from '../../member/server/_text-provider-router.js';

// Clés Gemini historiques conservées pour compatibilité avec les déploiements existants.
export function getGeminiApiKeys() {
  const raw = String(process.env.GEMINI_API_KEYS || '').trim();
  let configured = [];
  if (raw.startsWith('[')) {
    try { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) configured = parsed; } catch { /* format texte */ }
  }
  if (!configured.length && raw) configured = raw.split(/[\r\n,;]+/);
  configured.push(String(process.env.GEMINI_API_KEY || ''));
  return [...new Set(configured.map(value => String(value || '').trim()).filter(Boolean))];
}

// Inclut les connexions Gemini ajoutées dans Paramètres, puis les anciennes variables en secours.
export async function getGeminiApiKeysAsync() {
  const rows = await getGeminiKeysFromSettings();
  return [...new Set(rows.map(row => row.key).filter(Boolean))];
}

export function normalizeGeminiContents(messages = []) {
  const out = [];
  for (const item of messages) {
    const role = item?.role === 'assistant' || item?.role === 'model' ? 'model' : 'user';
    const value = String(item?.content ?? item?.text ?? '').trim();
    if (!value) continue;
    const previous = out[out.length - 1];
    if (previous && previous.role === role) previous.parts.push({ text: value });
    else out.push({ role, parts: [{ text: value }] });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

// Route toutes les connexions configurées dans Paramètres dans leur ordre de priorité.
// Une limite sur une clé passe à la clé suivante, puis au fournisseur suivant.
export async function generateGeminiText({
  apiKey, model = 'gemini-2.5-flash', systemInstruction = '', contents = [],
  temperature = 0.4, maxOutputTokens = 1200, signal
} = {}) {
  const normalized = normalizeGeminiContents(contents);
  if (!normalized.length || normalized[normalized.length - 1].role !== 'user') {
    return { ok: false, status: 400, text: '', error: 'Contenu IA invalide.' };
  }
  const messages = [];
  if (String(systemInstruction || '').trim()) messages.push({ role: 'system', content: String(systemInstruction).slice(0, 30000) });
  for (const item of contents) {
    const role = item?.role === 'assistant' || item?.role === 'model' ? 'assistant' : 'user';
    const content = String(item?.content ?? item?.text ?? item?.parts?.map?.(part => part?.text || '').join('\n') ?? '').trim();
    if (content) messages.push({ role, content: content.slice(0, 12000) });
  }
  const result = await generateTextWithProviderPool({
    messages, contents: normalized, systemInstruction, temperature, maxOutputTokens, signal,
    extraGeminiKey: String(apiKey || '').trim(), fallbackGeminiModel: model,
  });
  // Un modèle demandé par un ancien appel ne remplace pas le modèle défini dans les Paramètres.
  return result;
}

// Appel Gemini Interactions (image, vidéo, audio) : seules les connexions Gemini sont compatibles.
export async function fetchGeminiInteractions(payload, { timeout = 65000 } = {}) {
  const keys = await getGeminiApiKeysAsync();
  if (!keys.length) return new Response(JSON.stringify({ error: { message: 'Aucune connexion Gemini configurée dans Paramètres.' } }), { status: 503, headers: { 'content-type': 'application/json' } });
  let last;
  for (const key of keys) {
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(timeout),
      });
      if (response.ok || ![400, 401, 402, 403, 408, 409, 425, 429, 500, 502, 503, 504].includes(response.status)) return response;
      last = response;
    } catch (error) {
      last = new Response(JSON.stringify({ error: { message: String(error?.message || 'Connexion Gemini impossible') } }), { status: 502, headers: { 'content-type': 'application/json' } });
    }
  }
  return last || new Response(JSON.stringify({ error: { message: 'Aucune connexion Gemini disponible.' } }), { status: 503, headers: { 'content-type': 'application/json' } });
}

// Vrai si au moins une variable historique ou le coffre chiffré central est disponible.
export function hasAnyTextProvider(extraKey = '') {
  return Boolean(String(extraKey || '').trim())
    || getGeminiApiKeys().length > 0
    || Boolean(String(process.env.GROQ_API_KEY || '').trim())
    || Boolean(String(process.env.XAI_API_KEY || '').trim())
    || hasServerProviderConfiguration();
}

// Compatibilité avec les anciens appels du Founder Center.
export async function generateGrowthText(options = {}) {
  return generateGeminiText({ ...options, apiKey: String(process.env.GEMINI_API_KEY || '') });
}
