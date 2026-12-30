// Client MCP minimal (transport HTTP « streamable ») : initialize, tools/list, tools/call.
import { readLimitedText, safeFetch, type FetchLike } from "./ssrf";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
export interface McpTarget {
  url: string;
  headers: Record<string, string>;
  allowedHosts: string[];
  fetchImpl?: FetchLike;
}
type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function parseRpc(text: string, contentType: string, id: number): Json {
  if (contentType.includes("text/event-stream")) {
    let found: Json | null = null;
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      try {
        const j: unknown = JSON.parse(line.slice(5).trim());
        if (isObj(j) && j["id"] === id) found = j;
      } catch {
        /* ligne partielle */
      }
    }
    if (found) return found;
    throw new Error("Réponse MCP introuvable dans le flux.");
  }
  const j: unknown = JSON.parse(text);
  if (!isObj(j)) throw new Error("Réponse MCP invalide.");
  return j;
}

async function rpc(
  t: McpTarget,
  session: { id: string | null },
  id: number,
  method: string,
  params: Json | undefined,
  notify = false,
): Promise<Json> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...t.headers,
  };
  if (session.id) headers["mcp-session-id"] = session.id;
  const body: Json = { jsonrpc: "2.0", method };
  if (!notify) body["id"] = id;
  if (params) body["params"] = params;
  const res = await safeFetch(
    t.url,
    { method: "POST", headers, body: JSON.stringify(body) },
    {
      allowedHosts: t.allowedHosts,
      timeoutMs: 45000,
      ...(t.fetchImpl ? { fetchImpl: t.fetchImpl } : {}),
    },
  );
  const sid = res.headers.get("mcp-session-id");
  if (sid) session.id = sid;
  const { text } = await readLimitedText(res, 2_000_000);
  if (notify) return {};
  if (!res.ok) throw new Error(`Serveur MCP : HTTP ${res.status} ${text.slice(0, 200)}`);
  const j = parseRpc(text, res.headers.get("content-type") ?? "", id);
  if (isObj(j["error"]))
    throw new Error(`Serveur MCP : ${String(j["error"]["message"] ?? "erreur")}`);
  return isObj(j["result"]) ? j["result"] : {};
}

async function open(t: McpTarget): Promise<{ id: string | null }> {
  const session = { id: null as string | null };
  await rpc(t, session, 1, "initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "ms-agent-studio", version: "1.0.0" },
  });
  await rpc(t, session, 0, "notifications/initialized", undefined, true);
  return session;
}

export async function mcpListTools(t: McpTarget): Promise<McpTool[]> {
  const session = await open(t);
  const result = await rpc(t, session, 2, "tools/list", {});
  const tools = Array.isArray(result["tools"]) ? result["tools"].filter(isObj) : [];
  return tools
    .filter((x) => typeof x["name"] === "string")
    .map((x) => ({
      name: String(x["name"]),
      description: typeof x["description"] === "string" ? x["description"] : "",
      inputSchema: isObj(x["inputSchema"]) ? x["inputSchema"] : { type: "object", properties: {} },
    }));
}

export async function mcpCallTool(
  t: McpTarget,
  name: string,
  args: Json,
): Promise<{ ok: boolean; output: string }> {
  const session = await open(t);
  const result = await rpc(t, session, 3, "tools/call", { name, arguments: args });
  const content = Array.isArray(result["content"]) ? result["content"].filter(isObj) : [];
  const text = content
    .map((c) =>
      c["type"] === "text" && typeof c["text"] === "string"
        ? c["text"]
        : `[contenu ${String(c["type"])}]`,
    )
    .join("\n");
  return { ok: result["isError"] !== true, output: text || JSON.stringify(result).slice(0, 4000) };
}
