// Découverte des modèles réellement accessibles avec la clé d'un utilisateur.
import { getProvider } from "./providers";
import { readLimitedText, safeFetch, type FetchLike } from "./ssrf";

export interface NormalizedModel {
  model_id: string;
  display_name: string | null;
  capabilities: string[];
  capabilities_source: "api" | "inferred" | "unknown";
  context_length: number | null;
  max_output: number | null;
  /** USD par million de jetons, quand l'API le fournit. */
  pricing: { prompt: number; completion: number } | null;
  is_free: boolean | null;
}

export class DiscoveryError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "DiscoveryError";
    this.status = status;
  }
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const strArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export function inferCapabilities(id: string): string[] {
  const s = id.toLowerCase();
  if (/embed|bge-|e5-|rerank/.test(s)) return ["embeddings"];
  if (/whisper|transcri|speech-to-text|asr/.test(s)) return ["audio_in"];
  if (/tts|text-to-speech|orpheus|playai/.test(s)) return ["tts"];
  if (/dall-e|gpt-image|flux|stable-diffusion|sdxl|imagen|text-to-image/.test(s))
    return ["image_gen"];
  if (/veo|sora|video/.test(s)) return ["video_gen"];
  if (/guard|moderation/.test(s)) return [];
  return ["text"];
}

function listItems(payload: unknown, field: string): Json[] {
  const arr = Array.isArray(payload) ? payload : isObj(payload) ? payload[field] : null;
  if (!Array.isArray(arr))
    throw new DiscoveryError(
      502,
      "Réponse inattendue du fournisseur : liste de modèles introuvable.",
    );
  return arr.filter(isObj);
}

export function parseModels(providerId: string, payload: unknown): NormalizedModel[] {
  const out: NormalizedModel[] = [];
  if (providerId === "openrouter") {
    for (const m of listItems(payload, "data")) {
      const id = str(m["id"]);
      if (!id) continue;
      const arch = isObj(m["architecture"]) ? m["architecture"] : {};
      const inMod = strArr(arch["input_modalities"]);
      const outMod = strArr(arch["output_modalities"]);
      const params = strArr(m["supported_parameters"]);
      const pr = isObj(m["pricing"]) ? m["pricing"] : {};
      const p = num(pr["prompt"]);
      const c = num(pr["completion"]);
      const caps = new Set<string>();
      if (outMod.length === 0 || outMod.includes("text")) caps.add("text");
      if (params.includes("tools")) caps.add("tools");
      if (params.includes("reasoning")) caps.add("reasoning");
      if (inMod.includes("image")) caps.add("vision");
      if (inMod.includes("file")) caps.add("documents");
      if (inMod.includes("audio")) caps.add("audio_in");
      if (outMod.includes("image")) caps.add("image_gen");
      if (outMod.includes("audio")) caps.add("tts");
      const top = isObj(m["top_provider"]) ? m["top_provider"] : {};
      const known = p !== null && c !== null && p >= 0 && c >= 0;
      out.push({
        model_id: id,
        display_name: str(m["name"]),
        capabilities: [...caps],
        capabilities_source: "api",
        context_length: num(m["context_length"]),
        max_output: num(top["max_completion_tokens"]),
        pricing: known ? { prompt: p * 1e6, completion: c * 1e6 } : null,
        is_free: known ? p === 0 && c === 0 : null,
      });
    }
    return out;
  }
  if (providerId === "mistral") {
    for (const m of listItems(payload, "data")) {
      const id = str(m["id"]);
      if (!id) continue;
      const cap = isObj(m["capabilities"]) ? m["capabilities"] : null;
      const caps = new Set<string>();
      if (cap) {
        if (cap["completion_chat"] === true) caps.add("text");
        if (cap["function_calling"] === true) caps.add("tools");
        if (cap["vision"] === true) caps.add("vision");
        if (caps.size === 0)
          inferCapabilities(id)
            .filter((x) => x !== "text")
            .forEach((x) => caps.add(x));
      } else inferCapabilities(id).forEach((x) => caps.add(x));
      out.push({
        model_id: id,
        display_name: str(m["name"]),
        capabilities: [...caps],
        capabilities_source: cap ? "api" : "inferred",
        context_length: num(m["max_context_length"]),
        max_output: null,
        pricing: null,
        is_free: null,
      });
    }
    return out;
  }
  if (providerId === "gemini") {
    for (const m of listItems(payload, "models")) {
      const name = str(m["name"]);
      if (!name) continue;
      const methods = strArr(m["supportedGenerationMethods"]);
      const caps = new Set<string>();
      if (methods.includes("generateContent")) caps.add("text");
      if (methods.includes("embedContent") || methods.includes("embedText")) caps.add("embeddings");
      if (methods.includes("predict") || methods.includes("predictLongRunning"))
        inferCapabilities(name)
          .filter((x) => x !== "text")
          .forEach((x) => caps.add(x));
      out.push({
        model_id: name.replace(/^models\//, ""),
        display_name: str(m["displayName"]),
        capabilities: [...caps],
        capabilities_source: "api",
        context_length: num(m["inputTokenLimit"]),
        max_output: num(m["outputTokenLimit"]),
        pricing: null,
        is_free: null,
      });
    }
    return out;
  }
  if (providerId === "cloudflare") {
    for (const m of listItems(payload, "result")) {
      const name = str(m["name"]);
      if (!name) continue;
      const task = isObj(m["task"]) ? (str(m["task"]["name"]) ?? "") : "";
      const caps = new Set<string>();
      if (/text generation/i.test(task)) caps.add("text");
      if (/embedding/i.test(task)) caps.add("embeddings");
      if (/speech recognition/i.test(task)) caps.add("audio_in");
      if (/text-to-image/i.test(task)) caps.add("image_gen");
      if (/text-to-speech/i.test(task)) caps.add("tts");
      if (/image-to-text/i.test(task)) caps.add("vision");
      let ctx: number | null = null;
      const props = Array.isArray(m["properties"]) ? m["properties"].filter(isObj) : [];
      for (const pr of props) {
        if (pr["property_id"] === "context_window") ctx = num(pr["value"]);
        if (pr["property_id"] === "function_calling" && String(pr["value"]) === "true")
          caps.add("tools");
      }
      out.push({
        model_id: name,
        display_name: null,
        capabilities: [...caps],
        capabilities_source: "api",
        context_length: ctx,
        max_output: null,
        pricing: null,
        is_free: null,
      });
    }
    return out;
  }
  // Anthropic, OpenAI, Groq, NVIDIA, Hugging Face, DeepSeek, personnalisé : format { data: [{ id }] }
  for (const m of listItems(payload, "data")) {
    const id = str(m["id"]);
    if (!id) continue;
    if (m["active"] === false) continue;
    out.push({
      model_id: id,
      display_name: str(m["display_name"]) ?? str(m["name"]),
      capabilities: inferCapabilities(id),
      capabilities_source: "inferred",
      context_length: num(m["context_window"]) ?? num(m["context_length"]),
      max_output: num(m["max_completion_tokens"]),
      pricing: null,
      is_free: null,
    });
  }
  return out;
}

export interface ConnectionTarget {
  provider: string;
  baseUrl: string | null;
  extra: Record<string, unknown>;
}

export function resolveBaseUrl(t: ConnectionTarget): string {
  const def = getProvider(t.provider);
  const base = (t.baseUrl && t.baseUrl.trim()) || def?.baseUrl || "";
  if (!base) throw new DiscoveryError(400, "Adresse de l'API manquante pour cette connexion.");
  return base.replace(/\/+$/, "");
}

export function modelsRequest(
  t: ConnectionTarget,
  key: string,
): { url: string; headers: Record<string, string> } {
  const def = getProvider(t.provider);
  const base = resolveBaseUrl(t);
  if (def?.kind === "anthropic") {
    return {
      url: `${base}/models?limit=1000`,
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
    };
  }
  if (def?.kind === "gemini") {
    return { url: `${base}/models?pageSize=1000`, headers: { "x-goog-api-key": key } };
  }
  if (def?.kind === "cloudflare") {
    const acc = str(t.extra["accountId"]);
    if (!acc || !/^[a-f0-9]{32}$/i.test(acc))
      throw new DiscoveryError(400, "Identifiant de compte Cloudflare manquant ou invalide.");
    return {
      url: `${base}/accounts/${acc}/ai/models/search?per_page=1000`,
      headers: { authorization: `Bearer ${key}` },
    };
  }
  return { url: `${base}/models`, headers: key ? { authorization: `Bearer ${key}` } : {} };
}

function nextModelsPage(providerId: string, payload: unknown, currentUrl: string): string | null {
  if (!isObj(payload)) return null;
  const next = new URL(currentUrl);
  if (providerId === "gemini") {
    const token = str(payload["nextPageToken"]);
    if (!token) return null;
    next.searchParams.set("pageToken", token);
    return next.toString();
  }
  if (providerId === "anthropic") {
    if (payload["has_more"] !== true) return null;
    const lastId = str(payload["last_id"]);
    if (!lastId) return null;
    next.searchParams.set("after_id", lastId);
    return next.toString();
  }
  if (providerId === "cloudflare") {
    const info = isObj(payload["result_info"]) ? payload["result_info"] : {};
    const page = num(info["page"]);
    const totalPages = num(info["total_pages"]);
    if (page === null || totalPages === null || page >= totalPages) return null;
    next.searchParams.set("page", String(page + 1));
    return next.toString();
  }
  // Quelques API compatibles OpenAI fournissent une URL "next". On n'accepte
  // que la même origine pour ne jamais transmettre la clé à un autre hôte.
  const nextHref = str(payload["next"]) ?? str(payload["next_url"]);
  if (nextHref) {
    const resolved = new URL(nextHref, currentUrl);
    if (resolved.origin !== new URL(currentUrl).origin)
      throw new DiscoveryError(502, "Lien de pagination externe refusé.");
    return resolved.toString();
  }
  return null;
}

export async function discoverModels(
  t: ConnectionTarget,
  key: string,
  fetchImpl?: FetchLike,
): Promise<NormalizedModel[]> {
  const req = modelsRequest(t, key);
  const all: NormalizedModel[] = [];
  const seen = new Set<string>();
  let pageUrl: string | null = req.url;
  const maxPages = 50;

  for (let page = 1; page <= maxPages && pageUrl; page++) {
    const currentUrl = pageUrl;
    const res = await safeFetch(
      currentUrl,
      { headers: { accept: "application/json", ...req.headers } },
      fetchImpl ? { fetchImpl, timeoutMs: 25000 } : { timeoutMs: 25000 },
    );
    const { text } = await readLimitedText(res, 8_000_000);
    if (!res.ok) {
      const hint =
        res.status === 401 || res.status === 403
          ? "Clé refusée par le fournisseur."
          : res.status === 429
            ? "Limite de requêtes atteinte chez le fournisseur."
            : "Le fournisseur a renvoyé une erreur.";
      throw new DiscoveryError(res.status, `${hint} (HTTP ${res.status}) ${text.slice(0, 200)}`);
    }
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new DiscoveryError(502, "Réponse illisible du fournisseur (JSON attendu).");
    }
    for (const model of parseModels(t.provider, payload)) {
      if (seen.has(model.model_id)) continue;
      seen.add(model.model_id);
      all.push(model);
    }
    pageUrl = nextModelsPage(t.provider, payload, currentUrl);
    if (page === maxPages && pageUrl)
      throw new DiscoveryError(
        502,
        `Le catalogue dépasse la limite de sécurité de ${maxPages} pages ; réduisez le nombre de pages côté fournisseur ou contactez le support.`,
      );
  }
  return all;
}
