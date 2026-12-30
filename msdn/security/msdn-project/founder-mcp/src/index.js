const PROTOCOL_VERSION = "2025-03-26";
const PUBLIC_FIELDS = {
  courses: ["id", "title", "description", "category", "level", "durationMinutes", "imageUrl"],
  tasks: ["id", "title", "description", "reward", "channel", "audience", "startsAt", "endsAt"]
};
// Toutes les applications de l'écosystème MSDN (chaque application mentionne les autres).
const MSDN_ECOSYSTEM = [
  { name: "MS Digital Network · Espace Membres", url: "https://msdigitalnetwork.site/utilisateur/", access: "public" },
  { name: "MS CHOP · La boutique", url: "https://msdigitalnetwork.site/shop/", access: "public" },
  { name: "MSDN Web Builder", url: "https://msdigitalnetwork.site/builder/", access: "public" },
  { name: "Conseils & actualités", url: "https://msdigitalnetwork.site/conseils/", access: "public" },
  { name: "Applications & projets", url: "https://msdigitalnetwork.site/applications/", access: "public" },
  { name: "Centre Fondateur", url: "https://msdn-fondateur.msdigitalnetwork.workers.dev/fondateur/", access: "direction" },
  { name: "MSDN AI Manager", url: "https://msdn-ai-manager.msdigitalnetwork.workers.dev/", access: "direction" },
  { name: "Connecteur MCP Fondateur", url: "https://msdn-founder-mcp.msdigitalnetwork.workers.dev/mcp", access: "direction" }
];
const TOOLS = [
  {
    name: "msdn_list_public_courses",
    description: "Recherche les formations publiées et publiques de MS DIGITAL NETWORK. Aucun dossier membre ou contenu privé n'est retourné.",
    inputSchema: { type: "object", properties: { query: { type: "string", minLength: 1, maxLength: 100 }, limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } }, additionalProperties: false }
  },
  {
    name: "msdn_list_public_tasks",
    description: "Recherche les missions publiques ouvertes de MS DIGITAL NETWORK. Les champs retournés sont limités à une liste blanche.",
    inputSchema: { type: "object", properties: { query: { type: "string", minLength: 1, maxLength: 100 }, limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } }, additionalProperties: false }
  },
  {
    name: "msdn_founder_overview",
    description: "Consulte les indicateurs agrégés de MS Digital Network dans Founder VFINAL. Réservé au compte Fondateur principal.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "msdn_founder_ai_proposals",
    description: "Consulte les brouillons générés automatiquement chaque heure, en attente de validation du Fondateur. Lecture seule.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "msdn_founder_content_catalogue",
    description: "Consulte les catalogues de formations, vidéos, e-books et annonces dans Founder VFINAL. Ne retourne pas les dossiers personnels des membres.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  }
];

function response(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "access-control-allow-origin": "*", ...extra }
  });
}
function rpc(id, result) { return response({ jsonrpc: "2.0", id, result }); }
function rpcError(id, code, message, status = 200) { return response({ jsonrpc: "2.0", id, error: { code, message } }, status); }
function textResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value, isError: false };
}
function bearer(request) {
  const value = request.headers.get("authorization") || "";
  return /^Bearer\s+\S+$/i.test(value) ? value : "";
}
async function boundedText(source, maxBytes, status = 502) {
  const declaredLength = Number(source.headers?.get("content-length") || 0);
  if (declaredLength > maxBytes) throw Object.assign(new Error("Payload trop volumineux."), { status });
  if (!source.body) return "";
  const reader = source.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw Object.assign(new Error("Payload trop volumineux."), { status });
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}
async function boundedJson(source, maxBytes, status = 502) {
  const raw = await boundedText(source, maxBytes, status);
  try { return JSON.parse(raw); }
  catch { throw Object.assign(new Error("Réponse JSON invalide du service distant."), { status }); }
}
function rejectRedirect(source, service) {
  if (source.status >= 300 && source.status < 400) {
    throw Object.assign(new Error("Redirection inattendue du service " + service + "."), { status: 502 });
  }
}
async function founderRequest(request, env, path) {
  const token = bearer(request);
  if (!token) throw Object.assign(new Error("Authentification Fondateur requise : ajoute un jeton Firebase ID valide dans Authorization: Bearer."), { status: 401 });
  const base = String(env.FOUNDER_API_BASE_URL || "https://msdn-fondateur.msdigitalnetwork.workers.dev").replace(/\/$/, "");
  const auth = await fetch(base + "/fn/mcp-auth", { method: "GET", headers: { Authorization: token, Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(10000) });
  rejectRedirect(auth, "d'authentification Fondateur");
  const authData = await boundedJson(auth, 256 * 1024, 502);
  if (!auth.ok || authData.ok !== true || authData.role !== "owner") {
    throw Object.assign(new Error(authData.error || "Accès refusé : seul le Fondateur principal peut utiliser ce connecteur."), { status: auth.status === 401 ? 401 : 403 });
  }
  const upstream = await fetch(base + path, { method: "GET", headers: { Authorization: token, Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(10000) });
  rejectRedirect(upstream, "Fondateur");
  const data = await boundedJson(upstream, 1024 * 1024, 502);
  if (!upstream.ok) throw Object.assign(new Error(data.error || data.message || "Lecture Founder VFINAL impossible."), { status: upstream.status });
  return data;
}
async function publicCollection(env, kind, args) {
  const limit = args?.limit === undefined ? 20 : args.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw Object.assign(new Error("limit doit être compris entre 1 et 50."), { status: 400 });
  if (args?.query !== undefined && (typeof args.query !== "string" || !args.query.trim() || args.query.length > 100)) throw Object.assign(new Error("query doit contenir entre 1 et 100 caractères."), { status: 400 });
  if (Object.keys(args || {}).some(key => !["query", "limit"].includes(key))) throw Object.assign(new Error("Argument non autorisé."), { status: 400 });
  const base = String(env.MEMBER_API_BASE_URL || "https://msdn-membres.msdigitalnetwork.workers.dev").replace(/\/+$/, "");
  const endpoint = base + "/api/v1/" + kind;
  const response = await fetch(endpoint, { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(10000) });
  if (response.status >= 300 && response.status < 400) throw Object.assign(new Error("Redirection inattendue de l'API publique."), { status: 502 });
  const raw = await boundedText(response, 1024 * 1024, 502);
  if (!response.ok) throw Object.assign(new Error("API Membres indisponible (HTTP " + response.status + ")."), { status: 502 });
  let payload;
  try { payload = JSON.parse(raw); } catch { throw Object.assign(new Error("Réponse JSON invalide de l'API Membres."), { status: 502 }); }
  if (!payload || !Array.isArray(payload.data)) throw Object.assign(new Error("Format inattendu de l'API Membres."), { status: 502 });
  const fields = PUBLIC_FIELDS[kind];
  let items = payload.data.map(item => Object.fromEntries(fields.filter(key => item && item[key] !== undefined).map(key => [key, item[key]])));
  if (args?.query) {
    const q = args.query.trim().toLocaleLowerCase();
    const searchable = kind === "courses" ? ["title", "description", "category", "level"] : ["title", "description", "channel", "audience"];
    items = items.filter(item => searchable.some(key => String(item[key] ?? "").toLocaleLowerCase().includes(q)));
  }
  return { count: Math.min(items.length, limit), data: items.slice(0, limit) };
}
async function handleTool(name, request, env, args = {}) {
  if (name === "msdn_list_public_courses") return publicCollection(env, "courses", args);
  if (name === "msdn_list_public_tasks") return publicCollection(env, "tasks", args);
  if (["msdn_founder_overview", "msdn_founder_content_catalogue", "msdn_founder_ai_proposals"].includes(name)) {
    if (!args || typeof args !== "object" || Array.isArray(args) || Object.keys(args).length !== 0) throw Object.assign(new Error("Cet outil n’accepte aucun argument."), { status: 400 });
    if (name === "msdn_founder_overview") return founderRequest(request, env, "/fn/msdn-operations?section=overview");
    if (name === "msdn_founder_content_catalogue") return founderRequest(request, env, "/fn/msdn-operations?section=content");
    return founderRequest(request, env, "/fn/ai-content-proposals");
  }
  throw Object.assign(new Error("Outil inconnu."), { status: 404 });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return response({ service: "msdn-founder-mcp", status: "ok", access: "founder-owner-only", protocol: "MCP Streamable HTTP", mode: "read-only", ecosystem: MSDN_ECOSYSTEM });
    }
    if (url.pathname === "/" && request.method === "GET") {
      return response({ service: "msdn-founder-mcp", description: "Connecteur MCP en lecture seule du Fondateur MS Digital Network. Point d'entrée : POST /mcp.", officialDomain: "https://msdigitalnetwork.site", ecosystem: MSDN_ECOSYSTEM });
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, GET, OPTIONS", "access-control-allow-headers": "authorization, content-type, mcp-session-id, mcp-protocol-version", "access-control-max-age": "86400" } });
    if (url.pathname !== "/mcp") return response({ error: "Not found" }, 404);
    if (request.method !== "POST") return response({ error: "MCP endpoint requires POST." }, 405, { allow: "POST, OPTIONS" });
    let rawBody;
    try { rawBody = await boundedText(request, 65536, 413); }
    catch (error) { if (error?.status === 413) return rpcError(null, -32600, "Request body too large.", 413); return rpcError(null, -32700, "Invalid JSON."); }
    let body;
    try { body = JSON.parse(rawBody); }
    catch { return rpcError(null, -32700, "Invalid JSON."); }
    const id = body?.id ?? null;
    if (body?.jsonrpc !== "2.0" || typeof body.method !== "string") return rpcError(id, -32600, "Invalid JSON-RPC request.");
    if (body.method === "notifications/initialized" || body.method === "notifications/cancelled") return new Response(null, { status: 202 });
    if (body.method === "initialize") {
      return rpc(id, { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "msdn-founder-vfinal", version: "1.0.0" }, instructions: "Connecteur privé MSDN Fondateur VFINAL. Chaque requête d'outil exige un jeton Firebase ID du compte Fondateur principal. Accès lecture seule aux indicateurs agrégés et aux catalogues de contenu. Aucun accès aux retraits, paiements, soldes, messages privés ou données personnelles." });
    }
    if (body.method === "ping") return rpc(id, {});
    if (body.method === "tools/list") return rpc(id, { tools: TOOLS });
    if (body.method === "tools/call") {
      const name = body.params?.name;
      const args = body.params?.arguments === undefined ? {} : body.params.arguments;
      if (!args || typeof args !== "object" || Array.isArray(args)) return rpcError(id, -32602, "Tool arguments must be a JSON object.");
      try {
        const result = await handleTool(name, request, env, args);
        return rpc(id, textResult(result));
      } catch (error) {
        const status = Number(error?.status) || 500;
        return rpc(id, { content: [{ type: "text", text: String(error?.message || "Erreur serveur.") }], isError: true, _meta: { httpStatus: status } });
      }
    }
    return rpcError(id, -32601, "Method not found.");
  }
};
