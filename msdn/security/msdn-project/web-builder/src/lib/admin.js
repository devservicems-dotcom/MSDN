// Administration MSDN Founder : utilisateurs, quotas, applications, journaux, ressources et coûts.
import { getSettings, log, notify, saveSettings } from "./store.js";
import { ApiError, monthKey } from "./util.js";

// Limites de référence de l'offre gratuite Cloudflare (documentation consultée en décembre 2026).
export const FREE_TIER = {
  workersRequestsPerDay: 100_000,
  d1StorageBytes: 5 * 1024 ** 3,
  d1RowsReadPerDay: 5_000_000,
  d1RowsWrittenPerDay: 100_000,
  r2StorageBytes: 10 * 1000 ** 3,
  r2ClassAPerMonth: 1_000_000,
  r2ClassBPerMonth: 10_000_000,
  customHostnames: 100,
};

function founderOnly(auth) {
  if (!auth.isFounder || auth.via !== "firebase") throw new ApiError(403, "Réservé à MSDN Founder.", "FOUNDER_ONLY");
}

export async function overview(env, auth) {
  founderOnly(auth);
  const month = monthKey();
  const day = Date.now() - 86_400_000;
  const one = (sql, ...args) => env.DB.prepare(sql).bind(...args).first();
  const [users, vip, projects, suspended, storage, visits, deploys, failed, errors, domains, tokens] = await Promise.all([
    one("SELECT COUNT(*) AS n FROM users"),
    one("SELECT COUNT(*) AS n FROM users WHERE COALESCE(plan_override,plan)='vip'"),
    one("SELECT COUNT(*) AS n, SUM(active_deployment_id IS NOT NULL) AS live FROM projects"),
    one("SELECT COUNT(*) AS n FROM projects WHERE status='suspended'"),
    one("SELECT COALESCE(SUM(draft_bytes),0) AS draft, COALESCE(SUM(deployed_bytes),0) AS live FROM projects"),
    one("SELECT COALESCE(SUM(count),0) AS n FROM visits WHERE month=?", month),
    one("SELECT COUNT(*) AS n FROM deployments WHERE created_at>?", day),
    one("SELECT COUNT(*) AS n FROM deployments WHERE created_at>? AND status='failed'", day),
    one("SELECT COUNT(*) AS n FROM logs WHERE level='error' AND created_at>?", day),
    one("SELECT COUNT(*) AS n FROM domains"),
    one("SELECT COUNT(*) AS n FROM tokens WHERE revoked_at IS NULL AND expires_at>?", Date.now()),
  ]);
  return {
    month,
    users: users.n, vipUsers: vip.n, starterUsers: users.n - vip.n,
    projects: projects.n, liveProjects: projects.live || 0, suspendedProjects: suspended.n,
    draftBytes: storage.draft, deployedBytes: storage.live,
    visitsThisMonth: visits.n, deploys24h: deploys.n, failedDeploys24h: failed.n, errors24h: errors.n,
    domains: domains.n, activeAgentConnections: tokens.n,
    freeTier: FREE_TIER,
    settings: await getSettings(env),
    config: {
      secretsVault: String(env.SECRETS_KEY || "").length >= 32,
      memberNotifications: Boolean(env.MEMBER && String(env.MSDN_WORKER_INTERNAL_TOKEN || "").length >= 32),
      customDomains: Boolean(env.CF_API_TOKEN && env.CF_ZONE_ID),
    },
  };
}

export async function listUsers(env, auth) {
  founderOnly(auth);
  const { results } = await env.DB.prepare(
    "SELECT u.uid,u.email,u.name,u.plan,u.plan_override AS planOverride,u.suspended,u.pass_active AS passActive,u.created_at AS createdAt, COUNT(p.id) AS projects, COALESCE(SUM(p.draft_bytes),0) AS bytes FROM users u LEFT JOIN projects p ON p.uid=u.uid GROUP BY u.uid ORDER BY u.created_at DESC LIMIT 500",
  ).all();
  return results;
}

export async function updateUser(env, auth, uid, body) {
  founderOnly(auth);
  const user = await env.DB.prepare("SELECT uid FROM users WHERE uid=?").bind(uid).first();
  if (!user) throw new ApiError(404, "Utilisateur introuvable.", "NOT_FOUND");
  if (body.planOverride !== undefined) {
    const v = ["starter", "vip"].includes(body.planOverride) ? body.planOverride : null;
    await env.DB.prepare("UPDATE users SET plan_override=? WHERE uid=?").bind(v, uid).run();
    await notify(env, uid, { type: "quota_changed", title: "Ton offre a été ajustée", message: v ? `MSDN Founder t’a attribué l’offre ${v.toUpperCase()} sur Web Builder.` : "Ton offre suit à nouveau ton Pass MSDN." });
  }
  if (body.suspended !== undefined) {
    await env.DB.prepare("UPDATE users SET suspended=? WHERE uid=?").bind(body.suspended ? 1 : 0, uid).run();
    await notify(env, uid, { type: "project_changed", title: body.suspended ? "Accès Web Builder suspendu" : "Accès Web Builder rétabli", message: body.suspended ? "Contacte le support MSDN pour en savoir plus." : "Tu peux de nouveau gérer tes projets." });
  }
  await log(env, { uid: auth.uid, action: "admin.user", message: `Utilisateur ${uid} modifié.` });
  return { ok: true };
}

export async function listAllProjects(env, auth) {
  founderOnly(auth);
  const { results } = await env.DB.prepare(
    "SELECT p.id,p.slug,p.name,p.status,p.suspended_reason AS suspendedReason,p.deployed_bytes AS deployedBytes,p.draft_bytes AS draftBytes,p.active_deployment_id IS NOT NULL AS live,p.visit_limit_override AS visitLimitOverride,p.storage_mb_override AS storageMbOverride,u.email,u.name AS owner,p.uid, COALESCE(v.count,0) AS visits FROM projects p LEFT JOIN users u ON u.uid=p.uid LEFT JOIN visits v ON v.project_id=p.id AND v.month=? ORDER BY visits DESC, p.updated_at DESC LIMIT 500",
  ).bind(monthKey()).all();
  return results;
}

export async function updateProjectAdmin(env, auth, id, body) {
  founderOnly(auth);
  const project = await env.DB.prepare("SELECT * FROM projects WHERE id=?").bind(id).first();
  if (!project) throw new ApiError(404, "Projet introuvable.", "NOT_FOUND");
  if (body.status === "suspended" || body.status === "active") {
    const reason = body.status === "suspended" ? String(body.reason || "Non-respect des règles MSDN").slice(0, 200) : null;
    await env.DB.prepare("UPDATE projects SET status=?, suspended_reason=? WHERE id=?").bind(body.status, reason, id).run();
    await log(env, { projectId: id, uid: auth.uid, level: "warn", action: `admin.${body.status}`, message: reason || "Projet réactivé." });
    await notify(env, project.uid, { type: "project_changed", title: body.status === "suspended" ? "Application suspendue" : "Application réactivée", message: body.status === "suspended" ? `« ${project.name} » a été suspendue : ${reason}.` : `« ${project.name} » est de nouveau en ligne.`, projectId: id });
  }
  for (const [field, column, max] of [["visitLimitOverride", "visit_limit_override", 100_000_000], ["storageMbOverride", "storage_mb_override", 500]]) {
    if (body[field] === undefined) continue;
    const v = body[field] === null || body[field] === "" ? null : Number(body[field]);
    if (v !== null && (!Number.isInteger(v) || v < 0 || v > max)) throw new ApiError(400, "Quota invalide.", "BAD_SETTING");
    await env.DB.prepare(`UPDATE projects SET ${column}=? WHERE id=?`).bind(v, id).run();
    await env.DB.prepare("UPDATE visits SET alerted_80=0, alerted_100=0 WHERE project_id=? AND month=?").bind(id, monthKey()).run();
    await log(env, { projectId: id, uid: auth.uid, action: "admin.quota", message: `${field} = ${v ?? "offre"}` });
    await notify(env, project.uid, { type: "quota_changed", title: "Quota ajusté", message: `MSDN Founder a ajusté les limites de « ${project.name} ».`, projectId: id });
  }
  return { ok: true };
}

export async function adminLogs(env, auth, level) {
  founderOnly(auth);
  const sql = level === "error"
    ? "SELECT project_id AS projectId,uid,level,action,message,created_at AS createdAt FROM logs WHERE level IN ('error','warn') ORDER BY id DESC LIMIT 200"
    : "SELECT project_id AS projectId,uid,level,action,message,created_at AS createdAt FROM logs ORDER BY id DESC LIMIT 200";
  const { results } = await env.DB.prepare(sql).all();
  return results;
}

export async function updateSettings(env, auth, body) {
  founderOnly(auth);
  const settings = await saveSettings(env, body);
  await log(env, { uid: auth.uid, action: "admin.settings", message: `Réglages modifiés : ${Object.keys(body).join(", ").slice(0, 300)}` });
  return settings;
}
