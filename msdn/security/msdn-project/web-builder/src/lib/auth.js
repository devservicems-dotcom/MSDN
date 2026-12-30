// Authentification avec les comptes MSDN (Firebase) et jetons d'agents IA.
import { ApiError, fromB64url, sha256Hex } from "./util.js";

const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let jwksCache = { at: 0, keys: [] };

async function jwks(force = false) {
  if (!force && jwksCache.keys.length && Date.now() - jwksCache.at < 3_600_000) return jwksCache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new ApiError(503, "Service de connexion MSDN momentanément indisponible.", "AUTH_UNAVAILABLE");
  const body = await res.json();
  jwksCache = { at: Date.now(), keys: body.keys || [] };
  return jwksCache.keys;
}

export async function verifyFirebaseToken(token, env) {
  const invalid = () => new ApiError(401, "Session expirée. Reconnecte-toi à ton compte MSDN.", "AUTH_INVALID");
  const parts = String(token).split(".");
  if (parts.length !== 3) throw invalid();
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(fromB64url(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(fromB64url(parts[1])));
  } catch {
    throw invalid();
  }
  const project = env.FIREBASE_PROJECT_ID || "ms-digital-network";
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== "RS256" || payload.aud !== project || payload.iss !== `https://securetoken.google.com/${project}` ||
      !payload.sub || payload.sub.length > 128 || Number(payload.exp) <= now || Number(payload.iat) > now + 300) throw invalid();
  let jwk = (await jwks()).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await jwks(true)).find((k) => k.kid === header.kid);
  if (!jwk) throw invalid();
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, fromB64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw invalid();
  return {
    uid: String(payload.sub),
    email: String(payload.email || ""),
    emailVerified: payload.email_verified === true,
    name: String(payload.name || ""),
  };
}

/** Lit l'offre dans le profil MSDN avec le jeton du membre (les règles Firebase autorisent son propre profil). */
async function fetchMemberProfile(env, uid, idToken) {
  const base = String(env.FIREBASE_DATABASE_URL || "https://ms-digital-network-default-rtdb.firebaseio.com").replace(/\/+$/, "");
  const res = await fetch(`${base}/msdn/v3/users/${encodeURIComponent(uid)}.json?auth=${encodeURIComponent(idToken)}`);
  if (!res.ok) return null;
  return (await res.json()) || {};
}

export function planFromProfile(profile) {
  const active = String(profile?.planStatus || "").toLowerCase() === "active";
  const raw = String(profile?.planId || profile?.planName || "").toLowerCase();
  return { plan: active && raw.includes("vip") ? "vip" : "starter", passActive: active && (raw.includes("vip") || raw.includes("starter")) };
}

async function syncUser(env, identity, idToken) {
  const now = Date.now();
  let user = await env.DB.prepare("SELECT * FROM users WHERE uid=?").bind(identity.uid).first();
  if (!user) {
    await env.DB.prepare("INSERT OR IGNORE INTO users(uid,email,name,created_at) VALUES(?,?,?,?)")
      .bind(identity.uid, identity.email, identity.name, now).run();
    user = await env.DB.prepare("SELECT * FROM users WHERE uid=?").bind(identity.uid).first();
  }
  if (now - Number(user.plan_checked_at || 0) > 10 * 60_000) {
    const profile = await fetchMemberProfile(env, identity.uid, idToken).catch(() => null);
    if (profile) {
      if (profile.banned === true) throw new ApiError(403, "Ce compte MSDN est suspendu. Contacte le support.", "BANNED");
      const { plan, passActive } = planFromProfile(profile);
      const name = String(profile.name || identity.name || "").slice(0, 80);
      await env.DB.prepare("UPDATE users SET plan=?, pass_active=?, plan_checked_at=?, email=?, name=? WHERE uid=?")
        .bind(plan, passActive ? 1 : 0, now, identity.email, name, identity.uid).run();
      user = { ...user, plan, pass_active: passActive ? 1 : 0, plan_checked_at: now, email: identity.email, name };
    }
  }
  return user;
}

export function isFounder(env, uid) {
  const founders = [env.FOUNDER_UID || "8hq8VLvE3VXVPNANM6kyuWmw4k43", ...String(env.ADMIN_UIDS || "").split(",")]
    .map((s) => String(s).trim()).filter(Boolean);
  return founders.includes(uid);
}

export const ALL_SCOPES = ["read", "write", "deploy", "domains", "secrets"];

function bearer(request) {
  const h = request.headers.get("authorization") || "";
  if (h.startsWith("Bearer ")) return h.slice(7).trim();
  return (request.headers.get("x-api-key") || "").trim();
}

export async function authenticate(request, env) {
  const token = bearer(request);
  if (!token) throw new ApiError(401, "Connecte-toi avec ton compte MSDN.", "AUTH_REQUIRED");
  if (token.startsWith("msdnwb_")) {
    const hash = await sha256Hex(token);
    const row = await env.DB.prepare("SELECT * FROM tokens WHERE hash=?").bind(hash).first();
    const now = Date.now();
    if (!row || row.revoked_at || (row.expires_at && row.expires_at < now)) throw new ApiError(401, "Jeton d’agent invalide, expiré ou révoqué.", "TOKEN_INVALID");
    const user = await env.DB.prepare("SELECT * FROM users WHERE uid=?").bind(row.uid).first();
    if (!user) throw new ApiError(401, "Compte introuvable.", "TOKEN_INVALID");
    if (user.suspended) throw new ApiError(403, "Ce compte est suspendu.", "SUSPENDED");
    // Sans connexion depuis 7 jours, l'offre VIP n'est plus supposée active.
    if (!user.plan_override && now - Number(user.plan_checked_at || 0) > 7 * 86_400_000) user.plan = "starter";
    if (now - Number(row.last_used_at || 0) > 3_600_000) await env.DB.prepare("UPDATE tokens SET last_used_at=? WHERE id=?").bind(now, row.id).run();
    return { uid: row.uid, user, via: "token", scopes: row.scopes.split(" "), emailVerified: true, isFounder: false, tokenId: row.id };
  }
  const identity = await verifyFirebaseToken(token, env);
  const user = await syncUser(env, identity, token);
  if (user.suspended) throw new ApiError(403, "Ton accès à MSDN WEB BUILDER est suspendu. Contacte le support.", "SUSPENDED");
  return { uid: identity.uid, user, via: "firebase", scopes: ALL_SCOPES, emailVerified: identity.emailVerified, isFounder: isFounder(env, identity.uid) };
}

export function requireScope(auth, scope) {
  if (!auth.scopes.includes(scope)) throw new ApiError(403, `Ce jeton n’a pas l’autorisation « ${scope} ».`, "SCOPE");
}

export function requireVerified(auth) {
  if (!auth.emailVerified) throw new ApiError(403, "Vérifie d’abord l’adresse e-mail de ton compte MSDN.", "EMAIL_NOT_VERIFIED");
}
