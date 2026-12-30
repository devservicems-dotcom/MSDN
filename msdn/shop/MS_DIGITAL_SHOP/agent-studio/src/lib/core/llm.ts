// Appel d'un modèle de conversation avec outils, au format interne OpenAI ; adaptateur natif pour Anthropic.
import { getProvider } from "./providers";
import { resolveBaseUrl, type ConnectionTarget } from "./discovery";
import { readLimitedText, safeFetch, type FetchLike } from "./ssrf";
import { classifyFailure } from "./failover";

export type ContentPart =
  { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | ContentPart[] | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}
export interface ToolDef {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}
export interface LlmResult {
  content: string;
  toolCalls: ToolCall[];
  usage: { prompt: number; completion: number };
}

export class LlmError extends Error {
  status: number;
  /** Un autre modèle autorisé peut-il raisonnablement prendre le relais ? */
  fallbackable: boolean;
  constructor(status: number, message: string) {
    super(message);
    this.name = "LlmError";
    this.status = status;
    this.fallbackable = classifyFailure(status, message).scope !== "request";
  }
}

export function describeLlmError(e: LlmError): string {
  return classifyFailure(e.status, e.message).reason;
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function textOf(content: ChatMessage["content"]): string {
  if (typeof content === "string") return content;
  if (!content) return "";
  return content.map((p) => (p.type === "text" ? p.text : "")).join("\n");
}

export function toAnthropic(messages: ChatMessage[], tools: ToolDef[], model: string): Json {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => textOf(m.content))
    .join("\n\n");
  const out: { role: "user" | "assistant"; content: unknown[] }[] = [];
  const pushBlocks = (role: "user" | "assistant", blocks: unknown[]) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "tool") {
      pushBlocks("user", [
        {
          type: "tool_result",
          tool_use_id: m.tool_call_id ?? "",
          content: textOf(m.content) || "(vide)",
        },
      ]);
    } else if (m.role === "assistant") {
      const blocks: unknown[] = [];
      const t = textOf(m.content);
      if (t) blocks.push({ type: "text", text: t });
      for (const c of m.tool_calls ?? []) {
        let input: unknown = {};
        try {
          input = JSON.parse(c.function.arguments || "{}");
        } catch {
          input = {};
        }
        blocks.push({ type: "tool_use", id: c.id, name: c.function.name, input });
      }
      if (blocks.length) pushBlocks("assistant", blocks);
    } else {
      const parts =
        typeof m.content === "string"
          ? [{ type: "text" as const, text: m.content }]
          : (m.content ?? []);
      const blocks = parts.map((p) => {
        if (p.type === "text") return { type: "text", text: p.text };
        const match = /^data:([^;]+);base64,(.*)$/.exec(p.image_url.url);
        return match
          ? { type: "image", source: { type: "base64", media_type: match[1], data: match[2] } }
          : { type: "image", source: { type: "url", url: p.image_url.url } };
      });
      pushBlocks("user", blocks);
    }
  }
  const body: Json = { model, max_tokens: 4096, messages: out };
  if (system) body["system"] = system;
  if (tools.length)
    body["tools"] = tools.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters,
    }));
  return body;
}

export function fromAnthropic(json: unknown): LlmResult {
  const j = isObj(json) ? json : {};
  const blocks = Array.isArray(j["content"]) ? j["content"].filter(isObj) : [];
  let content = "";
  const toolCalls: ToolCall[] = [];
  for (const b of blocks) {
    if (b["type"] === "text" && typeof b["text"] === "string") content += b["text"];
    if (b["type"] === "tool_use" && typeof b["name"] === "string") {
      toolCalls.push({
        id: String(b["id"] ?? `call_${toolCalls.length}`),
        type: "function",
        function: { name: b["name"], arguments: JSON.stringify(b["input"] ?? {}) },
      });
    }
  }
  const u = isObj(j["usage"]) ? j["usage"] : {};
  return {
    content,
    toolCalls,
    usage: {
      prompt: Number(u["input_tokens"] ?? 0) || 0,
      completion: Number(u["output_tokens"] ?? 0) || 0,
    },
  };
}

export function fromOpenAI(json: unknown): LlmResult {
  const j = isObj(json) ? json : {};
  const choices = Array.isArray(j["choices"]) ? j["choices"] : [];
  const first = isObj(choices[0]) ? choices[0] : {};
  const msg = isObj(first["message"]) ? first["message"] : {};
  const raw = msg["content"];
  let content = "";
  if (typeof raw === "string") content = raw;
  else if (Array.isArray(raw))
    content = raw.map((p) => (isObj(p) && typeof p["text"] === "string" ? p["text"] : "")).join("");
  const toolCalls: ToolCall[] = [];
  const tcs = Array.isArray(msg["tool_calls"]) ? msg["tool_calls"].filter(isObj) : [];
  tcs.forEach((tc, i) => {
    const fn = isObj(tc["function"]) ? tc["function"] : {};
    if (typeof fn["name"] !== "string") return;
    const args =
      typeof fn["arguments"] === "string" ? fn["arguments"] : JSON.stringify(fn["arguments"] ?? {});
    toolCalls.push({
      id: typeof tc["id"] === "string" && tc["id"] ? tc["id"] : `call_${i}_${fn["name"]}`,
      type: "function",
      function: { name: fn["name"], arguments: args },
    });
  });
  const u = isObj(j["usage"]) ? j["usage"] : {};
  return {
    content,
    toolCalls,
    usage: {
      prompt: Number(u["prompt_tokens"] ?? 0) || 0,
      completion: Number(u["completion_tokens"] ?? 0) || 0,
    },
  };
}

export interface LlmTarget extends ConnectionTarget {
  key: string;
  modelId: string;
}

export function chatRequest(
  t: LlmTarget,
  messages: ChatMessage[],
  tools: ToolDef[],
): { url: string; headers: Record<string, string>; body: Json; native: "openai" | "anthropic" } {
  const def = getProvider(t.provider);
  const base = resolveBaseUrl(t);
  if (def?.kind === "anthropic") {
    return {
      url: `${base}/messages`,
      headers: { "x-api-key": t.key, "anthropic-version": "2023-06-01" },
      body: toAnthropic(messages, tools, t.modelId),
      native: "anthropic",
    };
  }
  let url = `${base}/chat/completions`;
  if (def?.kind === "gemini") url = `${base}/openai/chat/completions`;
  if (def?.kind === "cloudflare")
    url = `${base}/accounts/${String(t.extra["accountId"] ?? "")}/ai/v1/chat/completions`;
  const body: Json = { model: t.modelId, messages };
  if (tools.length) {
    body["tools"] = tools;
    body["tool_choice"] = "auto";
  }
  const headers: Record<string, string> = t.key ? { authorization: `Bearer ${t.key}` } : {};
  if (t.provider === "openrouter") headers["x-title"] = "MS AGENT STUDIO";
  return { url, headers, body, native: "openai" };
}

export interface CallOptions {
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
  /** Fourni : la réponse est lue en direct (fournisseurs compatibles OpenAI) et chaque morceau de texte est transmis. */
  onDelta?: (text: string) => void;
  /** Délai maximal avant le premier morceau de réponse, puis entre deux morceaux. */
  firstTokenMs?: number;
  idleMs?: number;
  /** Délai maximal d'une réponse non diffusée. */
  timeoutMs?: number;
}

const slowError = (ms: number) =>
  new LlmError(408, `Modèle trop lent : aucune réponse en ${Math.round(ms / 1000)} s.`);
const isTimeout = (e: unknown) =>
  e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");

function providerError(err: Json): LlmError {
  const code = Number(err["code"]);
  return new LlmError(
    Number.isFinite(code) && code >= 400 ? code : 502,
    String(err["message"] ?? "Erreur du fournisseur").slice(0, 300),
  );
}

/** Lit une réponse diffusée au format OpenAI (lignes « data: »), avec délai de premier morceau et délai d'inactivité. */
export async function readOpenAIStream(
  res: Response,
  opts: CallOptions,
  requestChars: number,
): Promise<LlmResult> {
  const body = res.body;
  if (!body) throw new LlmError(502, "Réponse vide du modèle.");
  const reader = body.getReader();
  const dec = new TextDecoder();
  const firstMs = opts.firstTokenMs ?? 45000;
  const idleMs = opts.idleMs ?? 45000;
  let buf = "";
  let content = "";
  let started = false;
  let bytes = 0;
  let finished = false;
  let usage = { prompt: 0, completion: 0 };
  const calls = new Map<number, { id: string; name: string; args: string }>();

  const readOnce = (ms: number) =>
    new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
      const timer = setTimeout(() => reject(slowError(ms)), ms);
      const onAbort = () => reject(new DOMException("Arrêté", "AbortError"));
      if (opts.signal?.aborted) onAbort();
      opts.signal?.addEventListener("abort", onAbort, { once: true });
      reader
        .read()
        .then(resolve, reject)
        .finally(() => {
          clearTimeout(timer);
          opts.signal?.removeEventListener("abort", onAbort);
        });
    });

  const handle = (line: string) => {
    const l = line.trim();
    if (!l.startsWith("data:")) return;
    const payload = l.slice(5).trim();
    if (payload === "[DONE]") {
      finished = true;
      return;
    }
    let j: unknown;
    try {
      j = JSON.parse(payload);
    } catch {
      return;
    }
    if (!isObj(j)) return;
    if (isObj(j["error"])) throw providerError(j["error"]);
    const u = j["usage"];
    if (isObj(u))
      usage = {
        prompt: Number(u["prompt_tokens"] ?? 0) || 0,
        completion: Number(u["completion_tokens"] ?? 0) || 0,
      };
    const choice = Array.isArray(j["choices"]) && isObj(j["choices"][0]) ? j["choices"][0] : null;
    if (!choice) return;
    if (isObj(choice["error"])) throw providerError(choice["error"]);
    const delta = isObj(choice["delta"]) ? choice["delta"] : {};
    const piece = delta["content"];
    if (typeof piece === "string" && piece) {
      started = true;
      content += piece;
      opts.onDelta?.(piece);
    }
    // Le raisonnement d'un modèle compte comme une activité : il n'est pas lent, il réfléchit.
    if (
      (typeof delta["reasoning"] === "string" && delta["reasoning"]) ||
      (typeof delta["reasoning_content"] === "string" && delta["reasoning_content"])
    )
      started = true;
    const tcs = Array.isArray(delta["tool_calls"]) ? delta["tool_calls"].filter(isObj) : [];
    tcs.forEach((tc, i) => {
      started = true;
      const idx = Number.isFinite(Number(tc["index"])) ? Number(tc["index"]) : i;
      const cur = calls.get(idx) ?? { id: "", name: "", args: "" };
      const fn = isObj(tc["function"]) ? tc["function"] : {};
      if (typeof tc["id"] === "string" && tc["id"]) cur.id = tc["id"];
      if (typeof fn["name"] === "string" && fn["name"]) cur.name = fn["name"];
      if (typeof fn["arguments"] === "string") cur.args += fn["arguments"];
      calls.set(idx, cur);
    });
  };

  try {
    while (!finished) {
      const { done, value } = await readOnce(started ? idleMs : firstMs);
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 4_000_000) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        handle(line);
      }
    }
    if (buf.trim()) handle(buf);
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  const toolCalls: ToolCall[] = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, c]) => c.name)
    .map(([i, c]) => ({
      id: c.id || `call_${i}_${c.name}`,
      type: "function" as const,
      function: { name: c.name, arguments: c.args || "{}" },
    }));
  // Fournisseur qui ne renvoie pas le décompte en diffusion : estimation prudente pour que le plafond de dépenses reste appliqué.
  if (usage.prompt === 0 && usage.completion === 0) {
    const out =
      content.length +
      toolCalls.reduce((n, c) => n + c.function.arguments.length + c.function.name.length, 0);
    usage = { prompt: Math.ceil(requestChars / 3), completion: Math.ceil(out / 3) };
  }
  return { content, toolCalls, usage };
}

export async function callModel(
  t: LlmTarget,
  messages: ChatMessage[],
  tools: ToolDef[],
  opts: CallOptions = {},
): Promise<LlmResult> {
  const req = chatRequest(t, messages, tools);
  const wantStream = !!opts.onDelta && req.native === "openai";
  const firstMs = opts.firstTokenMs ?? 45000;
  const fullMs = opts.timeoutMs ?? 90000;
  const plain = JSON.stringify(req.body);
  const send = async (stream: boolean): Promise<Response> => {
    try {
      return await safeFetch(
        req.url,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: stream ? "text/event-stream" : "application/json",
            ...req.headers,
          },
          body: stream
            ? JSON.stringify({ ...req.body, stream: true, stream_options: { include_usage: true } })
            : plain,
        },
        {
          timeoutMs: stream ? firstMs : fullMs,
          ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
          ...(opts.signal ? { signal: opts.signal } : {}),
        },
      );
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      if (isTimeout(e)) throw slowError(stream ? firstMs : fullMs);
      throw new LlmError(0, e instanceof Error ? e.message : "Erreur réseau");
    }
  };
  let res = await send(wantStream);
  if (wantStream && res.status === 400) {
    // Certains fournisseurs refusent la diffusion ou ses options : second essai sans diffusion avant de conclure.
    void res.body?.cancel().catch(() => undefined);
    res = await send(false);
  }
  let out: LlmResult;
  if (
    res.ok &&
    wantStream &&
    (res.headers.get("content-type") ?? "").includes("text/event-stream")
  ) {
    out = await readOpenAIStream(res, opts, plain.length);
  } else {
    const { text } = await readLimitedText(res, 4_000_000);
    if (!res.ok) throw new LlmError(res.status, `HTTP ${res.status} ${text.slice(0, 300)}`);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new LlmError(502, "Réponse illisible du fournisseur.");
    }
    if (isObj(json) && isObj(json["error"])) throw providerError(json["error"]);
    if (
      req.native !== "anthropic" &&
      isObj(json) &&
      Array.isArray(json["choices"]) &&
      isObj(json["choices"][0]) &&
      isObj(json["choices"][0]["error"])
    )
      throw providerError(json["choices"][0]["error"]);
    out = req.native === "anthropic" ? fromAnthropic(json) : fromOpenAI(json);
  }
  // Une réponse sans texte ni appel d'outil est une panne du modèle, pas une réponse.
  if (!out.content.trim() && out.toolCalls.length === 0)
    throw new LlmError(502, "Réponse vide du modèle.");
  return out;
}
