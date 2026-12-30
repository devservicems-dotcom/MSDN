// Hébergement des sites déployés (Worker séparé, sur une autre origine que la plateforme,
// pour que le code d'un utilisateur ne puisse jamais lire une session MSDN).
import { getSettings, limitsFor, log, notify } from "./lib/store.js";
import { sitesHostSuffix } from "./lib/projects.js";
import { escapeHtml, monthKey } from "./lib/util.js";

const BOTS = /bot|crawler|spider|slurp|facebookexternalhit|bingpreview|headless|curl|wget|python-requests|uptime|monitor/i;

const page = (title, text, status, extra = {}) =>
  new Response(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1f44;color:#fff;font:16px/1.6 system-ui,sans-serif;text-align:center;padding:24px}a{color:#9cc2ff}</style></head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p><p><a href="https://msdigitalnetwork.site/builder/">Hébergé avec MSDN WEB BUILDER</a></p></main></body></html>`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...extra },
  });

async function countVisit(env, project, settings, owner) {
  const month = monthKey();
  const row = await env.DB.prepare("INSERT INTO visits(project_id,month,count) VALUES(?,?,1) ON CONFLICT(project_id,month) DO UPDATE SET count=count+1 RETURNING count, alerted_80, alerted_100")
    .bind(project.id, month).first();
  const limit = limitsFor(owner, settings, project).visitsPerMonth;
  if (row.count >= limit && !row.alerted_100) {
    await env.DB.prepare("UPDATE visits SET alerted_80=1, alerted_100=1 WHERE project_id=? AND month=?").bind(project.id, month).run();
    await log(env, { projectId: project.id, uid: project.uid, level: "warn", action: "quota.visits", message: `Limite de ${limit} visites atteinte pour ${month}.` });
    await notify(env, project.uid, { type: "visits_limit", title: "Limite de visites atteinte", message: `« ${project.name} » a atteint ${limit} visites ce mois-ci. Le site affiche un message jusqu’au mois prochain ou à l’ajustement du quota.`, projectId: project.id, eventId: `builder-visits100:${project.id}:${month}` });
  } else if (limit > 0 && row.count >= Math.ceil(limit * 0.8) && !row.alerted_80) {
    await env.DB.prepare("UPDATE visits SET alerted_80=1 WHERE project_id=? AND month=?").bind(project.id, month).run();
    await notify(env, project.uid, { type: "quota_warning", title: "Quota de visites presque atteint", message: `« ${project.name} » a utilisé 80 % de ses ${limit} visites du mois.`, projectId: project.id, eventId: `builder-visits80:${project.id}:${month}` });
  }
  return row.count <= limit;
}

async function resolve(env, url) {
  const host = url.hostname.toLowerCase();
  const baseHost = new URL(env.SITES_BASE_URL || "https://msdn-sites.msdigitalnetwork.workers.dev").hostname;
  const suffix = sitesHostSuffix(env);
  if (suffix && host.endsWith(`.${suffix}`)) {
    const label = host.slice(0, -suffix.length - 1);
    if (/^[a-z0-9-]{1,60}$/.test(label)) {
      const project = await env.DB.prepare("SELECT * FROM projects WHERE slug=?").bind(label).first();
      if (project) return { project, rest: url.pathname.slice(1), shared: false, prefix: "/" };
    }
  }
  if (host !== baseHost && host !== "localhost" && host !== "127.0.0.1") {
    const domain = await env.DB.prepare("SELECT project_id FROM domains WHERE domain=? AND status='active'").bind(host).first();
    if (!domain) return null;
    const project = await env.DB.prepare("SELECT * FROM projects WHERE id=?").bind(domain.project_id).first();
    return project && { project, rest: url.pathname.slice(1), shared: false, prefix: "/" };
  }
  const match = url.pathname.match(/^\/([a-z0-9-]{1,60})(\/.*)?$/);
  if (!match) return null;
  const project = await env.DB.prepare("SELECT * FROM projects WHERE slug=?").bind(match[1]).first();
  if (!project) return null;
  return { project, rest: match[2] === undefined ? null : match[2].slice(1), shared: true, prefix: `/${match[1]}/` };
}

export function findFile(manifest, rest, kind) {
  let path;
  try { path = decodeURIComponent(rest); } catch { return null; }
  if (path === "" || path.endsWith("/")) path += "index.html";
  if (manifest[path]) return { path, entry: manifest[path], status: 200 };
  if (manifest[`${path}/index.html`]) return { path: `${path}/index.html`, entry: manifest[`${path}/index.html`], status: 200 };
  if (manifest[`${path}.html`]) return { path: `${path}.html`, entry: manifest[`${path}.html`], status: 200 };
  if (kind === "app" && !/\.[a-z0-9]+$/i.test(path) && manifest["index.html"]) return { path: "index.html", entry: manifest["index.html"], status: 200 };
  if (manifest["404.html"]) return { path: "404.html", entry: manifest["404.html"], status: 404 };
  return null;
}

export default {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Méthode non autorisée", { status: 405 });
    const url = new URL(request.url);
    try {
      if (url.pathname === "/robots.txt" && new URL(env.SITES_BASE_URL || url.origin).hostname === url.hostname) {
        return new Response("User-agent: *\nAllow: /\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
      }
      if (url.pathname === "/" && new URL(env.SITES_BASE_URL || url.origin).hostname === url.hostname) {
        return Response.redirect("https://msdigitalnetwork.site/builder/", 302);
      }
      const found = await resolve(env, url);
      if (!found) return page("Site introuvable", "Aucun site n’est publié à cette adresse.", 404);
      const { project, rest, shared, prefix } = found;
      if (rest === null) return Response.redirect(`${url.origin}${prefix}${url.search}`, 301);
      if (project.status === "suspended") return page("Site suspendu", "Ce site est temporairement indisponible.", 403);
      const owner = await env.DB.prepare("SELECT * FROM users WHERE uid=?").bind(project.uid).first();
      if (!owner || owner.suspended) return page("Site suspendu", "Ce site est temporairement indisponible.", 403);
      if (!project.active_deployment_id) return page("Bientôt en ligne", "Ce projet n’a pas encore été publié.", 404);

      if (rest === "msdn-env.js") {
        const { results } = await env.DB.prepare("SELECT name,value FROM env_vars WHERE project_id=? AND is_secret=0 AND substr(name,1,7)='PUBLIC_'").bind(project.id).all();
        const values = Object.fromEntries(results.map((r) => [r.name, r.value]));
        return new Response(`window.MSDN_ENV = ${JSON.stringify(values).replace(/</g, "\\u003c")};\n`, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=60", "x-content-type-options": "nosniff" } });
      }

      const deployment = await env.DB.prepare("SELECT manifest FROM deployments WHERE id=?").bind(project.active_deployment_id).first();
      const manifest = deployment?.manifest ? JSON.parse(deployment.manifest) : null;
      if (!manifest) return page("Site indisponible", "Republie le site depuis MSDN WEB BUILDER.", 503);
      const file = findFile(manifest, rest, project.kind);
      if (!file) return page("Page introuvable", "Cette page n’existe pas sur ce site.", 404);

      const isHtml = file.entry.t.startsWith("text/html");
      const userAgent = request.headers.get("user-agent") || "";
      if (isHtml && request.method === "GET" && !BOTS.test(userAgent)) {
        const settings = await getSettings(env);
        const allowed = await countVisit(env, project, settings, owner);
        if (!allowed) return page("Limite de visites atteinte", "Ce site a atteint sa limite mensuelle de visites. Il sera de nouveau disponible le mois prochain.", 429, { "retry-after": "86400" });
      }

      const etag = `"${file.entry.h.slice(0, 32)}"`;
      const headers = new Headers({
        "content-type": file.entry.t,
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
        "cache-control": isHtml ? "public, max-age=0, must-revalidate" : "public, max-age=300",
        etag,
      });
      // Adresse partagée : chaque site est isolé dans un bac à sable, sans accès aux autres sites.
      if (shared && isHtml) headers.set("content-security-policy", "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads");
      if (shared) headers.set("access-control-allow-origin", "*");
      if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
      if (request.method === "HEAD") return new Response(null, { status: file.status, headers });
      const object = await env.FILES.get(`blobs/${project.id}/${file.entry.h}`);
      if (!object) return page("Site indisponible", "Republie le site depuis MSDN WEB BUILDER.", 503);
      return new Response(object.body, { status: file.status, headers });
    } catch (error) {
      console.error("sites", error);
      return page("Erreur temporaire", "Réessaie dans un instant.", 500);
    }
  },
};
