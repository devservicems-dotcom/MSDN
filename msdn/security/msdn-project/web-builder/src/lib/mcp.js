// Serveur MCP MSDN (Streamable HTTP, sans session). Chaque outil passe par la même logique
// que l'interface : un agent ne voit et ne modifie que les projets du propriétaire du jeton.
import { authenticate } from "./auth.js";
import { addDomain, checkDomain, listDomains } from "./domains.js";
import * as P from "./projects.js";
import { getSettings, notify } from "./store.js";
import { ApiError, json, utf8 } from "./util.js";

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const str = (description) => ({ type: "string", description });
const projectId = str("Identifiant du projet (voir list_projects).");
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

export const TOOLS = [
  { name: "list_projects", scope: "read", description: "Liste les sites et applications du compte, leur statut et leur URL.", inputSchema: obj({}), run: (env, auth) => P.listProjects(env, auth) },
  { name: "create_project", scope: "write", description: "Crée un nouveau site web ou une application.", inputSchema: obj({ name: str("Nom du projet"), kind: { type: "string", enum: ["site", "app"] } }, ["name"]), run: (env, auth, a) => P.createProject(env, auth, a) },
  { name: "get_project_status", scope: "read", description: "Statut, quotas, visites et derniers déploiements d’un projet.", inputSchema: obj({ projectId }, ["projectId"]), run: (env, auth, a) => P.getProject(env, auth, a.projectId) },
  { name: "list_files", scope: "read", description: "Liste les fichiers du projet.", inputSchema: obj({ projectId }, ["projectId"]), run: (env, auth, a) => P.listFiles(env, auth, a.projectId) },
  { name: "read_file", scope: "read", description: "Lit un fichier texte du projet.", inputSchema: obj({ projectId, path: str("Chemin, ex. index.html") }, ["projectId", "path"]), run: async (env, auth, a) => {
    const { object, text, row } = await P.readFile(env, auth, a.projectId, a.path);
    if (!text) return { path: row.path, size: row.size, binary: true };
    return { path: row.path, size: row.size, content: await object.text() };
  } },
  { name: "write_files", scope: "write", description: "Crée ou remplace jusqu’à 20 fichiers. encoding=base64 pour les images et fichiers binaires.", inputSchema: obj({ projectId, files: { type: "array", maxItems: 20, items: obj({ path: str("Chemin"), content: str("Contenu"), encoding: { type: "string", enum: ["utf8", "base64"] } }, ["path", "content"]) } }, ["projectId", "files"]), run: async (env, auth, a) => {
    if (!Array.isArray(a.files) || !a.files.length || a.files.length > 20) throw new ApiError(400, "Envoie de 1 à 20 fichiers.", "BAD_FILES");
    const written = [];
    for (const file of a.files) {
      const bytes = file.encoding === "base64" ? Uint8Array.from(atob(String(file.content)), (c) => c.charCodeAt(0)) : utf8(String(file.content ?? ""));
      written.push(await P.writeFile(env, auth, a.projectId, file.path, bytes, "mcp"));
    }
    const project = await P.getProject(env, auth, a.projectId);
    if (written.length >= 5) await notify(env, auth.uid, { type: "project_changed", title: "Modification importante par un agent IA", message: `${written.length} fichiers de « ${project.name} » modifiés. Vérifie avant de déployer.`, projectId: a.projectId });
    return { written, draftBytes: project.draftBytes };
  } },
  { name: "delete_project", scope: "write", description: "Supprime DÉFINITIVEMENT un projet (site ou application) avec ses fichiers, domaines et déploiements. Demander l’accord de l’utilisateur avant.", inputSchema: obj({ projectId, confirm: str("Identifiant (slug) exact du projet à supprimer") }, ["projectId", "confirm"]), run: (env, auth, a) => P.deleteProject(env, auth, a.projectId, a.confirm) },
  { name: "delete_file", scope: "write", description: "Supprime un fichier du projet.", inputSchema: obj({ projectId, path: str("Chemin") }, ["projectId", "path"]), run: (env, auth, a) => P.deleteFile(env, auth, a.projectId, a.path) },
  { name: "deploy", scope: "deploy", description: "Déploie ou met à jour le projet. En cas d’échec, l’ancienne version reste en ligne.", inputSchema: obj({ projectId }, ["projectId"]), run: (env, auth, a) => P.deploy(env, auth, a.projectId, "mcp") },
  { name: "get_logs", scope: "read", description: "Journal des déploiements et des opérations du projet.", inputSchema: obj({ projectId }, ["projectId"]), run: (env, auth, a) => P.getLogs(env, auth, a.projectId) },
  { name: "list_domains", scope: "read", description: "Domaines personnalisés du projet.", inputSchema: obj({ projectId }, ["projectId"]), run: (env, auth, a) => listDomains(env, auth, a.projectId) },
  { name: "add_domain", scope: "domains", description: "Demande la connexion d’un domaine (CNAME à configurer ensuite).", inputSchema: obj({ projectId, domain: str("ex. www.monsite.com") }, ["projectId", "domain"]), run: (env, auth, a) => addDomain(env, auth, a.projectId, a.domain) },
  { name: "check_domain", scope: "domains", description: "Vérifie le DNS et le certificat HTTPS d’un domaine.", inputSchema: obj({ projectId, domain: str("Domaine") }, ["projectId", "domain"]), run: (env, auth, a) => checkDomain(env, auth, a.projectId, a.domain) },
  { name: "list_variables", scope: "read", description: "Variables du projet (les valeurs secrètes ne sont jamais renvoyées).", inputSchema: obj({ projectId }, ["projectId"]), run: (env, auth, a) => P.listVariables(env, auth, a.projectId) },
  { name: "set_variable", scope: "write", description: "Définit une variable ou un secret. Les variables PUBLIC_* sont lisibles par le site via msdn-env.js.", inputSchema: obj({ projectId, name: str("MAJUSCULES_ET_"), value: str("Valeur"), secret: { type: "boolean" } }, ["projectId", "name", "value"]), run: (env, auth, a) => P.setVariable(env, auth, a.projectId, a) },
  { name: "delete_variable", scope: "write", description: "Supprime une variable ou un secret.", inputSchema: obj({ projectId, name: str("Nom") }, ["projectId", "name"]), run: (env, auth, a) => P.deleteVariable(env, auth, a.projectId, a.name) },
  { name: "get_usage", scope: "read", description: "Offre, espace utilisé, visites du mois et limites.", inputSchema: obj({}), run: (env, auth) => P.accountSummary(env, auth) },
];

const rpc = (id, result) => json({ jsonrpc: "2.0", id, result });
const rpcError = (id, code, message, status = 200) => json({ jsonrpc: "2.0", id, error: { code, message } }, status);

export function unauthorized(origin, message) {
  return json({ error: "unauthorized", message }, 401, {
    "www-authenticate": `Bearer resource_metadata="${origin}/builder/.well-known/oauth-protected-resource"`,
  });
}

export async function handleMcp(request, env) {
  const origin = new URL(request.url).origin;
  if (request.method === "GET" || request.method === "DELETE") return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (request.method !== "POST") return new Response(null, { status: 405 });
  // Protection contre le DNS rebinding : les navigateurs d'autres origines sont refusés.
  const requestOrigin = request.headers.get("origin");
  if (requestOrigin && requestOrigin !== origin && !/^https:\/\/(claude\.ai|claude\.com|chatgpt\.com)$/.test(requestOrigin)) {
    return new Response("Origine refusée", { status: 403 });
  }
  const settings = await getSettings(env);
  if (!settings.mcp_enabled) return json({ error: "Le serveur MCP est désactivé par MSDN Founder." }, 503);
  let auth;
  try {
    auth = await authenticate(request, env);
    if (auth.via !== "token") throw new ApiError(401, "Utilise un jeton d’agent MSDN.", "TOKEN_REQUIRED");
  } catch (error) {
    return unauthorized(origin, error.message);
  }
  const body = await request.json().catch(() => null);
  if (!body || body.jsonrpc !== "2.0") return rpcError(null, -32600, "Requête JSON-RPC invalide.", 400);
  if (body.id === undefined) return new Response(null, { status: 202 });
  const { id, method, params = {} } = body;
  if (method === "initialize") {
    return rpc(id, {
      protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
      capabilities: { tools: {} },
      serverInfo: { name: "msdn-web-builder", title: "MSDN WEB BUILDER", version: "1.0.0" },
      instructions: "Gère les sites et applications MSDN de l’utilisateur. Demande confirmation avant de supprimer des fichiers et déploie seulement quand l’utilisateur le souhaite.",
    });
  }
  if (method === "ping") return rpc(id, {});
  if (method === "tools/list") {
    return rpc(id, { tools: TOOLS.filter((t) => auth.scopes.includes(t.scope)).map(({ run, scope, ...t }) => t) });
  }
  if (method === "tools/call") {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return rpcError(id, -32602, "Outil inconnu.");
    try {
      const result = await tool.run(env, auth, params.arguments || {});
      return rpc(id, { content: [{ type: "text", text: JSON.stringify(result) }], isError: false });
    } catch (error) {
      if (!(error instanceof ApiError)) console.error("mcp", tool.name, error);
      return rpc(id, { content: [{ type: "text", text: error instanceof ApiError ? error.message : "Erreur technique." }], isError: true });
    }
  }
  return rpcError(id, -32601, "Méthode non prise en charge.");
}
