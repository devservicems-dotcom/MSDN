// Couche IA serveur : fournisseur principal configurable, avec bascule automatique vers
// un autre fournisseur en cas de quota, d'indisponibilité ou de clé refusée.
// Les clés restent exclusivement côté serveur : LOVABLE_API_KEY, GROQ_API_KEY, GEMINI_API_KEY(S).
import { AppError, getSharedAiProviderEntries, type SharedAiProviderEntry } from "./fire.server";
import { DEFAULT_GROQ_MODEL, DEFAULT_LOVABLE_MODEL } from "./types";
import { recordUsage } from "./usage.server";

const LOVABLE_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const TIMEOUT_MS = 55_000;
type Provider = "lovable" | "groq" | "gemini" | "none";

function value(name: string): string {
  return (process.env[name] ?? "").trim();
}

function geminiKeys(): Array<string> {
  const raw = value("GEMINI_API_KEYS");
  let configured: unknown[] = [];
  let parsedAsJson = false;
  if (raw.startsWith("[")) {
    try { const parsed: unknown = JSON.parse(raw); if (Array.isArray(parsed)) { configured = parsed; parsedAsJson = true; } } catch { /* format texte */ }
  }
  if (!parsedAsJson && raw) configured = raw.split(/[\r\n,;]+/);
  configured.push(value("GEMINI_API_KEY"));
  return [...new Set(configured.filter((key): key is string => typeof key === "string").map((key) => key.trim()).filter(Boolean))];
}

function hasProvider(provider: Provider): boolean {
  if (provider === "lovable") return value("LOVABLE_API_KEY") !== "";
  if (provider === "groq") return value("GROQ_API_KEY") !== "";
  if (provider === "gemini") return geminiKeys().length > 0;
  return false;
}

export function aiProvider(): Provider {
  const requested = value("AI_PROVIDER").toLowerCase();
  if (["groq", "lovable", "gemini"].includes(requested)) {
    const provider = requested as Exclude<Provider, "none">;
    if (hasProvider(provider)) return provider;
    // Une clé manquante ne doit pas rendre toute l'application inutilisable si un secours existe.
  }
  // Conserve le comportement antérieur : Lovable est prioritaire lorsqu'il est configuré.
  if (hasProvider("lovable")) return "lovable";
  if (hasProvider("groq")) return "groq";
  if (hasProvider("gemini")) return "gemini";
  return "none";
}

function providerModel(provider: Provider): string {
  if (provider === "lovable") return value("LOVABLE_MODEL") || DEFAULT_LOVABLE_MODEL;
  if (provider === "groq") return value("GROQ_MODEL") || DEFAULT_GROQ_MODEL;
  if (provider === "gemini") return value("GEMINI_FALLBACK_MODEL") || "gemini-2.5-flash";
  return "";
}

export function aiModel(): string {
  return providerModel(aiProvider());
}

export function aiModelLabel(): string {
  const provider = aiProvider();
  if (provider === "none") return "";
  const primary = `${provider} · ${providerModel(provider)}`;
  if (provider !== "gemini" && hasProvider("gemini")) return `${primary} (secours : Gemini · ${providerModel("gemini")})`;
  return primary;
}

function providerOrder(): Array<Exclude<Provider, "none">> {
  const preferred = aiProvider();
  if (preferred === "none") return [];
  const candidates: Array<Exclude<Provider, "none">> = [preferred];
  // Quand Groq est le moteur choisi, Gemini 2.5 Flash est le premier secours demandé.
  const fallback = preferred === "groq"
    ? ["gemini", "lovable"] as const
    : preferred === "lovable"
      ? ["groq", "gemini"] as const
      : ["groq", "lovable"] as const;
  for (const provider of fallback) {
    if (hasProvider(provider) && !candidates.includes(provider)) candidates.push(provider);
  }
  return candidates;
}

export const BRAND_SYSTEM = `Tu es l'IA de MSDN AI GROWTH, la plateforme privée de MS DIGITAL NETWORK (Niger, Afrique francophone).
Tu écris en français clair et professionnel, sauf si une autre langue est demandée.
Tu produis des contenus pour Telegram : paragraphes courts, titres lisibles, 1 à 3 émojis ou repères visuels de type sticker, pertinents et espacés. Écris en texte brut : aucun astérisque, aucune décoration Markdown inutile, pas de tableaux, pas de HTML.
Règles absolues : n'invente jamais de chiffres, de résultats, de témoignages ni d'informations absentes des documents fournis. Ne promets jamais de gains garantis. Pas de spam, pas de messages privés non sollicités.`;

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface GroqMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: Array<ToolCall>;
  tool_call_id?: string;
}

export interface GroqTool {
  type: "function";
  function: { name: string; description: string; parameters: object };
}

export interface GroqReply {
  content: string;
  toolCalls: Array<ToolCall>;
  finishReason: string;
}

const REASONING_HEADROOM = 1200;
const MIN_OUTPUT = 1000;
const CHARS_PER_TOKEN = 3;

function failure(status: number, body: string, provider: Provider, providerLabel?: string): AppError {
  let message = body;
  try {
    message = (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? body;
  } catch {
    // réponse non JSON
  }
  console.error(`${provider} [${status}]: ${message.slice(0, 400)}`);
  if (status === 401 || status === 403) {
    const label = providerLabel || (provider === "lovable" ? "Lovable AI Gateway" : provider === "gemini" ? "Gemini" : "Groq");
    return new AppError(
      `${label} refuse cette connexion (HTTP ${status}) : vérifie la clé API, les autorisations du projet et l’accès au modèle.`,
      503,
      "AI_NOT_CONFIGURED",
    );
  }
  if (status === 402)
    return new AppError("Le crédit du fournisseur IA est épuisé.", 402, "AI_CREDITS");
  if (status === 404 || /model.*(not found|does not exist|decommissioned|unavailable)/i.test(message)) {
    return new AppError(`Le modèle demandé n’est pas disponible via ${providerLabel || provider}.`, 502, "AI_MODEL");
  }
  if (status === 429)
    return new AppError(`${provider} a atteint sa limite temporaire. Bascule vers le fournisseur de secours.`, 429, "AI_RATE_LIMIT");
  if (status === 413)
    return new AppError("La demande IA est trop volumineuse. Réduis les documents joints et réessaie.", 413, "AI_TOO_LARGE");
  if (/tool_use_failed|failed_generation/i.test(body))
    return new AppError("L’IA a mal formulé une action. Réessaie.", 502, "AI_TOOL_FORMAT");
  return new AppError("Le fournisseur IA n’a pas pu répondre.", 502, "AI_ERROR");
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface GroqRequest {
  messages: Array<GroqMessage>;
  maxTokens: number;
  tools?: Array<GroqTool>;
  json?: boolean;
  shrink?: (excessTokens: number) => Array<GroqMessage> | null;
}

function isTransient(error: unknown): boolean {
  return error instanceof AppError && ["AI_RATE_LIMIT", "AI_CREDITS", "AI_NOT_CONFIGURED", "AI_MODEL", "AI_ERROR", "AI_EMPTY", "AI_BAD_JSON"].includes(error.code);
}

async function recordTokens(inputTokens: number, outputTokens: number): Promise<void> {
  try {
    await recordUsage({ inputTokens: inputTokens || 0, outputTokens: outputTokens || 0 });
  } catch (error) {
    // Une panne de comptabilisation ne doit pas annuler une réponse IA déjà obtenue.
    console.warn("MSDN Growth: enregistrement des jetons indisponible", error);
  }
}

async function openAiCompatibleChat(provider: "lovable" | "groq", request: GroqRequest): Promise<GroqReply> {
  const key = value(provider === "lovable" ? "LOVABLE_API_KEY" : "GROQ_API_KEY");
  const url = provider === "lovable" ? LOVABLE_URL : GROQ_URL;
  const model = providerModel(provider);
  let messages = request.messages;
  let maxOutput = request.maxTokens + REASONING_HEADROOM;
  let json = request.json === true;
  let lastError: AppError | null = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const payload: Record<string, unknown> = { model, messages, max_tokens: maxOutput, temperature: 0.6 };
    if (provider === "groq" && /^openai\/gpt-oss/i.test(model)) payload["reasoning_effort"] = "low";
    if (request.tools && request.tools.length > 0) {
      payload["tools"] = request.tools;
      payload["tool_choice"] = "auto";
    }
    if (json && !request.tools) payload["response_format"] = { type: "json_object" };

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch (error) {
      throw new AppError(`${provider} est inaccessible : ${String(error instanceof Error ? error.message : error).slice(0, 160)}`, 502, "AI_ERROR");
    }

    if (response.ok) {
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string | null; tool_calls?: Array<ToolCall> }; finish_reason?: string }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      await recordTokens(data.usage?.prompt_tokens ?? 0, data.usage?.completion_tokens ?? 0);
      const choice = data.choices?.[0];
      return { content: (choice?.message?.content ?? "").trim(), toolCalls: choice?.message?.tool_calls ?? [], finishReason: choice?.finish_reason ?? "" };
    }

    const body = await response.text().catch(() => "");
    lastError = failure(response.status, body, provider);
    if (response.status === 400 && json && /json_validate_failed|response_format/i.test(body)) {
      json = false;
      continue;
    }
    if (response.status === 429 && /Requested \d+/.test(body) && /Limit \d+/.test(body)) {
      const limit = Number(/Limit (\d+)/.exec(body)?.[1] ?? 0);
      const requested = Number(/Requested (\d+)/.exec(body)?.[1] ?? 0);
      if (limit > 0 && requested > limit) {
        const room = limit - (requested - maxOutput) - 100;
        if (room >= MIN_OUTPUT) { maxOutput = room; continue; }
        const shorter = request.shrink?.(requested - limit + MIN_OUTPUT + 200);
        if (shorter) { messages = shorter; maxOutput = Math.min(maxOutput, Math.max(MIN_OUTPUT, request.maxTokens)); continue; }
      }
    }
    // Un quota 429, crédit 402 ou panne ne doit pas bloquer le fournisseur suivant.
    if (response.status === 429 || response.status === 402 || response.status === 401 || response.status === 403 || response.status >= 500) break;
    break;
  }
  throw lastError ?? new AppError("L’IA n’a pas pu répondre.", 502, "AI_ERROR");
}

function geminiSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return { type: "STRING" };
  const source = schema as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const key of ["description", "format", "nullable", "enum", "required"]) {
    if (source[key] !== undefined) result[key] = source[key];
  }
  if (typeof source.type === "string") result.type = source.type.toUpperCase();
  if (source.properties && typeof source.properties === "object" && !Array.isArray(source.properties)) {
    result.properties = Object.fromEntries(Object.entries(source.properties as Record<string, unknown>).map(([key, value]) => [key, geminiSchema(value)]));
  }
  if (source.items) result.items = geminiSchema(source.items);
  return result;
}

function toGeminiContents(messages: Array<GroqMessage>): { systemInstruction?: { parts: Array<{ text: string }> }; contents: Array<Record<string, unknown>> } {
  const systems = messages.filter((message) => message.role === "system").map((message) => String(message.content ?? "").trim()).filter(Boolean);
  const toolNames = new Map<string, string>();
  for (const message of messages) {
    if (message.role === "assistant") for (const call of message.tool_calls ?? []) toolNames.set(call.id, call.function.name);
  }
  const contents: Array<Record<string, unknown>> = [];
  for (const message of messages) {
    if (message.role === "system") continue;
    if (message.role === "tool") {
      const name = toolNames.get(String(message.tool_call_id ?? ""));
      if (!name) continue;
      contents.push({ role: "user", parts: [{ functionResponse: { name, response: { result: String(message.content ?? "") } } }] });
      continue;
    }
    const parts: Array<Record<string, unknown>> = [];
    if (String(message.content ?? "").trim()) parts.push({ text: String(message.content).slice(0, 30000) });
    if (message.role === "assistant") {
      for (const call of message.tool_calls ?? []) {
        let args: unknown = {};
        try { args = JSON.parse(call.function.arguments || "{}"); } catch { args = {}; }
        parts.push({ functionCall: { name: call.function.name, args } });
      }
    }
    if (parts.length) contents.push({ role: message.role === "assistant" ? "model" : "user", parts });
  }
  const filtered = contents.filter((item, index) => {
    if (index === 0) return item.role === "user";
    return true;
  });
  return {
    ...(systems.length ? { systemInstruction: { parts: [{ text: systems.join("\n\n").slice(0, 30000) }] } } : {}),
    contents: filtered,
  };
}

async function geminiChat(request: GroqRequest): Promise<GroqReply> {
  const keys = geminiKeys();
  if (!keys.length) throw new AppError("Gemini n’est pas configuré : ajoute GEMINI_API_KEY ou GEMINI_API_KEYS.", 503, "AI_NOT_CONFIGURED");
  const model = providerModel("gemini");
  if (!/^[A-Za-z0-9._-]{3,100}$/u.test(model)) throw new AppError("GEMINI_FALLBACK_MODEL est invalide.", 500, "AI_MODEL");
  const converted = toGeminiContents(request.messages);
  if (!converted.contents.length) throw new AppError("La demande Gemini est vide.", 400, "AI_EMPTY");
  const tools = request.tools?.length ? [{ functionDeclarations: request.tools.map((tool) => ({
    name: tool.function.name,
    description: tool.function.description,
    parameters: geminiSchema(tool.function.parameters),
  })) }] : undefined;
  let lastError: AppError | null = null;
  for (const key of keys) {
    let response: Response;
    try {
      const payload: Record<string, unknown> = {
        ...converted,
        generationConfig: {
          temperature: 0.6,
          maxOutputTokens: Math.max(64, Math.min(8192, request.maxTokens + REASONING_HEADROOM)),
          ...(request.json && !tools ? { responseMimeType: "application/json" } : {}),
        },
        ...(tools ? { tools, toolConfig: { functionCallingConfig: { mode: "AUTO" } } } : {}),
      };
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(payload),
      });
    } catch (error) {
      lastError = new AppError(`Gemini est inaccessible : ${String(error instanceof Error ? error.message : error).slice(0, 160)}`, 502, "AI_ERROR");
      continue;
    }
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      lastError = failure(response.status, body, "gemini");
      if ([401, 403, 408, 429, 500, 502, 503, 504].includes(response.status)) continue;
      break;
    }
    const data = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; functionCall?: { name?: string; args?: unknown } }> }; finishReason?: string }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      promptFeedback?: { blockReason?: string };
    };
    await recordTokens(data.usageMetadata?.promptTokenCount ?? 0, data.usageMetadata?.candidatesTokenCount ?? 0);
    const candidate = data.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const content = parts.map((part) => typeof part.text === "string" ? part.text : "").filter(Boolean).join("\n").trim();
    const toolCalls = parts.filter((part) => part.functionCall?.name).map((part, index) => ({
      id: `gemini_tool_${index + 1}`,
      type: "function" as const,
      function: { name: String(part.functionCall?.name), arguments: JSON.stringify(part.functionCall?.args ?? {}) },
    }));
    if (content || toolCalls.length) return { content, toolCalls, finishReason: String(candidate?.finishReason ?? "") };
    throw new AppError(`Gemini n’a produit aucun contenu${data.promptFeedback?.blockReason ? ` (${data.promptFeedback.blockReason})` : ""}.`, 502, "AI_EMPTY");
  }
  throw lastError ?? new AppError("Toutes les clés Gemini sont temporairement indisponibles.", 503, "AI_NOT_CONFIGURED");
}

const SHARED_PROVIDER_SPECS: Record<string, { url: string; model: string; kind: "openai" | "gemini" | "anthropic" }> = {
  groq: { url: GROQ_URL, model: "openai/gpt-oss-120b", kind: "openai" },
  gemini: { url: "https://generativelanguage.googleapis.com", model: "gemini-2.5-flash", kind: "gemini" },
  openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", model: "openrouter/auto", kind: "openai" },
  openai: { url: "https://api.openai.com/v1/chat/completions", model: "gpt-4.1-mini", kind: "openai" },
  anthropic: { url: "https://api.anthropic.com/v1/messages", model: "claude-3-5-haiku-latest", kind: "anthropic" },
  xai: { url: "https://api.x.ai/v1/chat/completions", model: "grok-3-mini", kind: "openai" },
  mistral: { url: "https://api.mistral.ai/v1/chat/completions", model: "mistral-small-latest", kind: "openai" },
  deepseek: { url: "https://api.deepseek.com/chat/completions", model: "deepseek-chat", kind: "openai" },
  nvidia: { url: "https://integrate.api.nvidia.com/v1/chat/completions", model: "meta/llama-3.3-70b-instruct", kind: "openai" },
  huggingface: { url: "https://router.huggingface.co/v1/chat/completions", model: "meta-llama/Llama-3.3-70B-Instruct", kind: "openai" },
  lovable: { url: LOVABLE_URL, model: DEFAULT_LOVABLE_MODEL, kind: "openai" },
};

async function chatWithSharedEntry(entry: SharedAiProviderEntry, request: GroqRequest): Promise<GroqReply> {
  const spec = SHARED_PROVIDER_SPECS[entry.provider];
  if (!spec) throw new AppError("Fournisseur non pris en charge dans le routeur partagé.", 400, "AI_PROVIDER");
  const model = entry.model || spec.model;
  const maxOutput = Math.max(64, Math.min(8192, request.maxTokens + REASONING_HEADROOM));
  const timeout = { signal: AbortSignal.timeout(TIMEOUT_MS) };

  if (spec.kind === "gemini") {
    const converted = toGeminiContents(request.messages);
    if (!converted.contents.length) throw new AppError("La demande Gemini est vide.", 400, "AI_EMPTY");
    const tools = request.tools?.length ? [{ functionDeclarations: request.tools.map((tool) => ({ name: tool.function.name, description: tool.function.description, parameters: geminiSchema(tool.function.parameters) })) }] : undefined;
    const response = await fetch(`${spec.url}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": entry.key },
      body: JSON.stringify({ ...converted, generationConfig: { temperature: 0.6, maxOutputTokens: maxOutput, ...(request.json && !tools ? { responseMimeType: "application/json" } : {}) }, ...(tools ? { tools, toolConfig: { functionCallingConfig: { mode: "AUTO" } } } : {}) }), ...timeout,
    });
    if (!response.ok) throw failure(response.status, await response.text().catch(() => ""), "gemini");
    const data = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; functionCall?: { name?: string; args?: unknown } }> }; finishReason?: string }>; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number }; promptFeedback?: { blockReason?: string } };
    await recordTokens(data.usageMetadata?.promptTokenCount ?? 0, data.usageMetadata?.candidatesTokenCount ?? 0);
    const candidate = data.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const content = parts.map((part) => typeof part.text === "string" ? part.text : "").filter(Boolean).join("\n").trim();
    const toolCalls = parts.filter((part) => part.functionCall?.name).map((part, index) => ({ id: `gemini_tool_${index + 1}`, type: "function" as const, function: { name: String(part.functionCall?.name), arguments: JSON.stringify(part.functionCall?.args ?? {}) } }));
    if (content || toolCalls.length) return { content, toolCalls, finishReason: String(candidate?.finishReason ?? "") };
    throw new AppError(`Gemini n’a produit aucun contenu${data.promptFeedback?.blockReason ? ` (${data.promptFeedback.blockReason})` : ""}.`, 502, "AI_EMPTY");
  }

  if (spec.kind === "anthropic") {
    const system = request.messages.filter((message) => message.role === "system").map((message) => String(message.content ?? "")).join("\n\n").slice(0, 30000);
    const messages = request.messages.filter((message) => message.role !== "system").map((message) => {
      if (message.role === "tool") return { role: "user", content: [{ type: "tool_result", tool_use_id: String(message.tool_call_id ?? ""), content: String(message.content ?? "") }] };
      const content: Array<Record<string, unknown>> = [];
      if (String(message.content ?? "").trim()) content.push({ type: "text", text: String(message.content).slice(0, 30000) });
      if (message.role === "assistant") for (const tool of message.tool_calls ?? []) {
        let input: unknown = {};
        try { input = JSON.parse(tool.function.arguments || "{}"); } catch { input = {}; }
        content.push({ type: "tool_use", id: tool.id, name: tool.function.name, input });
      }
      return { role: message.role === "assistant" ? "assistant" : "user", content };
    });
    const tools = request.tools?.map((tool) => ({ name: tool.function.name, description: tool.function.description, input_schema: tool.function.parameters })) ?? [];
    const response = await fetch(spec.url, {
      method: "POST", headers: { "Content-Type": "application/json", "x-api-key": entry.key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: maxOutput, temperature: 0.6, ...(system ? { system } : {}), messages, ...(tools.length ? { tools } : {}) }), ...timeout,
    });
    if (!response.ok) throw failure(response.status, await response.text().catch(() => ""), "groq", entry.provider);
    const data = await response.json() as { content?: Array<{ type?: string; text?: string; id?: string; name?: string; input?: unknown }>; usage?: { input_tokens?: number; output_tokens?: number }; stop_reason?: string };
    await recordTokens(data.usage?.input_tokens ?? 0, data.usage?.output_tokens ?? 0);
    const content = (data.content ?? []).filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n").trim();
    const toolCalls = (data.content ?? []).filter((part) => part.type === "tool_use" && part.name).map((part, index) => ({ id: String(part.id || `anthropic_tool_${index + 1}`), type: "function" as const, function: { name: String(part.name), arguments: JSON.stringify(part.input ?? {}) } }));
    if (content || toolCalls.length) return { content, toolCalls, finishReason: String(data.stop_reason ?? "") };
    throw new AppError("Anthropic n’a produit aucun contenu.", 502, "AI_EMPTY");
  }

  const payload: Record<string, unknown> = { model, messages: request.messages, max_tokens: maxOutput, temperature: 0.6 };
  if (entry.provider === "groq" && /^openai\/gpt-oss/i.test(model)) payload["reasoning_effort"] = "low";
  if (request.tools?.length) { payload["tools"] = request.tools; payload["tool_choice"] = "auto"; }
  if (request.json && !request.tools?.length) payload["response_format"] = { type: "json_object" };
  const headers: Record<string, string> = { "Content-Type": "application/json", Authorization: `Bearer ${entry.key}` };
  if (entry.provider === "openrouter") headers["HTTP-Referer"] = "https://msdigitalnetwork.site";
  const response = await fetch(spec.url, { method: "POST", headers, body: JSON.stringify(payload), ...timeout });
  if (!response.ok) throw failure(response.status, await response.text().catch(() => ""), entry.provider === "lovable" ? "lovable" : "groq", entry.provider);
  const data = await response.json() as { choices?: Array<{ message?: { content?: string | null; tool_calls?: Array<ToolCall> }; finish_reason?: string }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  await recordTokens(data.usage?.prompt_tokens ?? 0, data.usage?.completion_tokens ?? 0);
  const choice = data.choices?.[0];
  return { content: (choice?.message?.content ?? "").trim(), toolCalls: choice?.message?.tool_calls ?? [], finishReason: choice?.finish_reason ?? "" };
}

/** Les connexions du coffre central sont tentées dans l'ordre affiché dans Paramètres. */
export async function groqChat(request: GroqRequest): Promise<GroqReply> {
  let lastError: unknown = null;
  const sharedEntries = await getSharedAiProviderEntries();
  for (const entry of sharedEntries) {
    try {
      const reply = await chatWithSharedEntry(entry, request);
      if (request.json && !reply.toolCalls.length && parseJson<unknown>(reply.content) === null) {
        lastError = new AppError(`${entry.provider} a renvoyé un JSON invalide ; essai de la connexion suivante.`, 502, "AI_BAD_JSON");
        continue;
      }
      if (reply.content.trim() || reply.toolCalls.length) return { ...reply, content: reply.content.trim() };
      lastError = new AppError(`${entry.provider} n’a renvoyé aucun contenu.`, 502, "AI_EMPTY");
    } catch (error) {
      lastError = error;
      if (error instanceof AppError && !isTransient(error)) throw error;
      if (!(error instanceof AppError)) lastError = new AppError("Connexion au fournisseur IA interrompue.", 502, "AI_ERROR");
      console.warn(`MSDN Growth: connexion ${entry.name} (${entry.provider}) indisponible, tentative suivante.`, error);
    }
  }

  // Compatibilité : les variables historiques restent un secours après le coffre partagé.
  const providers = providerOrder();
  for (const provider of providers) {
    try {
      const reply = provider === "gemini" ? await geminiChat(request) : await openAiCompatibleChat(provider, request);
      if (request.json && !reply.toolCalls.length && parseJson<unknown>(reply.content) === null) {
        lastError = new AppError(`${provider} a renvoyé un JSON invalide ; essai du modèle suivant.`, 502, "AI_BAD_JSON");
        continue;
      }
      return { ...reply, content: reply.content.trim() };
    } catch (error) {
      lastError = error;
      if (!isTransient(error)) throw error;
      console.warn(`MSDN Growth: ${provider} indisponible, tentative du fournisseur suivant.`, error);
    }
  }
  if (!sharedEntries.length && !providers.length) throw new AppError("Aucune IA n’est configurée : ajoute tes connexions dans les Paramètres du Founder Center.", 503, "AI_NOT_CONFIGURED");
  throw lastError ?? new AppError("Tous les fournisseurs IA sont indisponibles.", 503, "AI_NOT_CONFIGURED");
}

export function fitPrompt(prompt: string, maxChars: number): string {
  if (prompt.length <= maxChars) return prompt;
  const tail = Math.min(2500, Math.floor(maxChars * 0.3));
  const head = Math.max(0, maxChars - tail - 80);
  return `${prompt.slice(0, head)}\n\n[… une partie des documents a été raccourcie pour respecter la limite du fournisseur IA …]\n\n${prompt.slice(prompt.length - tail)}`;
}

export function aiFailure(error: unknown): AppError {
  if (error instanceof AppError) return error;
  console.error(error);
  return new AppError("L’IA n’a pas pu répondre. Réessaie dans un instant.", 502, "AI_ERROR");
}

/** Nettoie les sorties textuelles destinées à l'interface et à Telegram. Le JSON reste intact. */
export function cleanAiText(value: string): string {
  return String(value ?? "")
    .replace(/```(?:[a-z0-9_-]+)?\s*/gi, "")
    .replace(/`/g, "")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^[ \t]*[-*+•][ \t]+/gm, "• ")
    .replace(/\*{1,3}|_{1,3}|~~/g, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function cleanAiValue<T>(value: T): T {
  if (typeof value === "string") return cleanAiText(value) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => cleanAiValue(item)) as unknown as T;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, cleanAiValue(item)]);
    return Object.fromEntries(entries) as unknown as T;
  }
  return value;
}

export async function aiText(options: {
  system?: string;
  prompt: string;
  maxTokens?: number;
  json?: boolean;
}): Promise<string> {
  const system = options.system ?? BRAND_SYSTEM;
  const maxTokens = options.maxTokens ?? 4000;
  let prompt = options.prompt;
  const build = (): Array<GroqMessage> => [
    { role: "system", content: system },
    { role: "user", content: prompt },
  ];
  try {
    const reply = await groqChat({
      messages: build(),
      maxTokens,
      ...(options.json === undefined ? {} : { json: options.json }),
      shrink: (excessTokens) => {
        const target = Math.max(3000, prompt.length - excessTokens * CHARS_PER_TOKEN);
        if (target >= prompt.length) return null;
        prompt = fitPrompt(prompt, target);
        return build();
      },
    });
    if (reply.content === "")
      throw new AppError(
        reply.finishReason === "length"
          ? "La réponse de l’IA a été coupée avant d’aboutir. Relance la génération avec une demande plus courte."
          : "L’IA n’a rien répondu. Réessaie.",
        502,
        "AI_EMPTY",
      );
    return options.json ? reply.content : cleanAiText(reply.content);
  } catch (error) {
    throw aiFailure(error);
  }
}

export function parseJson<T>(text: string): T | null {
  const cleaned = text.replaceAll(/```(?:json)?/gi, "").trim();
  const candidates: Array<string> = [cleaned];
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start !== -1 && end > start) candidates.push(cleaned.slice(start, end + 1));
  for (const candidate of candidates) {
    try { return JSON.parse(candidate) as T; } catch { /* essai suivant */ }
  }
  return null;
}

export async function aiJson<T>(options: { system?: string; prompt: string; maxTokens?: number }): Promise<T> {
  const prompt = `${options.prompt}\n\nRéponds uniquement avec un objet JSON valide, sans texte avant ni après.`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let text = "";
    try {
      text = await aiText({ ...options, prompt, json: true });
    } catch (error) {
      if (attempt === 0 && error instanceof AppError && error.code === "AI_EMPTY") continue;
      throw error;
    }
    const parsed = parseJson<T>(text);
    if (parsed !== null) return cleanAiValue(parsed);
  }
  throw new AppError("L’IA a rendu une réponse illisible. Relance la génération.", 502, "AI_BAD_JSON");
}
