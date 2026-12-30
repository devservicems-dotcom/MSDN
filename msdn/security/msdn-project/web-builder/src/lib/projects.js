// Logique métier commune à l'interface web, à l'application mobile et au serveur MCP.
// Chaque fonction vérifie que le projet appartient bien à l'utilisateur authentifié.
import { templateFiles } from "./templates.js";
import { requireScope, requireVerified } from "./auth.js";
import { decryptValue, encryptValue } from "./crypto.js";
import { getSettings, limitsFor, log, notify } from "./store.js";
import { ApiError, monthKey, randomId, sha256Hex, utf8 } from "./util.js";
import { CONTENT_TYPES, TEXT_EXTENSIONS, cleanPath, extensionOf, scanText, SECRET_KEY_RE } from "./validate.js";

const RESERVED_SLUGS = new Set(["storage", "sites", "mail", "email", "webmail", "smtp", "imap", "pop", "ftp", "cdn", "static", "assets", "app", "apps", "studio", "ia", "dev", "test", "staging", "status", "blog", "docs", "help", "aide", "ns1", "ns2", "autodiscover", "autoconfig", "admin", "api", "builder", "www", "msdn", "msdigitalnetwork", "fondateur", "shop", "utilisateur", "livreur", "growth", "mcp", "oauth", "support", "secure", "login", "paiement", "wave", "orange", "airtel", "moov", "mtn"]);
const blobKey = (projectId, sha) => `blobs/${projectId}/${sha}`;

export function sitesBase(env) {
  return String(env.SITES_BASE_URL || "https://msdn-sites.msdigitalnetwork.workers.dev").replace(/\/+$/, "");
}

// Suffixe des sous-domaines automatiques (ex. "msdigitalnetwork.site" → projet.msdigitalnetwork.site).
// Vide : adresse historique SITES_BASE_URL/projet/. Pourquoi : le sous-domaine demande un DNS générique et une route.
export function sitesHostSuffix(env) {
  const v = String(env.SITES_HOST_SUFFIX || "").trim().toLowerCase().replace(/^\.+|\.+$/g, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) ? v : "";
}

export function siteUrl(env, slug) {
  const suffix = sitesHostSuffix(env);
  return suffix ? `https://${slug}.${suffix}/` : `${sitesBase(env)}/${slug}/`;
}

export function slugify(name) {
  return String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

async function ownProject(env, auth, id) {
  const project = await env.DB.prepare("SELECT * FROM projects WHERE id=? AND uid=?").bind(String(id || ""), auth.uid).first();
  if (!project) throw new ApiError(404, "Projet introuvable.", "NOT_FOUND");
  return project;
}

function ensureWritable(project) {
  if (project.status === "suspended") throw new ApiError(403, `Ce projet est suspendu : ${project.suspended_reason || "contacte le support"}.`, "PROJECT_SUSPENDED");
}

async function requirePlanAccess(env, auth, settings) {
  if (settings.require_pass && !auth.user.pass_active && !auth.user.plan_override && !auth.isFounder) {
    throw new ApiError(402, "La création et le déploiement demandent un Pass Starter ou VIP actif.", "PASS_REQUIRED");
  }
}

function publicProject(env, p, visits = 0, limits = null) {
  return {
    id: p.id, slug: p.slug, name: p.name, kind: p.kind, status: p.status, suspendedReason: p.suspended_reason || null,
    url: p.active_deployment_id ? siteUrl(env, p.slug) : null,
    activeDeploymentId: p.active_deployment_id, draftBytes: p.draft_bytes, deployedBytes: p.deployed_bytes,
    githubRepo: p.github_repo || null, githubBranch: p.github_branch || null,
    visitsThisMonth: visits,
    ...(limits ? { limits } : {}),
    createdAt: p.created_at, updatedAt: p.updated_at,
  };
}

export async function accountSummary(env, auth) {
  requireScope(auth, "read");
  const settings = await getSettings(env);
  const limits = limitsFor(auth.user, settings);
  const month = monthKey();
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS projects, COALESCE(SUM(p.draft_bytes),0) AS bytes, COALESCE(SUM(v.count),0) AS visits FROM projects p LEFT JOIN visits v ON v.project_id=p.id AND v.month=? WHERE p.uid=?",
  ).bind(month, auth.uid).first();
  const unread = await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE uid=? AND read_at IS NULL").bind(auth.uid).first();
  return {
    uid: auth.uid, name: auth.user.name || "", email: auth.user.email || "",
    plan: limits.plan, passActive: Boolean(auth.user.pass_active), requirePass: Boolean(settings.require_pass),
    limits, usage: { projects: row.projects, bytes: row.bytes, visits: row.visits, month },
    unreadNotifications: unread.n, isFounder: auth.isFounder, emailVerified: auth.emailVerified,
    mcpEnabled: Boolean(settings.mcp_enabled),
  };
}

export async function listProjects(env, auth) {
  requireScope(auth, "read");
  const settings = await getSettings(env);
  const { results } = await env.DB.prepare(
    "SELECT p.*, COALESCE(v.count,0) AS month_visits FROM projects p LEFT JOIN visits v ON v.project_id=p.id AND v.month=? WHERE p.uid=? ORDER BY p.updated_at DESC",
  ).bind(monthKey(), auth.uid).all();
  return results.map((p) => publicProject(env, p, p.month_visits, limitsFor(auth.user, settings, p)));
}

export async function getProject(env, auth, id) {
  requireScope(auth, "read");
  const project = await ownProject(env, auth, id);
  const settings = await getSettings(env);
  const visits = await env.DB.prepare("SELECT count FROM visits WHERE project_id=? AND month=?").bind(project.id, monthKey()).first();
  const last = await env.DB.prepare("SELECT id,status,message,created_at,file_count,bytes,source FROM deployments WHERE project_id=? ORDER BY created_at DESC LIMIT 10").bind(project.id).all();
  return { ...publicProject(env, project, visits?.count || 0, limitsFor(auth.user, settings, project)), deployments: last.results };
}

const STARTER_HTML = (name) => `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${name.replace(/[<>&]/g, "")}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <h1>${name.replace(/[<>&]/g, "")}</h1>
    <p>Mon premier site créé avec MSDN WEB BUILDER.</p>
  </main>
  <script src="app.js"></script>
</body>
</html>
`;
const STARTER_CSS = `:root { font-family: system-ui, sans-serif; color: #0b1f44; background: #f3f6fc; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; }
main { padding: 32px; text-align: center; }
h1 { font-size: clamp(2rem, 8vw, 3.5rem); margin: 0 0 12px; color: #155eef; }
`;

export async function createProject(env, auth, { name, kind = "site", template = "" }) {
  requireScope(auth, "write");
  requireVerified(auth);
  const settings = await getSettings(env);
  await requirePlanAccess(env, auth, settings);
  const clean = String(name || "").trim().slice(0, 60);
  if (clean.length < 2) throw new ApiError(400, "Donne un nom d’au moins 2 caractères à ton projet.", "BAD_NAME");
  const limits = limitsFor(auth.user, settings);
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM projects WHERE uid=?").bind(auth.uid).first();
  if (count.n >= limits.maxProjects) throw new ApiError(409, `Ton offre ${limits.plan.toUpperCase()} permet ${limits.maxProjects} projets.`, "PROJECT_LIMIT");
  let slug = slugify(clean) || "projet";
  if (slug.length < 3 || RESERVED_SLUGS.has(slug)) slug = `${slug}-${randomId(4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  if (await env.DB.prepare("SELECT 1 FROM projects WHERE slug=?").bind(slug).first()) {
    slug = `${slug.slice(0, 32)}-${randomId(4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  }
  const id = randomId(12);
  const now = Date.now();
  await env.DB.prepare("INSERT INTO projects(id,uid,slug,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
    .bind(id, auth.uid, slug, clean, kind === "app" ? "app" : "site", now, now).run();
  const project = await ownProject(env, auth, id);
  const tpl = templateFiles(String(template), clean);
  await putFileRaw(env, auth, project, "index.html", utf8(tpl ? tpl["index.html"] : STARTER_HTML(clean)));
  await putFileRaw(env, auth, project, "style.css", utf8(tpl ? tpl["style.css"] : STARTER_CSS));
  await putFileRaw(env, auth, project, "app.js", utf8("// Ton code JavaScript\n"));
  await log(env, { projectId: id, uid: auth.uid, action: "project.create", message: `Projet « ${clean} » créé.` });
  await notify(env, auth.uid, { type: "project_created", title: "Projet créé", message: `« ${clean} » est prêt. Modifie tes fichiers puis déploie.`, projectId: id });
  return getProject(env, auth, id);
}

export async function updateProject(env, auth, id, body) {
  requireScope(auth, "write");
  const project = await ownProject(env, auth, id);
  const name = body.name === undefined ? project.name : String(body.name).trim().slice(0, 60);
  if (name.length < 2) throw new ApiError(400, "Nom trop court.", "BAD_NAME");
  const repo = body.githubRepo === undefined ? project.github_repo : String(body.githubRepo || "").trim();
  if (repo && !/^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(repo)) throw new ApiError(400, "Dépôt GitHub attendu sous la forme proprietaire/depot.", "BAD_REPO");
  const branch = body.githubBranch === undefined ? project.github_branch : String(body.githubBranch || "").trim().slice(0, 100);
  await env.DB.prepare("UPDATE projects SET name=?, github_repo=?, github_branch=?, kind=?, updated_at=? WHERE id=?")
    .bind(name, repo || null, branch || null, body.kind === undefined ? project.kind : body.kind === "app" ? "app" : "site", Date.now(), project.id).run();
  return getProject(env, auth, id);
}

export async function deleteProject(env, auth, id, confirm) {
  requireScope(auth, "write");
  const project = await ownProject(env, auth, id);
  if (confirm !== project.slug) throw new ApiError(400, `Pour supprimer, confirme avec l’identifiant « ${project.slug} ».`, "CONFIRM");
  const list = await env.FILES.list({ prefix: `blobs/${project.id}/` });
  if (list.objects.length) await env.FILES.delete(list.objects.map((o) => o.key));
  await env.DB.batch([
    ...["files", "deployments", "env_vars", "domains", "visits", "logs"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE project_id=?`).bind(project.id)),
    env.DB.prepare("DELETE FROM projects WHERE id=?").bind(project.id),
  ]);
  await log(env, { uid: auth.uid, action: "project.delete", message: `Projet « ${project.name} » (${project.slug}) supprimé.` });
  await notify(env, auth.uid, { type: "project_changed", title: "Projet supprimé", message: `« ${project.name} » et ses fichiers ont été supprimés.` });
  return { ok: true };
}

export async function listFiles(env, auth, id) {
  requireScope(auth, "read");
  const project = await ownProject(env, auth, id);
  const { results } = await env.DB.prepare("SELECT path,size,content_type AS contentType,updated_at AS updatedAt FROM files WHERE project_id=? ORDER BY path").bind(project.id).all();
  return results;
}

export async function readFile(env, auth, id, path) {
  requireScope(auth, "read");
  const project = await ownProject(env, auth, id);
  const p = cleanPath(path);
  const row = await env.DB.prepare("SELECT * FROM files WHERE project_id=? AND path=?").bind(project.id, p).first();
  if (!row) throw new ApiError(404, "Fichier introuvable.", "NOT_FOUND");
  const object = await env.FILES.get(blobKey(project.id, row.sha256));
  if (!object) throw new ApiError(500, "Contenu du fichier introuvable.", "MISSING_BLOB");
  return { row, object, text: TEXT_EXTENSIONS.has(extensionOf(p)) };
}

/** Écrit un fichier du brouillon en appliquant les limites de l'offre (mesurées côté serveur). */
async function putFileRaw(env, auth, project, path, bytes) {
  const settings = await getSettings(env);
  const limits = limitsFor(auth.user, settings, project);
  const p = cleanPath(path);
  const previous = await env.DB.prepare("SELECT size,sha256 FROM files WHERE project_id=? AND path=?").bind(project.id, p).first();
  const totals = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(size),0) AS bytes FROM files WHERE project_id=?").bind(project.id).first();
  const nextBytes = totals.bytes - (previous?.size || 0) + bytes.byteLength;
  if (!previous && totals.n >= limits.maxFiles) throw new ApiError(413, `Limite de ${limits.maxFiles} fichiers par projet atteinte.`, "FILE_LIMIT");
  if (nextBytes > limits.storageBytes) {
    await log(env, { projectId: project.id, uid: auth.uid, level: "warn", action: "quota.storage", message: `Écriture refusée : ${p} dépasserait la limite de stockage.` });
    throw new ApiError(413, `Espace insuffisant : la limite ${limits.plan.toUpperCase()} est de ${Math.round(limits.storageBytes / 1048576)} Mo par application.`, "STORAGE_LIMIT");
  }
  const sha = await sha256Hex(bytes);
  const ext = extensionOf(p);
  let flags = null;
  if (TEXT_EXTENSIONS.has(ext) && bytes.byteLength <= 2_000_000) {
    const reasons = scanText(p, new TextDecoder().decode(bytes));
    if (reasons.length) flags = reasons.join(" ");
  }
  await env.FILES.put(blobKey(project.id, sha), bytes, { httpMetadata: { contentType: CONTENT_TYPES[ext] } });
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO files(project_id,path,size,sha256,content_type,flags,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(project_id,path) DO UPDATE SET size=excluded.size, sha256=excluded.sha256, content_type=excluded.content_type, flags=excluded.flags, updated_at=excluded.updated_at")
      .bind(project.id, p, bytes.byteLength, sha, CONTENT_TYPES[ext], flags, now),
    env.DB.prepare("UPDATE projects SET draft_bytes=(SELECT COALESCE(SUM(size),0) FROM files WHERE project_id=?1), updated_at=?2 WHERE id=?1").bind(project.id, now),
  ]);
  if (previous && previous.sha256 !== sha) await deleteBlobIfOrphan(env, project.id, previous.sha256);
  const threshold = limits.storageBytes * 0.9;
  if (nextBytes >= threshold && totals.bytes < threshold) {
    await notify(env, auth.uid, { type: "quota_warning", title: "Espace presque plein", message: `« ${project.name} » utilise plus de 90 % de son espace.`, projectId: project.id });
  }
  return { path: p, size: bytes.byteLength, warning: flags };
}

async function deleteBlobIfOrphan(env, projectId, sha) {
  const used = await env.DB.prepare("SELECT 1 FROM files WHERE project_id=? AND sha256=? LIMIT 1").bind(projectId, sha).first();
  if (used) return;
  const active = await env.DB.prepare("SELECT d.manifest FROM projects p JOIN deployments d ON d.id=p.active_deployment_id WHERE p.id=?").bind(projectId).first();
  if (active?.manifest && active.manifest.includes(sha)) return;
  await env.FILES.delete(blobKey(projectId, sha));
}

export async function writeFile(env, auth, id, path, bytes, source = "web") {
  requireScope(auth, "write");
  requireVerified(auth);
  const project = await ownProject(env, auth, id);
  ensureWritable(project);
  await requirePlanAccess(env, auth, await getSettings(env));
  const result = await putFileRaw(env, auth, project, path, bytes);
  if (source !== "web") await log(env, { projectId: project.id, uid: auth.uid, action: `file.write.${source}`, message: `${result.path} enregistré.` });
  return result;
}

export async function deleteFile(env, auth, id, path) {
  requireScope(auth, "write");
  const project = await ownProject(env, auth, id);
  ensureWritable(project);
  const p = cleanPath(path);
  const row = await env.DB.prepare("SELECT sha256 FROM files WHERE project_id=? AND path=?").bind(project.id, p).first();
  if (!row) throw new ApiError(404, "Fichier introuvable.", "NOT_FOUND");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM files WHERE project_id=? AND path=?").bind(project.id, p),
    env.DB.prepare("UPDATE projects SET draft_bytes=(SELECT COALESCE(SUM(size),0) FROM files WHERE project_id=?1), updated_at=?2 WHERE id=?1").bind(project.id, Date.now()),
  ]);
  await deleteBlobIfOrphan(env, project.id, row.sha256);
  await log(env, { projectId: project.id, uid: auth.uid, action: "file.delete", message: `${p} supprimé.` });
  return { ok: true };
}

/**
 * Déploiement atomique : la nouvelle version est préparée et vérifiée à part ; le site ne bascule
 * qu'à la toute fin. En cas d'échec, l'ancienne version reste en ligne.
 */
export async function deploy(env, auth, id, source = "web") {
  requireScope(auth, "deploy");
  requireVerified(auth);
  const project = await ownProject(env, auth, id);
  ensureWritable(project);
  const settings = await getSettings(env);
  await requirePlanAccess(env, auth, settings);
  const limits = limitsFor(auth.user, settings, project);
  const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM deployments d JOIN projects p ON p.id=d.project_id WHERE p.uid=? AND d.created_at > ?")
    .bind(auth.uid, Date.now() - 86_400_000).first();
  if (today.n >= limits.deploysPerDay) throw new ApiError(429, `Limite de ${limits.deploysPerDay} déploiements par 24 h atteinte. Réessaie plus tard.`, "DEPLOY_LIMIT");

  const deploymentId = randomId(12);
  const now = Date.now();
  await env.DB.prepare("INSERT INTO deployments(id,project_id,status,source,created_at) VALUES(?,?,?,?,?)")
    .bind(deploymentId, project.id, "preparing", source, now).run();
  const isUpdate = Boolean(project.active_deployment_id);

  try {
    const { results: files } = await env.DB.prepare("SELECT path,size,sha256,content_type,flags FROM files WHERE project_id=?").bind(project.id).all();
    if (!files.length) throw new ApiError(422, "Le projet ne contient aucun fichier.", "EMPTY");
    if (!files.some((f) => f.path === "index.html")) throw new ApiError(422, "Il manque le fichier index.html à la racine du projet.", "NO_INDEX");
    const flagged = files.filter((f) => f.flags);
    if (flagged.length) throw new ApiError(422, `Déploiement bloqué pour ta sécurité : ${flagged.map((f) => f.flags).join(" ")}`, "MALICIOUS");
    const bytes = files.reduce((s, f) => s + f.size, 0);
    if (bytes > limits.storageBytes) throw new ApiError(413, `Le projet dépasse ${Math.round(limits.storageBytes / 1048576)} Mo.`, "STORAGE_LIMIT");
    if (files.length > limits.maxFiles) throw new ApiError(413, `Plus de ${limits.maxFiles} fichiers.`, "FILE_LIMIT");

    // Vérification que chaque contenu est bien stocké avant la bascule.
    const stored = new Set();
    let cursor;
    do {
      const page = await env.FILES.list({ prefix: `blobs/${project.id}/`, cursor });
      page.objects.forEach((o) => stored.add(o.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    const missing = files.find((f) => !stored.has(blobKey(project.id, f.sha256)));
    if (missing) throw new ApiError(500, `Fichier non enregistré : ${missing.path}. Envoie-le à nouveau.`, "MISSING_BLOB");

    const manifest = Object.fromEntries(files.map((f) => [f.path, { h: f.sha256, s: f.size, t: f.content_type }]));
    // Bascule atomique : une seule transaction D1.
    await env.DB.batch([
      env.DB.prepare("UPDATE deployments SET status='replaced', manifest=NULL WHERE project_id=? AND status='active'").bind(project.id),
      env.DB.prepare("UPDATE deployments SET status='active', manifest=?, file_count=?, bytes=?, finished_at=?, message=? WHERE id=?")
        .bind(JSON.stringify(manifest), files.length, bytes, Date.now(), isUpdate ? "Mise à jour en ligne." : "Première version en ligne.", deploymentId),
      env.DB.prepare("UPDATE projects SET active_deployment_id=?, deployed_bytes=?, updated_at=? WHERE id=?").bind(deploymentId, bytes, Date.now(), project.id),
    ]);

    // Ancienne version supprimée : les contenus qui ne servent plus sont effacés.
    const keep = new Set(files.map((f) => blobKey(project.id, f.sha256)));
    const orphans = [...stored].filter((k) => !keep.has(k));
    for (let i = 0; i < orphans.length; i += 1000) await env.FILES.delete(orphans.slice(i, i + 1000)).catch(() => {});

    const url = siteUrl(env, project.slug);
    await log(env, { projectId: project.id, uid: auth.uid, action: "deploy.success", message: `${files.length} fichiers, ${(bytes / 1024).toFixed(1).replace(".", ",")} Ko (${source}).` });
    await notify(env, auth.uid, {
      type: "deploy_success",
      title: isUpdate ? "Mise à jour terminée" : "Déploiement réussi",
      message: `« ${project.name} » est en ligne : ${url}`,
      projectId: project.id,
      eventId: `builder-deploy:${deploymentId}`,
    });
    return { ok: true, deploymentId, url, files: files.length, bytes, update: isUpdate };
  } catch (error) {
    const message = error instanceof ApiError ? error.message : "Erreur technique pendant la préparation.";
    await env.DB.prepare("UPDATE deployments SET status='failed', message=?, finished_at=? WHERE id=?").bind(message.slice(0, 500), Date.now(), deploymentId).run();
    await log(env, { projectId: project.id, uid: auth.uid, level: "error", action: "deploy.failed", message });
    await notify(env, auth.uid, {
      type: "deploy_failed",
      title: "Déploiement échoué",
      message: `« ${project.name} » : ${message} ${isUpdate ? "L’ancienne version reste en ligne." : ""}`.trim(),
      projectId: project.id,
      eventId: `builder-deploy:${deploymentId}`,
    });
    if (error instanceof ApiError) throw error;
    console.error("deploy", error);
    throw new ApiError(500, message, "DEPLOY_FAILED");
  }
}

export async function getLogs(env, auth, id) {
  requireScope(auth, "read");
  const project = await ownProject(env, auth, id);
  const { results } = await env.DB.prepare("SELECT level,action,message,created_at AS createdAt FROM logs WHERE project_id=? ORDER BY id DESC LIMIT 100").bind(project.id).all();
  return results;
}

// ---------- Variables et secrets ----------
export async function listVariables(env, auth, id) {
  requireScope(auth, "read");
  const project = await ownProject(env, auth, id);
  const { results } = await env.DB.prepare("SELECT name,value,is_secret,updated_at FROM env_vars WHERE project_id=? ORDER BY name").bind(project.id).all();
  return results.map((r) => ({ name: r.name, secret: Boolean(r.is_secret), value: r.is_secret ? null : r.value, public: r.name.startsWith("PUBLIC_") && !r.is_secret, updatedAt: r.updated_at }));
}

export async function setVariable(env, auth, id, { name, value, secret }) {
  if (!secret && SECRET_KEY_RE.test(String(value ?? ""))) throw new ApiError(400, "Cette valeur ressemble à une clé secrète. Cochez « Secret » : une variable publique ou simple ne la protège pas.", "SECRET_VALUE");
  requireScope(auth, secret ? "secrets" : "write");
  const project = await ownProject(env, auth, id);
  ensureWritable(project);
  const key = String(name || "").trim();
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(key)) throw new ApiError(400, "Nom de variable : majuscules, chiffres et _ (ex. PUBLIC_TITRE).", "BAD_NAME");
  const v = String(value ?? "");
  if (!v || v.length > 4000) throw new ApiError(400, "Valeur vide ou trop longue (4 000 caractères max).", "BAD_VALUE");
  if (secret && key.startsWith("PUBLIC_")) throw new ApiError(400, "Un secret ne peut pas commencer par PUBLIC_ (il serait visible).", "BAD_NAME");
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM env_vars WHERE project_id=? AND name<>?").bind(project.id, key).first();
  if (count.n >= 50) throw new ApiError(409, "50 variables maximum par projet.", "VAR_LIMIT");
  const stored = secret ? await encryptValue(env, v) : v;
  await env.DB.prepare("INSERT INTO env_vars(project_id,name,value,is_secret,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(project_id,name) DO UPDATE SET value=excluded.value,is_secret=excluded.is_secret,updated_at=excluded.updated_at")
    .bind(project.id, key, stored, secret ? 1 : 0, Date.now()).run();
  await log(env, { projectId: project.id, uid: auth.uid, action: "env.set", message: `${secret ? "Secret" : "Variable"} ${key} enregistré(e).` });
  return { ok: true };
}

export async function deleteVariable(env, auth, id, name) {
  const project = await ownProject(env, auth, id);
  const row = await env.DB.prepare("SELECT is_secret FROM env_vars WHERE project_id=? AND name=?").bind(project.id, name).first();
  if (!row) throw new ApiError(404, "Variable introuvable.", "NOT_FOUND");
  requireScope(auth, row.is_secret ? "secrets" : "write");
  await env.DB.prepare("DELETE FROM env_vars WHERE project_id=? AND name=?").bind(project.id, name).run();
  await log(env, { projectId: project.id, uid: auth.uid, action: "env.delete", message: `${name} supprimé(e).` });
  return { ok: true };
}

export async function readSecret(env, projectId, name) {
  const row = await env.DB.prepare("SELECT value FROM env_vars WHERE project_id=? AND name=? AND is_secret=1").bind(projectId, name).first();
  return row ? decryptValue(env, row.value) : null;
}

export { ownProject };
