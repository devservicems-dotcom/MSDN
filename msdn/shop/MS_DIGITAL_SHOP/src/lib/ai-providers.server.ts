// Couche IA centrale de MS Digital Shop : un seul point d'appel, plusieurs fournisseurs.
// Ordre par défaut : Groq, puis Gemini, puis Cloudflare Workers AI. Seuls les fournisseurs
// dont les clés sont réellement présentes côté serveur sont essayés. Aucune clé ne quitte le serveur.
// Le basculement ne concerne que l'IA : il n'est jamais appliqué aux paiements.
import { z } from "zod";

import { ShopError, firebaseAdmin, firebaseAdminConfigured } from "./firebase-admin.server";

export interface AiMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

type LegacyAiProviderName = "groq" | "gemini" | "cloudflare";
export type AiProviderName = LegacyAiProviderName | "openrouter" | "openai" | "anthropic" | "xai" | "mistral" | "deepseek" | "nvidia" | "huggingface" | "lovable";

interface AiRequest {
  messages: Array<AiMessage>;
  maxTokens: number;
  json: boolean;
}

// A provider that cannot answer: `retryNext` tells whether another provider may be tried.
class ProviderFailure extends Error {
  constructor(
    readonly status: number,
    readonly retryNext: boolean,
  ) {
    super(`AI provider failure (${status})`);
  }
}

const TIMEOUT_MS = 25_000;
const ALL: Array<LegacyAiProviderName> = ["groq", "gemini", "cloudflare"];

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

function geminiKeys(): Array<string> {
  return [
    ...new Set(
      `${env("GEMINI_API_KEYS")}\n${env("GEMINI_API_KEY")}`
        .split(/[\n,]/u)
        .map((k) => k.trim())
        .filter((k) => k !== ""),
    ),
  ];
}

function providerReady(name: LegacyAiProviderName): boolean {
  if (name === "groq") {
    return env("GROQ_API_KEY") !== "";
  }
  if (name === "gemini") {
    return geminiKeys().length > 0;
  }
  return env("CLOUDFLARE_ACCOUNT_ID") !== "" && env("CLOUDFLARE_AI_API_TOKEN") !== "";
}

// Order set by AI_PROVIDER_ORDER (e.g. "gemini,groq,cloudflare"); unknown names are ignored.
export function providerOrder(): Array<LegacyAiProviderName> {
  const wanted = env("AI_PROVIDER_ORDER")
    .toLowerCase()
    .split(",")
    .map((x) => x.trim())
    .filter((x): x is LegacyAiProviderName => ALL.some((name) => name === x));
  return [...new Set([...wanted, ...ALL])];
}

export function configuredProviders(): Array<LegacyAiProviderName> {
  return providerOrder().filter((name) => providerReady(name));
}

export function aiConfigured(): boolean {
  // Le coffre central est géré dans Paramètres du Founder Center ; les clés ne nécessitent
  // donc plus de variables individuelles par fournisseur dans le Worker Shop.
  return configuredProviders().length > 0 || (firebaseAdminConfigured() && (process.env["SETTINGS_ENCRYPTION_KEY"] || process.env["SECRETS_ENCRYPTION_KEY"] || "").trim().length >= 32);
}

interface SharedAiProviderEntry { id: string; provider: string; name: string; key: string; model: string; }
let sharedPoolCache: Array<SharedAiProviderEntry> | null = null;
let sharedPoolCacheUntil = 0;

async function sharedAiProviderEntries(force = false): Promise<Array<SharedAiProviderEntry>> {
  if (!force && sharedPoolCache && sharedPoolCacheUntil > Date.now()) return sharedPoolCache.map((item) => ({ ...item }));
  try {
    const db = await firebaseAdmin();
    const record = await db.read("msdn/v3/secrets/ai-provider-pool", z.object({ iv: z.string(), data: z.string() }).passthrough());
    const master = (process.env["SETTINGS_ENCRYPTION_KEY"] || process.env["SECRETS_ENCRYPTION_KEY"] || "").trim();
    if (!record || master.length < 32) throw new Error("Coffre IA non configuré.");
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(master));
    const key = await crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["decrypt"]);
    const decode = (value: string) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(record.iv) }, key, decode(record.data));
    const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as { entries?: Array<Record<string, unknown>> };
    const allowed = new Set(["groq", "gemini", "openrouter", "openai", "anthropic", "xai", "mistral", "deepseek", "nvidia", "huggingface", "lovable"]);
    sharedPoolCache = (Array.isArray(parsed.entries) ? parsed.entries : [])
      .filter((item) => item && allowed.has(String(item.provider ?? "")) && item.enabled !== false && typeof item.key === "string" && item.key.length >= 8)
      .slice(0, 50)
      .map((item, index) => ({ id: String(item.id ?? `shared-${index}`), provider: String(item.provider), name: String(item.name ?? item.provider), key: String(item.key), model: String(item.model ?? "") }));
    sharedPoolCacheUntil = Date.now() + 12_000;
    return sharedPoolCache.map((item) => ({ ...item }));
  } catch {
    sharedPoolCache = [];
    sharedPoolCacheUntil = Date.now() + 5_000;
    return [];
  }
}

const SHARED_PROVIDER_SPECS: Record<string, { url: string; model: string; type: "openai" | "gemini" | "anthropic" }> = {
  groq: { url: "https://api.groq.com/openai/v1/chat/completions", model: "openai/gpt-oss-120b", type: "openai" },
  gemini: { url: "https://generativelanguage.googleapis.com", model: "gemini-2.5-flash", type: "gemini" },
  openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", model: "openrouter/auto", type: "openai" },
  openai: { url: "https://api.openai.com/v1/chat/completions", model: "gpt-4.1-mini", type: "openai" },
  anthropic: { url: "https://api.anthropic.com/v1/messages", model: "claude-3-5-haiku-latest", type: "anthropic" },
  xai: { url: "https://api.x.ai/v1/chat/completions", model: "grok-3-mini", type: "openai" },
  mistral: { url: "https://api.mistral.ai/v1/chat/completions", model: "mistral-small-latest", type: "openai" },
  deepseek: { url: "https://api.deepseek.com/chat/completions", model: "deepseek-chat", type: "openai" },
  nvidia: { url: "https://integrate.api.nvidia.com/v1/chat/completions", model: "meta/llama-3.3-70b-instruct", type: "openai" },
  huggingface: { url: "https://router.huggingface.co/v1/chat/completions", model: "meta-llama/Llama-3.3-70B-Instruct", type: "openai" },
  lovable: { url: "https://ai.gateway.lovable.dev/v1/chat/completions", model: "google/gemini-2.5-flash", type: "openai" },
};

async function callSharedProvider(entry: SharedAiProviderEntry, request: AiRequest): Promise<string> {
  const spec = SHARED_PROVIDER_SPECS[entry.provider];
  if (!spec) throw new ProviderFailure(400, false);
  const model = entry.model || spec.model;
  if (spec.type === "gemini") {
    const system = request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
    const contents = request.messages.filter((message) => message.role !== "system").map((message) => ({ role: message.role === "assistant" ? "model" : "user", parts: [{ text: message.content }] }));
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.replace(/^models\//u, ""))}:generateContent`, {
      method: "POST", redirect: "manual", headers: { "Content-Type": "application/json", "x-goog-api-key": entry.key },
      body: JSON.stringify({ ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}), contents, generationConfig: { temperature: 0.5, maxOutputTokens: request.maxTokens + 600, ...(request.json ? { responseMimeType: "application/json" } : {}) } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw failureFor(response.status);
    const parsed = geminiReply.safeParse(await response.json());
    return parsed.success ? (parsed.data.candidates[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("").trim() : "";
  }
  if (spec.type === "anthropic") {
    const system = request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
    const messages = request.messages.filter((message) => message.role !== "system").map((message) => ({ role: message.role === "assistant" ? "assistant" : "user", content: message.content }));
    const response = await fetch(spec.url, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/json", "x-api-key": entry.key, "anthropic-version": "2023-06-01" }, body: JSON.stringify({ model, max_tokens: request.maxTokens + 600, temperature: 0.5, ...(system ? { system } : {}), messages }), signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw failureFor(response.status);
    const body = await response.json() as { content?: Array<{ type?: string; text?: string }> };
    return (body.content ?? []).filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n").trim();
  }
  const response = await fetch(spec.url, {
    method: "POST", redirect: "manual", headers: { "Content-Type": "application/json", Authorization: `Bearer ${entry.key}`, ...(entry.provider === "openrouter" ? { "HTTP-Referer": "https://msdigitalnetwork.site" } : {}) },
    body: JSON.stringify({ model, messages: request.messages, temperature: 0.5, max_tokens: request.maxTokens + 600, ...(request.json ? { response_format: { type: "json_object" } } : {}) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw failureFor(response.status);
  const parsed = openAiReply.safeParse(await response.json());
  return parsed.success ? (parsed.data.choices[0]?.message.content ?? "").trim() : "";
}

function failureFor(status: number): ProviderFailure {
  // Quota, overload, auth and server errors: another provider may answer. A 400 is our request.
  return new ProviderFailure(status, status !== 400 && status !== 422);
}

const openAiReply = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
});

async function callGroq(request: AiRequest): Promise<string> {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("GROQ_API_KEY")}` },
    body: JSON.stringify({
      model: env("GROQ_MODEL") === "" ? "openai/gpt-oss-120b" : env("GROQ_MODEL"),
      messages: request.messages,
      temperature: 0.5,
      // Le raisonnement du modèle compte dans la limite : on le garde court et on laisse de la marge.
      reasoning_effort: "low",
      max_completion_tokens: request.maxTokens + 600,
      response_format: { type: request.json ? "json_object" : "text" },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw failureFor(response.status);
  }
  const parsed = openAiReply.safeParse(await response.json());
  return parsed.success ? (parsed.data.choices[0]?.message.content ?? "").trim() : "";
}

const geminiReply = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({ parts: z.array(z.object({ text: z.string().optional() })).optional() })
          .optional(),
      }),
    )
    .min(1),
});

async function callGemini(request: AiRequest): Promise<string> {
  const model = ((env("GEMINI_FALLBACK_MODEL") || env("GEMINI_MODEL") || "gemini-2.5-flash")).replace(
    /^models\//u,
    "",
  );
  const system = request.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const contents = request.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
  let last = new ProviderFailure(503, true);
  // One attempt per key, at most three keys: a quota reached on one Google project moves to the next.
  for (const key of geminiKeys().slice(0, 3)) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        redirect: "manual",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          ...(system === "" ? {} : { systemInstruction: { parts: [{ text: system }] } }),
          contents,
          generationConfig: {
            temperature: 0.5,
            maxOutputTokens: request.maxTokens + 600,
            ...(request.json ? { responseMimeType: "application/json" } : {}),
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    if (response.ok) {
      const parsed = geminiReply.safeParse(await response.json());
      return parsed.success
        ? (parsed.data.candidates[0]?.content?.parts ?? [])
            .map((part) => part.text ?? "")
            .join("")
            .trim()
        : "";
    }
    last = failureFor(response.status);
    if (!last.retryNext) {
      break;
    }
  }
  throw last;
}

/** True when a photo can be read without the Lovable AI Gateway (Google key present). */
export function photoFallbackReady(): boolean {
  return geminiKeys().length > 0 || (firebaseAdminConfigured() && (process.env["SETTINGS_ENCRYPTION_KEY"] || process.env["SECRETS_ENCRYPTION_KEY"] || "").trim().length >= 32);
}

/** Keeps 2 to 4 plain search words from a model answer. */
export function cleanPhotoWords(raw: string): string {
  return raw
    .replace(/[^\p{L}\p{N} -]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 80);
}

// Photo search without the gateway: the same question asked to Gemini, which reads images.
// One attempt per key (three at most), like the text calls.
export async function geminiPhotoKeywords(imageDataUrl: string): Promise<string> {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/u.exec(imageDataUrl);
  if (match === null) {
    throw new ShopError("Cette photo n’a pas pu être lue. Essayez-en une autre.");
  }
  const shared = await sharedAiProviderEntries();
  const sharedGemini = shared.filter((entry) => entry.provider === "gemini").map((entry) => ({ key: entry.key, model: entry.model }));
  for (const key of geminiKeys()) if (!sharedGemini.some((entry) => entry.key === key)) sharedGemini.push({ key, model: "" });
  const keys = sharedGemini.slice(0, 50);
  let last = new ProviderFailure(503, true);
  for (const connection of keys) {
    const key = connection.key;
    const model = (connection.model || env("GEMINI_FALLBACK_MODEL") || env("GEMINI_MODEL") || "gemini-2.5-flash").replace(/^models\//u, "");
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          redirect: "manual",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            systemInstruction: {
              parts: [
                {
                  text: "Tu aides à chercher un produit dans une boutique en ligne africaine. Regarde la photo et réponds uniquement par 2 à 4 mots simples en français, séparés par des espaces, qui nomment l'objet principal (type d'objet, matière ou couleur). Aucune phrase, aucune ponctuation.",
                },
              ],
            },
            contents: [
              {
                role: "user",
                parts: [
                  { text: "Quel produit est sur cette photo ?" },
                  { inline_data: { mime_type: match[1], data: match[2] } },
                ],
              },
            ],
            generationConfig: { temperature: 0.2, maxOutputTokens: 700 },
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
    } catch {
      last = new ProviderFailure(502, true);
      continue;
    }
    if (response.ok) {
      const parsed = geminiReply.safeParse(await response.json());
      return parsed.success
        ? cleanPhotoWords(
            (parsed.data.candidates[0]?.content?.parts ?? []).map((part) => part.text ?? "").join(""),
          )
        : "";
    }
    last = failureFor(response.status);
    if (!last.retryNext) {
      break;
    }
  }
  throw last;
}

const cloudflareReply = z.object({
  result: z.object({ response: z.string().nullable().optional() }).optional(),
});

async function callCloudflare(request: AiRequest): Promise<string> {
  const model =
    env("CLOUDFLARE_AI_MODEL") === ""
      ? "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
      : env("CLOUDFLARE_AI_MODEL");
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env("CLOUDFLARE_ACCOUNT_ID"))}/ai/run/${model}`,
    {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env("CLOUDFLARE_AI_API_TOKEN")}`,
      },
      body: JSON.stringify({
        messages: request.json
          ? [
              ...request.messages,
              { role: "system", content: "Réponds uniquement avec un objet JSON valide." },
            ]
          : request.messages,
        max_tokens: request.maxTokens,
        temperature: 0.5,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  if (!response.ok) {
    throw failureFor(response.status);
  }
  const parsed = cloudflareReply.safeParse(await response.json());
  return parsed.success ? (parsed.data.result?.response ?? "").trim() : "";
}

const CALLS: Record<LegacyAiProviderName, (request: AiRequest) => Promise<string>> = {
  groq: callGroq,
  gemini: callGemini,
  cloudflare: callCloudflare,
};

export interface AiCompletion {
  text: string;
  provider: AiProviderName;
}

// One attempt per configured provider, in order. No retry loop: costs and quotas stay bounded.
export async function completeWithFallback(
  messages: Array<AiMessage>,
  maxTokens: number,
  json = false,
  call: (name: LegacyAiProviderName, request: AiRequest) => Promise<string> = (name, request) => CALLS[name](request),
): Promise<AiCompletion> {
  const request = { messages, maxTokens, json };
  const shared = await sharedAiProviderEntries();
  const providers = configuredProviders();
  if (shared.length === 0 && providers.length === 0) {
    throw new ShopError("Aucune clé API n’est connectée : ajoute tes connexions dans les Paramètres du Founder Center.", 503);
  }
  let rateLimited = false;
  for (const entry of shared) {
    try {
      const text = await callSharedProvider(entry, request);
      if (text !== "") return { text, provider: entry.provider as AiProviderName };
    } catch (error) {
      if (error instanceof ProviderFailure) {
        rateLimited ||= error.status === 429;
        if (!error.retryNext) break;
      }
      // Une clé en quota, refusée ou une panne réseau passe à la connexion suivante.
    }
  }
  for (const provider of providers) {
    try {
      const text = await call(provider, request);
      if (text !== "") return { text, provider };
    } catch (error) {
      if (error instanceof ProviderFailure) {
        rateLimited ||= error.status === 429;
        if (!error.retryNext) break;
      }
    }
  }
  if (rateLimited) throw new ShopError("Toutes les connexions IA disponibles ont atteint leur limite. Réessaie plus tard ou ajoute une autre clé dans Paramètres.", 429);
  throw new ShopError("L’assistant IA est indisponible pour le moment. Vérifie les connexions dans Paramètres.", 502);
}
