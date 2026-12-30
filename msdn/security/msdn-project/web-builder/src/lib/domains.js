// Domaines personnalisés (Cloudflare for SaaS) : HTTPS est activé par Cloudflare une fois le CNAME vérifié.
import { requireScope } from "./auth.js";
import { ownProject } from "./projects.js";
import { log, notify } from "./store.js";
import { ApiError } from "./util.js";

const cfReady = (env) => Boolean(env.CF_API_TOKEN && env.CF_ZONE_ID);
export const cnameTarget = (env) => env.SITES_CNAME || "sites.msdigitalnetwork.site";

export function cleanDomain(input) {
  const d = String(input || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "");
  if (d.length > 253 || !/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)) {
    throw new ApiError(400, "Nom de domaine invalide (ex. www.monsite.com).", "BAD_DOMAIN");
  }
  if (d === "msdigitalnetwork.site" || d.endsWith(".msdigitalnetwork.site") || d.endsWith(".workers.dev")) {
    throw new ApiError(400, "Ce domaine est réservé.", "RESERVED_DOMAIN");
  }
  if (d.split(".").length < 3) {
    throw new ApiError(400, "Utilise un sous-domaine comme www.tondomaine.com (le domaine nu n’est pas pris en charge).", "APEX_DOMAIN");
  }
  return d;
}

async function cf(env, path, init = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${env.CF_ZONE_ID}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env.CF_API_TOKEN}`, "content-type": "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) throw new ApiError(502, body.errors?.[0]?.message || "Cloudflare a refusé la demande.", "CF_ERROR");
  return body.result;
}

const view = (env, d) => ({ domain: d.domain, status: d.status, message: d.message, cnameTarget: cnameTarget(env), https: d.status === "active", createdAt: d.created_at, checkedAt: d.checked_at });

export async function listDomains(env, auth, projectId) {
  requireScope(auth, "read");
  const project = await ownProject(env, auth, projectId);
  const { results } = await env.DB.prepare("SELECT * FROM domains WHERE project_id=? ORDER BY created_at").bind(project.id).all();
  return results.map((d) => view(env, d));
}

export async function addDomain(env, auth, projectId, domain) {
  requireScope(auth, "domains");
  const project = await ownProject(env, auth, projectId);
  const d = cleanDomain(domain);
  if (await env.DB.prepare("SELECT 1 FROM domains WHERE domain=?").bind(d).first()) throw new ApiError(409, "Ce domaine est déjà utilisé.", "DOMAIN_TAKEN");
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM domains WHERE project_id=?").bind(project.id).first();
  if (count.n >= 3) throw new ApiError(409, "3 domaines maximum par projet.", "DOMAIN_LIMIT");
  let cfId = null;
  let message = `Ajoute chez ton registraire un enregistrement CNAME : ${d} → ${cnameTarget(env)}, puis clique sur « Vérifier ».`;
  if (cfReady(env)) {
    const result = await cf(env, "/custom_hostnames", { method: "POST", body: JSON.stringify({ hostname: d, ssl: { method: "http", type: "dv" } }) });
    cfId = result.id;
  } else {
    message = "Les domaines personnalisés ne sont pas encore activés par l’administrateur. Ta demande est enregistrée.";
  }
  await env.DB.prepare("INSERT INTO domains(domain,project_id,status,cf_id,message,created_at) VALUES(?,?,?,?,?,?)")
    .bind(d, project.id, "pending", cfId, message, Date.now()).run();
  await log(env, { projectId: project.id, uid: auth.uid, action: "domain.add", message: `Domaine ${d} ajouté.` });
  if (!cfReady(env)) {
    await notify(env, auth.uid, { type: "config_problem", title: "Domaine en attente de configuration", message: `${d} : l’administrateur doit activer les domaines personnalisés.`, projectId: project.id });
  }
  return (await listDomains(env, auth, projectId)).find((x) => x.domain === d);
}

export async function checkDomain(env, auth, projectId, domain) {
  requireScope(auth, "domains");
  const project = await ownProject(env, auth, projectId);
  const row = await env.DB.prepare("SELECT * FROM domains WHERE domain=? AND project_id=?").bind(cleanDomain(domain), project.id).first();
  if (!row) throw new ApiError(404, "Domaine introuvable.", "NOT_FOUND");
  if (!cfReady(env) || !row.cf_id) return view(env, row);
  const result = await cf(env, `/custom_hostnames/${row.cf_id}`);
  const active = result.status === "active" && result.ssl?.status === "active";
  const errors = [...(result.verification_errors || []), ...(result.ssl?.validation_errors || []).map((e) => e.message)].join(" ");
  const status = active ? "active" : errors ? "error" : "pending";
  const message = active ? "Domaine connecté, HTTPS actif." : errors || "Vérification en cours. Le DNS peut prendre jusqu’à 24 h.";
  await env.DB.prepare("UPDATE domains SET status=?, message=?, checked_at=? WHERE domain=?").bind(status, message, Date.now(), row.domain).run();
  if (status !== row.status && status === "active") {
    await notify(env, auth.uid, { type: "domain_connected", title: "Domaine connecté", message: `https://${row.domain} affiche maintenant « ${project.name} ».`, projectId: project.id });
  } else if (status !== row.status && status === "error") {
    await notify(env, auth.uid, { type: "config_problem", title: "Problème de configuration du domaine", message: `${row.domain} : ${message}`.slice(0, 380), projectId: project.id });
  }
  return view(env, { ...row, status, message, checked_at: Date.now() });
}

export async function removeDomain(env, auth, projectId, domain) {
  requireScope(auth, "domains");
  const project = await ownProject(env, auth, projectId);
  const row = await env.DB.prepare("SELECT * FROM domains WHERE domain=? AND project_id=?").bind(cleanDomain(domain), project.id).first();
  if (!row) throw new ApiError(404, "Domaine introuvable.", "NOT_FOUND");
  if (cfReady(env) && row.cf_id) await cf(env, `/custom_hostnames/${row.cf_id}`, { method: "DELETE" }).catch(() => {});
  await env.DB.prepare("DELETE FROM domains WHERE domain=?").bind(row.domain).run();
  await log(env, { projectId: project.id, uid: auth.uid, action: "domain.remove", message: `Domaine ${row.domain} retiré.` });
  return { ok: true };
}
