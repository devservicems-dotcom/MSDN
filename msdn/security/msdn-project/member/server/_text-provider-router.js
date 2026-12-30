// Routeur partagé pour les connexions API enregistrées dans les paramètres du Founder Center.
// Les secrets sont lus côté serveur depuis Firebase et restent chiffrés au repos.
import { getSharedAiProviderEntries } from './_ai-provider-pool.js';

const DEFAULTS = {
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', model: 'openai/gpt-oss-120b', type: 'openai' },
  gemini: { url: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash', type: 'gemini' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openrouter/auto', type: 'openai' },
  openai: { url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4.1-mini', type: 'openai' },
  anthropic: { url: 'https://api.anthropic.com/v1/messages', model: 'claude-3-5-haiku-latest', type: 'anthropic' },
  xai: { url: 'https://api.x.ai/v1/chat/completions', model: 'grok-3-mini', type: 'openai' },
  mistral: { url: 'https://api.mistral.ai/v1/chat/completions', model: 'mistral-small-latest', type: 'openai' },
  deepseek: { url: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat', type: 'openai' },
  nvidia: { url: 'https://integrate.api.nvidia.com/v1/chat/completions', model: 'meta/llama-3.3-70b-instruct', type: 'openai' },
  huggingface: { url: 'https://router.huggingface.co/v1/chat/completions', model: 'meta-llama/Llama-3.3-70B-Instruct', type: 'openai' },
  lovable: { url: 'https://ai.gateway.lovable.dev/v1/chat/completions', model: 'google/gemini-2.5-flash', type: 'openai' },
};
const RETRY_STATUSES = new Set([400, 401, 402, 403, 404, 408, 409, 425, 429, 500, 502, 503, 504]);

function envKeys(name, legacyName = '') {
  const raw = String(process.env[name] || '').trim();
  let values = [];
  if (raw.startsWith('[')) {
    try { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) values = parsed; } catch { /* texte ensuite */ }
  }
  if (!values.length && raw) values = raw.split(/[\r\n,;]+/);
  if (legacyName) values.push(String(process.env[legacyName] || ''));
  return [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))];
}

export async function getGeminiKeysFromSettings() {
  const saved = await getSharedAiProviderEntries();
  const keys = saved.filter(row => row.provider === 'gemini').map(row => ({ key: row.key, model: row.model || '' }));
  for (const key of envKeys('GEMINI_API_KEYS', 'GEMINI_API_KEY')) {
    if (!keys.some(row => row.key === key)) keys.push({ key, model: '' });
  }
  return keys;
}

function makeEntries(saved) {
  const entries = saved.map(row => ({ ...row, source: 'settings' }));
  const envProviders = [
    ['groq', 'GROQ_API_KEYS', 'GROQ_API_KEY'],
    ['gemini', 'GEMINI_API_KEYS', 'GEMINI_API_KEY'],
    ['openrouter', 'OPENROUTER_API_KEYS', 'OPENROUTER_API_KEY'],
    ['openai', 'OPENAI_API_KEYS', 'OPENAI_API_KEY'],
    ['anthropic', 'ANTHROPIC_API_KEYS', 'ANTHROPIC_API_KEY'],
    ['xai', 'XAI_API_KEYS', 'XAI_API_KEY'],
    ['mistral', 'MISTRAL_API_KEYS', 'MISTRAL_API_KEY'],
    ['deepseek', 'DEEPSEEK_API_KEYS', 'DEEPSEEK_API_KEY'],
    ['nvidia', 'NVIDIA_API_KEYS', 'NVIDIA_API_KEY'],
    ['huggingface', 'HUGGINGFACE_API_KEYS', 'HUGGINGFACE_API_KEY'],
    ['lovable', 'LOVABLE_API_KEYS', 'LOVABLE_API_KEY'],
  ];
  for (const [provider, plural, singular] of envProviders) {
    for (const key of envKeys(plural, singular)) {
      if (!entries.some(row => row.provider === provider && row.key === key)) {
        const model = String(process.env[`${provider.toUpperCase()}_MODEL`] || (provider === 'gemini' ? process.env.GEMINI_FALLBACK_MODEL || process.env.GEMINI_MODEL : '') || '').trim();
        entries.push({ id: `env-${provider}-${entries.length}`, provider, name: provider, key, model, source: 'environment' });
      }
    }
  }
  return entries.filter(row => DEFAULTS[row.provider] && typeof row.key === 'string' && row.key.length >= 8);
}

function geminiParts(contents) {
  return (Array.isArray(contents) ? contents : []).map(item => ({
    role: item?.role === 'model' || item?.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(item?.parts?.map?.(part => part?.text || '').join('\n') ?? item?.content ?? item?.text ?? '') }],
  })).filter(item => item.parts[0].text.trim());
}

async function requestOptions(signal, timeout = 55000) {
  return signal ? { signal } : { signal: AbortSignal.timeout(timeout) };
}

async function callOne(entry, { messages, contents, systemInstruction, temperature, maxOutputTokens, signal }) {
  const provider = entry.provider;
  const spec = DEFAULTS[provider];
  const model = String(entry.model || spec.model).trim();
  const limit = Math.max(64, Math.min(8192, Number(maxOutputTokens) || 1200));
  const opts = await requestOptions(signal);

  if (spec.type === 'gemini') {
    const requestContents = geminiParts(contents);
    if (!requestContents.length || requestContents[requestContents.length - 1].role !== 'user') {
      return { ok: false, status: 400, error: 'Contenu Gemini invalide.' };
    }
    const body = { contents: requestContents, generationConfig: { temperature, maxOutputTokens: limit } };
    const system = String(systemInstruction || '').trim();
    if (system) body.systemInstruction = { parts: [{ text: system.slice(0, 30000) }] };
    const response = await fetch(`${spec.url}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': entry.key }, body: JSON.stringify(body), ...opts,
    });
    const data = await response.json().catch(() => ({}));
    const text = (data?.candidates?.[0]?.content?.parts || []).map(part => typeof part?.text === 'string' ? part.text : '').filter(Boolean).join('\n').trim();
    return { ok: response.ok && Boolean(text), status: response.status, text, error: String(data?.error?.message || data?.promptFeedback?.blockReason || '').slice(0, 220), provider, model };
  }

  if (spec.type === 'anthropic') {
    const system = [String(systemInstruction || ''), ...messages.filter(item => item.role === 'system').map(item => String(item.content || ''))].filter(Boolean).join('\n\n').slice(0, 30000);
    const anthropicMessages = messages.filter(item => item.role !== 'system').map(item => ({ role: item.role === 'assistant' ? 'assistant' : 'user', content: String(item.content || '').slice(0, 12000) }));
    const response = await fetch(spec.url, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': entry.key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: limit, temperature, ...(system ? { system } : {}), messages: anthropicMessages }), ...opts,
    });
    const data = await response.json().catch(() => ({}));
    const text = (Array.isArray(data?.content) ? data.content : []).filter(item => item?.type === 'text').map(item => String(item.text || '')).join('\n').trim();
    return { ok: response.ok && Boolean(text), status: response.status, text, error: String(data?.error?.message || '').slice(0, 220), provider, model };
  }

  const headers = { 'content-type': 'application/json', authorization: `Bearer ${entry.key}` };
  if (provider === 'openrouter') headers['HTTP-Referer'] = 'https://msdigitalnetwork.site';
  const response = await fetch(spec.url, {
    method: 'POST', headers,
    body: JSON.stringify({ model, messages, temperature, max_tokens: limit, ...(provider === 'groq' && /^openai\/gpt-oss/i.test(model) ? { reasoning_effort: 'low' } : {}) }),
    ...opts,
  });
  const data = await response.json().catch(() => ({}));
  const raw = data?.choices?.[0]?.message?.content;
  const text = typeof raw === 'string' ? raw.trim() : Array.isArray(raw) ? raw.map(part => typeof part?.text === 'string' ? part.text : '').join('\n').trim() : '';
  return { ok: response.ok && Boolean(text), status: response.status, text, error: String(data?.error?.message || '').slice(0, 220), provider, model };
}

/** Parcourt les connexions dans l'ordre défini dans Paramètres : clé 1, clé 2, puis fournisseur suivant. */
export async function generateTextWithProviderPool({
  messages = [], contents = [], systemInstruction = '', temperature = 0.4, maxOutputTokens = 1200, signal, extraGeminiKey = '', fallbackGeminiModel = '',
} = {}) {
  const saved = await getSharedAiProviderEntries();
  const entries = makeEntries(saved);
  if (extraGeminiKey && !entries.some(row => row.provider === 'gemini' && row.key === extraGeminiKey)) entries.push({ id: 'call-extra-gemini', provider: 'gemini', name: 'Gemini (clé de requête)', key: extraGeminiKey, model: fallbackGeminiModel || '', source: 'request' });
  if (!entries.length) return { ok: false, status: 503, text: '', error: 'Aucun fournisseur IA n’est connecté dans Paramètres.' };
  let last = { ok: false, status: 503, text: '', error: 'Tous les fournisseurs IA sont indisponibles.' };
  for (const entry of entries) {
    try {
      const result = await callOne(entry, { messages, contents, systemInstruction, temperature, maxOutputTokens, signal });
      if (result.ok) return result;
      last = result;
      if (!RETRY_STATUSES.has(result.status)) break;
    } catch (error) {
      last = { ok: false, status: 502, text: '', error: String(error?.message || 'Connexion au fournisseur impossible').slice(0, 220), provider: entry.provider, model: entry.model || DEFAULTS[entry.provider].model };
    }
  }
  return last;
}

export function hasServerProviderConfiguration() {
  return Boolean(String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim()) && String(process.env.SETTINGS_ENCRYPTION_KEY || process.env.SECRETS_ENCRYPTION_KEY || '').trim().length >= 32;
}
