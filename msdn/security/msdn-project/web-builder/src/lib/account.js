// Notifications et jetons d'agents IA du compte connecté.
import { ALL_SCOPES, requireVerified } from "./auth.js";
import { getSettings, log, notify } from "./store.js";
import { ApiError, b64url, randomId, sha256Hex } from "./util.js";

export async function listNotifications(env, auth) {
  const { results } = await env.DB.prepare("SELECT id,type,title,message,project_id AS projectId,created_at AS createdAt,read_at AS readAt FROM notifications WHERE uid=? ORDER BY created_at DESC LIMIT 100").bind(auth.uid).all();
  return results;
}

export async function markRead(env, auth, id) {
  if (id) await env.DB.prepare("UPDATE notifications SET read_at=? WHERE uid=? AND id=? AND read_at IS NULL").bind(Date.now(), auth.uid, id).run();
  else await env.DB.prepare("UPDATE notifications SET read_at=? WHERE uid=? AND read_at IS NULL").bind(Date.now(), auth.uid).run();
  return { ok: true };
}

export async function listTokens(env, auth) {
  const { results } = await env.DB.prepare("SELECT id,name,scopes,created_at AS createdAt,expires_at AS expiresAt,last_used_at AS lastUsedAt FROM tokens WHERE uid=? AND revoked_at IS NULL ORDER BY created_at DESC").bind(auth.uid).all();
  return results.map((t) => ({ ...t, scopes: t.scopes.split(" ") }));
}

export async function issueToken(env, uid, { name, scopes, days = 90, clientId = null }) {
  const settings = await getSettings(env);
  if (!settings.mcp_enabled) throw new ApiError(403, "Le connecteur d’agents IA est désactivé par l’administrateur.", "MCP_DISABLED");
  const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM tokens WHERE uid=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?)").bind(uid, Date.now()).first();
  if (active.n >= settings.mcp_tokens_max) throw new ApiError(409, `Maximum ${settings.mcp_tokens_max} connexions actives. Révoque une ancienne connexion.`, "TOKEN_LIMIT");
  const wanted = (Array.isArray(scopes) ? scopes : ["read", "write", "deploy"]).filter((s) => ALL_SCOPES.includes(s));
  if (!wanted.length) throw new ApiError(400, "Choisis au moins une autorisation.", "NO_SCOPE");
  if (!wanted.includes("read")) wanted.unshift("read");
  const secret = `msdnwb_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
  const id = randomId();
  const expires = Date.now() + Math.min(365, Math.max(1, Number(days) || 90)) * 86_400_000;
  await env.DB.prepare("INSERT INTO tokens(id,uid,name,hash,scopes,client_id,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)")
    .bind(id, uid, String(name || "Agent IA").slice(0, 60), await sha256Hex(secret), wanted.join(" "), clientId, Date.now(), expires).run();
  await log(env, { uid, action: "mcp.token.create", message: `Connexion « ${String(name || "Agent IA").slice(0, 60)} » créée (${wanted.join(", ")}).` });
  await notify(env, uid, { type: "security", title: "Nouvel agent IA connecté", message: `« ${String(name || "Agent IA").slice(0, 40)} » peut maintenant : ${wanted.join(", ")}. Révoque-le si ce n’est pas toi.` });
  return { id, token: secret, scopes: wanted, expiresAt: expires };
}

export async function createToken(env, auth, body) {
  if (auth.via !== "firebase") throw new ApiError(403, "Les jetons se créent depuis ton compte, pas depuis un agent.", "FORBIDDEN");
  requireVerified(auth);
  return issueToken(env, auth.uid, body);
}

export async function revokeToken(env, auth, id) {
  if (auth.via !== "firebase") throw new ApiError(403, "Action réservée au propriétaire du compte.", "FORBIDDEN");
  await env.DB.prepare("UPDATE tokens SET revoked_at=? WHERE id=? AND uid=?").bind(Date.now(), id, auth.uid).run();
  await log(env, { uid: auth.uid, action: "mcp.token.revoke", message: "Connexion d’agent révoquée." });
  return { ok: true };
}
