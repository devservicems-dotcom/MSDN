// MSDN WEB BUILDER : API, serveur MCP, OAuth et interface (msdigitalnetwork.site/builder).
import * as account from "./lib/account.js";
import * as admin from "./lib/admin.js";
import { authenticate } from "./lib/auth.js";
import { GUIDE_HTML } from "./lib/guide.js";
import * as domains from "./lib/domains.js";
import { handleMcp, unauthorized } from "./lib/mcp.js";
import * as oauth from "./lib/oauth.js";
import * as P from "./lib/projects.js";
import { getSettings } from "./lib/store.js";
import { ApiError, json, readJson } from "./lib/util.js";

const OFFICIAL = ["https://msdigitalnetwork.site", "https://www.msdigitalnetwork.site"];

// L'application mobile native n'envoie pas d'Origin ; le web n'est autorisé que depuis MSDN.
function cors(request, env) {
  const origin = request.headers.get("origin");
  if (!origin) return { ok: true, headers: {} };
  const allowed = [...OFFICIAL, new URL(request.url).origin, ...String(env.ALLOWED_ORIGINS || "").split(",").filter(Boolean)];
  if (!allowed.includes(origin)) return { ok: false, headers: { vary: "Origin" } };
  return {
    ok: true,
    headers: {
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      vary: "Origin",
    },
  };
}

async function publicInfo(env) {
  const s = await getSettings(env);
  return {
    offers: {
      starter: { storageMb: s.storage_mb_starter, visits: s.visits_starter, projects: s.projects_starter },
      vip: { storageMb: s.storage_mb_vip, visits: s.visits_vip, projects: s.projects_vip },
    },
    requirePass: Boolean(s.require_pass),
    mcpEnabled: Boolean(s.mcp_enabled),
  };
}

async function api(request, env, path, url) {
  const method = request.method;
  if (path === "/public" && method === "GET") return json(await publicInfo(env), 200, { "cache-control": "public, max-age=60" });
  if (path === "/health" && method === "GET") {
    await env.DB.prepare("SELECT 1").first();
    return json({ ok: true, service: "MSDN WEB BUILDER" });
  }
  if (path === "/oauth/register" && method === "POST") return oauth.register(request, env);
  if (path === "/oauth/token" && method === "POST") return oauth.token(request, env);
  if (path === "/oauth/client" && method === "GET") return oauth.clientInfo(request, env);
  if (path === "/oauth/approve" && method === "POST") return oauth.approve(request, env);

  const auth = await authenticate(request, env);
  let m;
  const body = () => readJson(request);

  if (path === "/me" && method === "GET") return json(await P.accountSummary(env, auth));
  if (path === "/notifications" && method === "GET") return json(await account.listNotifications(env, auth));
  if (path === "/notifications/read" && method === "POST") return json(await account.markRead(env, auth, (await body()).id));
  if (path === "/tokens" && method === "GET") return json(await account.listTokens(env, auth));
  if (path === "/tokens" && method === "POST") return json(await account.createToken(env, auth, await body()), 201);
  if ((m = path.match(/^\/tokens\/([\w-]+)$/)) && method === "DELETE") return json(await account.revokeToken(env, auth, m[1]));

  if (path === "/projects" && method === "GET") return json(await P.listProjects(env, auth));
  if (path === "/projects" && method === "POST") return json(await P.createProject(env, auth, await body()), 201);

  if ((m = path.match(/^\/projects\/([\w-]+)$/))) {
    if (method === "GET") return json(await P.getProject(env, auth, m[1]));
    if (method === "PATCH") return json(await P.updateProject(env, auth, m[1], await body()));
    if (method === "DELETE") return json(await P.deleteProject(env, auth, m[1], url.searchParams.get("confirm")));
  }
  if ((m = path.match(/^\/projects\/([\w-]+)\/files$/))) {
    const filePath = url.searchParams.get("path");
    if (method === "GET" && !filePath) return json(await P.listFiles(env, auth, m[1]));
    if (method === "GET") {
      const { object, row } = await P.readFile(env, auth, m[1], filePath);
      // Toujours en téléchargement brut : le code d'un brouillon ne s'exécute jamais sur le domaine MSDN.
      return new Response(object.body, { headers: { "content-type": "application/octet-stream", "content-disposition": "attachment", "x-file-type": row.content_type, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }
    if (method === "PUT") {
      const length = Number(request.headers.get("content-length") || 0);
      if (length > 75 * 1024 * 1024) throw new ApiError(413, "Fichier trop volumineux.", "TOO_LARGE");
      return json(await P.writeFile(env, auth, m[1], filePath, new Uint8Array(await request.arrayBuffer()), url.searchParams.get("source") || "web"));
    }
    if (method === "DELETE") return json(await P.deleteFile(env, auth, m[1], filePath));
  }
  if ((m = path.match(/^\/projects\/([\w-]+)\/deploy$/)) && method === "POST") return json(await P.deploy(env, auth, m[1], url.searchParams.get("source") || "web"));
  if ((m = path.match(/^\/projects\/([\w-]+)\/logs$/)) && method === "GET") return json(await P.getLogs(env, auth, m[1]));
  if ((m = path.match(/^\/projects\/([\w-]+)\/env$/))) {
    if (method === "GET") return json(await P.listVariables(env, auth, m[1]));
    if (method === "PUT") return json(await P.setVariable(env, auth, m[1], await body()));
    if (method === "DELETE") return json(await P.deleteVariable(env, auth, m[1], url.searchParams.get("name")));
  }
  if ((m = path.match(/^\/projects\/([\w-]+)\/domains$/))) {
    if (method === "GET") return json(await domains.listDomains(env, auth, m[1]));
    if (method === "POST") return json(await domains.addDomain(env, auth, m[1], (await body()).domain), 201);
    if (method === "DELETE") return json(await domains.removeDomain(env, auth, m[1], url.searchParams.get("domain")));
  }
  if ((m = path.match(/^\/projects\/([\w-]+)\/domains\/check$/)) && method === "POST") return json(await domains.checkDomain(env, auth, m[1], (await body()).domain));

  if (path === "/admin/overview" && method === "GET") return json(await admin.overview(env, auth));
  if (path === "/admin/users" && method === "GET") return json(await admin.listUsers(env, auth));
  if ((m = path.match(/^\/admin\/users\/([\w-]+)$/)) && method === "PATCH") return json(await admin.updateUser(env, auth, m[1], await body()));
  if (path === "/admin/projects" && method === "GET") return json(await admin.listAllProjects(env, auth));
  if ((m = path.match(/^\/admin\/projects\/([\w-]+)$/)) && method === "PATCH") return json(await admin.updateProjectAdmin(env, auth, m[1], await body()));
  if (path === "/admin/logs" && method === "GET") return json(await admin.adminLogs(env, auth, url.searchParams.get("level")));
  if (path === "/admin/settings" && method === "PUT") return json(await admin.updateSettings(env, auth, await body()));

  throw new ApiError(404, "Adresse inconnue.", "NOT_FOUND");
}

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

async function serveUi(request, env, path) {
  if (path === "/guide") return new Response(GUIDE_HTML, { headers: { "content-type": "text/html; charset=utf-8", ...SECURITY_HEADERS } });
  // /builder/ et les routes de l'interface renvoient la même page.
  let assetPath = path === "" || path === "/" || path === "/oauth/authorize" ? "/" : path;
  const url = new URL(request.url);
  url.pathname = assetPath;
  let res = await env.ASSETS.fetch(new Request(url, { method: request.method, headers: request.headers }));
  if (res.status === 404) return new Response("Page introuvable", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  const headers = new Headers(res.headers);
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => headers.set(k, v));
  if (path === "/oauth/authorize") headers.set("x-robots-tag", "noindex, nofollow");
  return new Response(res.body, { status: res.status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = url.origin;
    let path = url.pathname;

    if (path === "/.well-known/oauth-protected-resource/builder/mcp" || path === "/builder/.well-known/oauth-protected-resource") {
      return json(oauth.resourceMetadata(origin), 200, { "access-control-allow-origin": "*" });
    }
    if (path === "/.well-known/oauth-authorization-server/builder" || path === "/builder/.well-known/oauth-authorization-server" || path === "/builder/.well-known/openid-configuration") {
      return json(oauth.serverMetadata(origin), 200, { "access-control-allow-origin": "*" });
    }
    if (path === "/builder") return Response.redirect(`${origin}/builder/${url.search}`, 301);
    if (!path.startsWith("/builder/")) return new Response("Introuvable", { status: 404 });
    path = path.slice("/builder".length);

    try {
      if (path === "/mcp" || path === "/mcp/") {
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": request.headers.get("origin") || "*", "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id", "access-control-allow-methods": "POST, OPTIONS" } });
        return await handleMcp(request, env);
      }
      if (path.startsWith("/api/")) {
        const apiPath = path.slice(4).replace(/\/+$/, "") || "/";
        // Les points d'échange OAuth sont appelés par les serveurs et navigateurs des agents.
        const openCors = apiPath === "/oauth/register" || apiPath === "/oauth/token";
        const c = openCors ? { ok: true, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, mcp-protocol-version", "access-control-allow-methods": "POST, OPTIONS" } } : cors(request, env);
        if (!c.ok) return json({ message: "Origine non autorisée." }, 403, c.headers);
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: c.headers });
        let response;
        try {
          response = await api(request, env, apiPath, url);
        } catch (error) {
          if (!(error instanceof ApiError)) console.error("api", apiPath, error);
          response = json({ ok: false, code: error.code || "SERVER_ERROR", message: error instanceof ApiError ? error.message : "Erreur serveur. Réessaie dans un instant." }, error instanceof ApiError ? error.status : 500);
        }
        const headers = new Headers(response.headers);
        Object.entries(c.headers).forEach(([k, v]) => headers.set(k, v));
        return new Response(response.body, { status: response.status, headers });
      }
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("Méthode non autorisée", { status: 405 });
      return await serveUi(request, env, path);
    } catch (error) {
      console.error(error);
      if (error instanceof ApiError && error.status === 401) return unauthorized(origin, error.message);
      return json({ ok: false, message: "Erreur serveur." }, 500);
    }
  },
};
