// Réglages, offres, quotas, journaux et notifications.
import { ApiError, randomId } from "./util.js";

export const DEFAULT_SETTINGS = {
  storage_mb_starter: 50,
  storage_mb_vip: 70,
  visits_starter: 5000,
  visits_vip: 20000,
  projects_starter: 3,
  projects_vip: 10,
  deploys_per_day: 30,
  max_files: 400,
  require_pass: 0,
  mcp_enabled: 1,
  mcp_tokens_max: 5,
};

export async function getSettings(env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings").all();
  const out = { ...DEFAULT_SETTINGS };
  for (const row of results || []) if (row.key in DEFAULT_SETTINGS) out[row.key] = Number(row.value);
  return out;
}

export async function saveSettings(env, patch) {
  const statements = [];
  for (const [key, value] of Object.entries(patch || {})) {
    if (!(key in DEFAULT_SETTINGS)) continue;
    const n = Number(value);
    const max = key.startsWith("storage_") ? 500 : key.startsWith("visits_") ? 100_000_000 : key === "max_files" ? 900 : 10_000;
    if (!Number.isInteger(n) || n < 0 || n > max) throw new ApiError(400, `Valeur invalide pour ${key}.`, "BAD_SETTING");
    statements.push(env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key, String(n)));
  }
  if (statements.length) await env.DB.batch(statements);
  return getSettings(env);
}

export const planOf = (user) => (user.plan_override || user.plan) === "vip" ? "vip" : "starter";

export function limitsFor(user, settings, project = null) {
  const plan = planOf(user);
  return {
    plan,
    storageBytes: (project?.storage_mb_override ?? settings[`storage_mb_${plan}`]) * 1024 * 1024,
    visitsPerMonth: project?.visit_limit_override ?? settings[`visits_${plan}`],
    maxProjects: settings[`projects_${plan}`],
    deploysPerDay: settings.deploys_per_day,
    maxFiles: settings.max_files,
  };
}

export async function log(env, { projectId = null, uid = null, level = "info", action, message }) {
  await env.DB.prepare("INSERT INTO logs(project_id,uid,level,action,message,created_at) VALUES(?,?,?,?,?,?)")
    .bind(projectId, uid, level, String(action).slice(0, 60), String(message).slice(0, 500), Date.now())
    .run();
}

/**
 * Notification dans MSDN WEB BUILDER, puis relais vers MSDN Membres (cloche, push et e-mail)
 * quand la liaison MEMBER et MSDN_WORKER_INTERNAL_TOKEN sont configurées.
 */
export async function notify(env, uid, { type, title, message, projectId = null, eventId = "" }) {
  // Une seule notification par événement : avertissements répétés = 1 par jour, textes identiques = 1 par 10 minutes.
  const daily = type === "quota_warning" || type === "config_problem" ? 1 : 0;
  const same = await env.DB.prepare("SELECT id FROM notifications WHERE uid=? AND type=? AND title=? AND IFNULL(project_id,'')=? AND (?=1 OR message=?) AND created_at>? LIMIT 1")
    .bind(uid, type, title.slice(0, 120), projectId || "", daily, message.slice(0, 400), Date.now() - (daily ? 86_400_000 : 600_000)).first();
  if (same) return same.id;
  const id = randomId();
  await env.DB.prepare("INSERT INTO notifications(id,uid,type,title,message,project_id,created_at) VALUES(?,?,?,?,?,?,?)")
    .bind(id, uid, type, title.slice(0, 120), message.slice(0, 400), projectId, Date.now())
    .run();
  const secret = String(env.MSDN_WORKER_INTERNAL_TOKEN || "");
  if (env.MEMBER && secret.length >= 32) {
    try {
      await env.MEMBER.fetch(new Request("https://member-internal/fn/notification-event", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify({ app: "MSDN Web Builder", uid, title, message, eventId: eventId || `builder:${id}`, email: !(type === "project_created" || type === "deploy_success" || title === "Projet supprimé") }),
      }));
    } catch (error) {
      console.warn("member notification unavailable", String(error?.message || error).slice(0, 100));
    }
  }
  return id;
}
