import { getCloudflareEnv } from "./env.server";
import {
  FIREBASE_JWKS_URL,
  TokenError,
  verifyFirebaseIdToken,
  type Jwk,
} from "../core/firebase-token";

const enc = new TextEncoder();
const COOKIE = "msas_session";
const SESSION_DAYS = 30;

function randomHex(bytes = 32): string {
  const v = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(v, (x) => x.toString(16).padStart(2, "0")).join("");
}
async function digest(value: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", enc.encode(value));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
}
function getCookie(request: Request, name: string): string | null {
  const raw = request.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=") || null;
  }
  return null;
}
function cookie(token: string, maxAge: number): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
export interface SessionUser {
  id: string;
  email: string;
  display_name: string;
  isAdmin: boolean;
}

export async function getSessionUser(request: Request): Promise<SessionUser | null> {
  const token = getCookie(request, COOKIE);
  if (!token) return null;
  const env = getCloudflareEnv();
  const tokenHash = await digest(token);
  const row = await env.DB.prepare(
    `SELECT u.id,u.email,u.display_name,
    EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='admin') AS is_admin
    FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND datetime(s.expires_at)>datetime('now') LIMIT 1`,
  )
    .bind(tokenHash)
    .first<any>();
  if (!row) return null;
  return {
    id: String(row.id),
    email: String(row.email),
    display_name: String(row.display_name ?? ""),
    isAdmin: !!row.is_admin,
  };
}

async function createSession(userId: string): Promise<string> {
  const env = getCloudflareEnv();
  const token = randomHex(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)")
    .bind(crypto.randomUUID(), userId, await digest(token), expires)
    .run();
  return token;
}

export async function handleAuth(request: Request): Promise<Response> {
  const env = getCloudflareEnv();
  if (request.method === "GET") {
    const user = await getSessionUser(request);
    return Response.json({ user });
  }
  const body = (await request.json().catch(() => null)) as Record<string, any> | null;
  const action = String(body?.["action"] ?? "");
  if (!body || !action) return Response.json({ error: "Requête invalide." }, { status: 400 });
  if (action === "signout") {
    const token = getCookie(request, COOKIE);
    if (token)
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?")
        .bind(await digest(token))
        .run();
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "content-type": "application/json", "set-cookie": cookie("", 0) },
    });
  }
  if (["signup", "signin", "forgot", "reset", "password"].includes(action)) {
    return Response.json(
      {
        error:
          "La connexion locale par mot de passe est désactivée. Utilisez votre compte MS DIGITAL NETWORK.",
      },
      { status: 410 },
    );
  }
  if (action === "msdn") {
    const idToken = String(body["idToken"] ?? "");
    if (idToken.length < 100 || idToken.length > 5000)
      return Response.json({ error: "Jeton MSDN invalide." }, { status: 400 });
    const projectId = env.MSDN_FIREBASE_PROJECT_ID || "ms-digital-network";
    if (!env.MSDN_FIREBASE_WEB_API_KEY)
      return Response.json({ error: "Connexion MSDN non configurée." }, { status: 503 });
    try {
      const res = await fetch(FIREBASE_JWKS_URL, { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error("Clés MSDN indisponibles.");
      const jwks = (await res.json()) as { keys?: Jwk[] };
      const identity = await verifyFirebaseIdToken(idToken, {
        projectId,
        getJwks: async () => jwks.keys ?? [],
      });
      if (!identity.email || !identity.emailVerified)
        return Response.json({ error: "Votre e-mail MSDN doit être vérifié." }, { status: 403 });

      const link = await env.DB.prepare("SELECT user_id FROM msdn_links WHERE firebase_uid=?")
        .bind(identity.uid)
        .first<any>();
      let userId = link?.user_id as string | undefined;
      if (!userId) {
        const email = identity.email.toLowerCase();
        const existing = await env.DB.prepare("SELECT id FROM users WHERE lower(email)=? LIMIT 1")
          .bind(email)
          .first<any>();
        if (existing) {
          userId = String(existing.id);
          const userLink = await env.DB.prepare(
            "SELECT firebase_uid FROM msdn_links WHERE user_id=? LIMIT 1",
          )
            .bind(userId)
            .first<any>();
          if (userLink && userLink.firebase_uid !== identity.uid) {
            return Response.json(
              { error: "Un autre compte MS DIGITAL NETWORK est déjà associé à ce profil." },
              { status: 409 },
            );
          }
          if (!userLink) {
            await env.DB.prepare("INSERT INTO msdn_links(user_id,firebase_uid,email) VALUES(?,?,?)")
              .bind(userId, identity.uid, email)
              .run();
          }
        } else {
          userId = crypto.randomUUID();
          const name = email.split("@")[0] || "Membre";
          const batch = [
            env.DB.prepare(
              "INSERT INTO users(id,email,password_hash,display_name,email_verified,auth_provider) VALUES(?,?,NULL,?,1,'msdn')",
            ).bind(userId, email, name),
            env.DB.prepare("INSERT INTO profiles(id,email,display_name) VALUES(?,?,?)").bind(
              userId,
              email,
              name,
            ),
            env.DB.prepare(
              "INSERT INTO user_settings(user_id,free_only,spend_cap_usd) VALUES(?,1,0)",
            ).bind(userId),
            env.DB.prepare(
              "INSERT INTO subscriptions(user_id,plan_id,status) VALUES(?,'free','active')",
            ).bind(userId),
            env.DB.prepare("INSERT INTO user_roles(id,user_id,role) VALUES(?,?,'user')").bind(
              crypto.randomUUID(),
              userId,
            ),
            env.DB.prepare("INSERT INTO msdn_links(user_id,firebase_uid,email) VALUES(?,?,?)").bind(
              userId,
              identity.uid,
              email,
            ),
          ];
          batch.push(
            env.DB.prepare(
              "INSERT INTO user_roles(id,user_id,role) SELECT ?,?,'admin' WHERE NOT EXISTS (SELECT 1 FROM user_roles WHERE role='admin')",
            ).bind(crypto.randomUUID(), userId),
          );
          await env.DB.batch(batch);
        }
      }
      const token = await createSession(userId);
      return new Response(JSON.stringify({ ok: true }), {
        headers: {
          "content-type": "application/json",
          "set-cookie": cookie(token, SESSION_DAYS * 86400),
        },
      });
    } catch (e) {
      console.error("MSDN login failed", e instanceof Error ? e.message : "unknown");
      return Response.json(
        { error: e instanceof TokenError ? e.message : "Connexion MSDN impossible." },
        { status: 401 },
      );
    }
  }
  return Response.json({ error: "Action inconnue." }, { status: 400 });
}

export function clearSessionCookie(): string {
  return cookie("", 0);
}
