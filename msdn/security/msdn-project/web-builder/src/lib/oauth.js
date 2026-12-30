// OAuth 2.1 (PKCE S256 + enregistrement dynamique) pour connecter Claude et d'autres agents
// avec le compte MSDN, sans copier de jeton.
import { verifyFirebaseToken } from "./auth.js";
import { issueToken } from "./account.js";
import { ApiError, b64url, json, randomId, readJson, sha256Hex, utf8 } from "./util.js";

const validRedirect = (u) => {
  try {
    const url = new URL(u);
    return !url.hash && (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)));
  } catch {
    return false;
  }
};

export function resourceMetadata(origin) {
  return { resource: `${origin}/builder/mcp`, authorization_servers: [`${origin}/builder`], bearer_methods_supported: ["header"], scopes_supported: ["read", "write", "deploy", "domains", "secrets"], resource_name: "MSDN WEB BUILDER" };
}

export function serverMetadata(origin) {
  return {
    issuer: `${origin}/builder`,
    authorization_endpoint: `${origin}/builder/oauth/authorize`,
    token_endpoint: `${origin}/builder/api/oauth/token`,
    registration_endpoint: `${origin}/builder/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["read", "write", "deploy", "domains", "secrets"],
  };
}

export async function register(request, env) {
  const body = await readJson(request, 10_000);
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.slice(0, 5) : [];
  if (!uris.length || !uris.every(validRedirect)) return json({ error: "invalid_redirect_uri" }, 400);
  // Protection de la base : les enregistrements jamais utilisés sont purgés au fil de l'eau.
  await env.DB.prepare("DELETE FROM oauth_clients WHERE created_at<? AND client_id NOT IN (SELECT client_id FROM tokens WHERE client_id IS NOT NULL)").bind(Date.now() - 7 * 86_400_000).run();
  const clientId = `wbc_${randomId(16)}`;
  const name = String(body.client_name || "Agent IA").slice(0, 60);
  await env.DB.prepare("INSERT INTO oauth_clients(client_id,name,redirect_uris,created_at) VALUES(?,?,?,?)").bind(clientId, name, JSON.stringify(uris), Date.now()).run();
  return json({ client_id: clientId, client_name: name, redirect_uris: uris, grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none" }, 201);
}

async function client(env, clientId, redirectUri) {
  const row = await env.DB.prepare("SELECT * FROM oauth_clients WHERE client_id=?").bind(String(clientId || "")).first();
  if (!row || !JSON.parse(row.redirect_uris).includes(redirectUri)) throw new ApiError(400, "Application inconnue ou adresse de retour non autorisée.", "BAD_CLIENT");
  return row;
}

export async function clientInfo(request, env) {
  const url = new URL(request.url);
  const row = await client(env, url.searchParams.get("client_id"), url.searchParams.get("redirect_uri"));
  return json({ name: row.name, redirectHost: new URL(url.searchParams.get("redirect_uri")).host });
}

export async function approve(request, env) {
  const header = request.headers.get("authorization") || "";
  const identity = await verifyFirebaseToken(header.replace(/^Bearer\s+/i, ""), env);
  if (!identity.emailVerified) throw new ApiError(403, "Vérifie d’abord ton adresse e-mail.", "EMAIL_NOT_VERIFIED");
  const body = await readJson(request, 10_000);
  const row = await client(env, body.clientId, body.redirectUri);
  if (body.codeChallengeMethod !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(String(body.codeChallenge || ""))) {
    throw new ApiError(400, "Demande d’autorisation incomplète (PKCE requis).", "BAD_PKCE");
  }
  const scopes = String((body.scopes || []).join(" ")) || "read write deploy";
  const code = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare("INSERT OR IGNORE INTO users(uid,email,name,created_at) VALUES(?,?,?,?)").bind(identity.uid, identity.email, identity.name, Date.now()).run();
  await env.DB.prepare("INSERT INTO oauth_codes(code_hash,client_id,uid,redirect_uri,code_challenge,scopes,expires_at) VALUES(?,?,?,?,?,?,?)")
    .bind(await sha256Hex(code), row.client_id, identity.uid, body.redirectUri, body.codeChallenge, scopes, Date.now() + 5 * 60_000).run();
  const target = new URL(body.redirectUri);
  target.searchParams.set("code", code);
  if (body.state) target.searchParams.set("state", String(body.state));
  return json({ redirect: target.href });
}

export async function token(request, env) {
  const type = request.headers.get("content-type") || "";
  const params = type.includes("json") ? await readJson(request, 10_000) : Object.fromEntries(new URLSearchParams(await request.text()));
  const fail = (error) => json({ error }, 400);
  if (params.grant_type !== "authorization_code") return fail("unsupported_grant_type");
  const hash = await sha256Hex(String(params.code || ""));
  const row = await env.DB.prepare("SELECT * FROM oauth_codes WHERE code_hash=?").bind(hash).first();
  await env.DB.prepare("DELETE FROM oauth_codes WHERE code_hash=? OR expires_at<?").bind(hash, Date.now()).run();
  if (!row || row.expires_at < Date.now() || row.client_id !== params.client_id || row.redirect_uri !== params.redirect_uri) return fail("invalid_grant");
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(String(params.code_verifier || "")))));
  if (challenge !== row.code_challenge) return fail("invalid_grant");
  const agent = await env.DB.prepare("SELECT name FROM oauth_clients WHERE client_id=?").bind(row.client_id).first();
  const issued = await issueToken(env, row.uid, { name: agent?.name || "Agent IA", scopes: row.scopes.split(" "), days: 90, clientId: row.client_id });
  return json({ access_token: issued.token, token_type: "Bearer", expires_in: Math.floor((issued.expiresAt - Date.now()) / 1000), scope: issued.scopes.join(" ") });
}
