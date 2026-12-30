import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { FOUNDER_UID } from "./_totp.js";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const REDIRECT_URI = "https://msdn-membres.msdigitalnetwork.workers.dev/fn/gmail-oauth/callback";
const TOKEN_PATH = "msdn/v3/private/mail/google";
const STATE_PATH = "msdn/v3/private/mail/oauthStates";
const OFFICIAL_EMAIL = "msdigitalnetworkofficiel@gmail.com";
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const SCOPE = `openid email ${GMAIL_SCOPE}`;
// Demandé seulement si le Fondateur active la réponse aux e-mails reçus (MSDN MAIL CENTER).
const READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
// Format public d'un identifiant de client Web Google : « <numéros>-<identifiant>.apps.googleusercontent.com ».
const CLIENT_ID_PATTERN = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i;
const CLIENT_SECRET_PATTERN = /^[A-Za-z0-9_-]{16,}$/;

const CONFIG_MESSAGES = {
  GOOGLE_OAUTH_CLIENT_ID_MISSING: "GOOGLE_OAUTH_CLIENT_ID est absent du Worker Membres.",
  GOOGLE_OAUTH_CLIENT_ID_INVALID: "GOOGLE_OAUTH_CLIENT_ID n'a pas le format d'un identifiant Google (« …apps.googleusercontent.com »). Recopie la valeur exacte du client OAuth Web, sans espace ni guillemet.",
  GOOGLE_OAUTH_CLIENT_SECRET_MISSING: "GOOGLE_OAUTH_CLIENT_SECRET est absent du Worker Membres.",
  GOOGLE_OAUTH_CLIENT_SECRET_INVALID: "GOOGLE_OAUTH_CLIENT_SECRET contient des caractères non valides (espace, guillemet ou saut de ligne). Recopie uniquement la valeur du secret.",
  GMAIL_TOKEN_ENCRYPTION_KEY_MISSING: "GMAIL_TOKEN_ENCRYPTION_KEY est absent du Worker Membres.",
  GMAIL_TOKEN_ENCRYPTION_KEY_INVALID: "GMAIL_TOKEN_ENCRYPTION_KEY doit contenir 64 caractères hexadécimaux ou 32 octets en base64.",
  FIREBASE_SERVICE_ACCOUNT_JSON_MISSING: "FIREBASE_SERVICE_ACCOUNT_JSON est absent du Worker Membres.",
  FIREBASE_DATABASE_URL_MISSING: "FIREBASE_DATABASE_URL est absent du Worker Membres."
};

function response(body, status = 200, type = "application/json; charset=utf-8") {
  return new Response(body, { status, headers: { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
function html(title, message, status = 400) {
  const safe = String(message).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  return response(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="margin:0;background:#f3f6fb;font:16px Arial,sans-serif;color:#15233b"><main style="max-width:520px;margin:12vh auto;padding:28px;background:white;border-radius:18px;box-shadow:0 8px 32px #15233b18"><h1 style="font-size:22px">${title}</h1><p>${safe}</p><p style="color:#66758c">MS DIGITAL NETWORK</p></main></body></html>`, status, "text/html; charset=utf-8");
}
function jsonError(message, status) {
  return response(JSON.stringify({ ok: false, message }), status);
}

// Nettoie une valeur d'environnement : espaces et guillemets d'enveloppe enlevés, rien d'autre modifié.
function cleanEnv(raw) {
  let value = String(raw ?? "").trim();
  if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) value = value.slice(1, -1).trim();
  return value;
}
function requiredEnv(name) {
  const value = cleanEnv(process.env[name]);
  if (!value) throw new Error(`${name}_MISSING`);
  return value;
}
// Lit et valide le client OAuth. Les messages n'incluent jamais la valeur.
function googleConfig() {
  const clientId = requiredEnv("GOOGLE_OAUTH_CLIENT_ID");
  const clientSecret = requiredEnv("GOOGLE_OAUTH_CLIENT_SECRET");
  if (/\s/.test(clientId) || !CLIENT_ID_PATTERN.test(clientId)) throw new Error("GOOGLE_OAUTH_CLIENT_ID_INVALID");
  if (/\s/.test(clientSecret) || !CLIENT_SECRET_PATTERN.test(clientSecret)) throw new Error("GOOGLE_OAUTH_CLIENT_SECRET_INVALID");
  return { clientId, clientSecret };
}
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = requiredEnv("FIREBASE_SERVICE_ACCOUNT_JSON");
  const databaseURL = requiredEnv("FIREBASE_DATABASE_URL");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
function b64url(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function fromB64url(value) {
  const s = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(s + "=".repeat((4 - s.length % 4) % 4), "base64");
}
async function hmac(value, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}
async function signState(payload, secret) {
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  return `${body}.${b64url(await hmac(body, secret))}`;
}
async function verifyState(token, secret) {
  const [body, signature, ...extra] = String(token || "").split(".");
  if (!body || !signature || extra.length) return null;
  const actual = fromB64url(signature);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  if (!await crypto.subtle.verify("HMAC", key, actual, new TextEncoder().encode(body))) return null;
  let data; try { data = JSON.parse(fromB64url(body).toString("utf8")); } catch { return null; }
  const now = Math.floor(Date.now() / 1000);
  if (data.exp < now || data.iat > now + 30 || data.uid !== FOUNDER_UID || !/^[a-f0-9]{32}$/.test(data.nonce || "")) return null;
  return data;
}
function encryptionKey() {
  const raw = requiredEnv("GMAIL_TOKEN_ENCRYPTION_KEY");
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  const b = Buffer.from(raw, "base64");
  if (b.length !== 32) throw new Error("GMAIL_TOKEN_ENCRYPTION_KEY_INVALID");
  return b;
}
function decryptToken(box) {
  if (!box || box.v !== 1 || typeof box.iv !== "string" || typeof box.tag !== "string" || typeof box.data !== "string") throw new Error("GMAIL_TOKEN_INVALID");
  const iv = Buffer.from(box.iv, "base64"), tag = Buffer.from(box.tag, "base64");
  if (iv.length !== 12 || tag.length !== 16) throw new Error("GMAIL_TOKEN_INVALID");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(box.data, "base64")), decipher.final()]).toString("utf8");
}
function encryptToken(value) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { v: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64"), updatedAt: Date.now() };
}
async function revokeGoogleToken(token) {
  try {
    const response = await fetch(GOOGLE_REVOKE_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }), signal: AbortSignal.timeout(12000) });
    return response.ok || response.status === 400;
  } catch { return false; }
}
// Google renvoie « invalid_client » avec une description qui distingue l'identifiant du secret.
function invalidClientMessage(description) {
  const d = String(description || "").toLowerCase();
  if (d.includes("not found")) return "Google ne reconnaît pas GOOGLE_OAUTH_CLIENT_ID : cet identifiant ne correspond à aucun client OAuth. Vérifie qu'il est copié depuis le client Web du bon projet Google Cloud.";
  return "Google refuse GOOGLE_OAUTH_CLIENT_SECRET pour cet identifiant : le secret est ancien ou ne correspond pas au client. Régénère le secret du client Web, puis mets à jour msdn-membres et msdn-fondateur avec la même paire.";
}
function tokenErrorMessage(code, description) {
  if (code === "invalid_client") return invalidClientMessage(description);
  const map = {
    invalid_grant: "Le code Google a expiré ou a déjà été utilisé. Recommence la connexion depuis l'espace Fondateur.",
    redirect_uri_mismatch: "L'adresse de retour n'est pas autorisée dans Google Cloud (URI de redirection). Ajoute exactement l'URL de callback de msdn-membres.",
    access_denied: "Google n'a pas accordé l'autorisation. Recommence et accepte l'envoi d'e-mails Gmail."
  };
  return map[code] || "Google a refusé l'échange de l'autorisation. Recommence depuis l'espace Fondateur.";
}

async function handleCallback(url, db) {
  if (url.searchParams.has("error")) return html("Connexion Google non terminée", "Google n'a pas accordé l'autorisation. Tu peux fermer cette page.");
  const code = url.searchParams.get("code"), state = url.searchParams.get("state");
  if (!code || !state) return html("Autorisation invalide", "Le code de retour ou l'état de sécurité est manquant.");
  const { clientId, clientSecret } = googleConfig();
  const payload = await verifyState(state, clientSecret);
  if (!payload) return html("Autorisation expirée", "Recommence la connexion Google depuis l'espace Fondateur.");
  const stateRef = db.ref(`${STATE_PATH}/${payload.nonce}`);
  const claim = await stateRef.transaction(current => current === null ? { usedAt: Date.now(), uid: payload.uid } : undefined);
  if (!claim.committed) return html("Lien déjà utilisé", "Cette autorisation a déjà été consommée. Recommence depuis l'espace Fondateur.");

  const tokenResponse = await fetch(GOOGLE_TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: REDIRECT_URI, grant_type: "authorization_code" }) });
  const tokens = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !tokens.access_token) {
    // Journal : code et description Google uniquement (jamais l'identifiant ni le secret).
    console.error("gmail oauth token exchange", tokenResponse.status, String(tokens.error || "").slice(0, 40), String(tokens.error_description || "").slice(0, 80));
    return html("Autorisation non finalisée", tokenErrorMessage(tokens.error, tokens.error_description));
  }
  if (!tokens.refresh_token) {
    await revokeGoogleToken(tokens.access_token);
    return html("Autorisation non finalisée", "Google n'a pas fourni de jeton de renouvellement. Retire l'accès de MSDN dans ton compte Google (myaccount.google.com/permissions) puis recommence.");
  }
  if (!String(tokens.scope || "").split(/\s+/).includes(GMAIL_SCOPE)) {
    await revokeGoogleToken(tokens.refresh_token);
    return html("Autorisation incomplète", "Le droit d'envoyer des e-mails Gmail n'a pas été accordé. Recommence et coche l'autorisation d'envoi.");
  }

  const profileResponse = await fetch(GOOGLE_USERINFO_URL, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  const profile = await profileResponse.json().catch(() => ({}));
  const email = String(profile.email || "").trim().toLowerCase();
  if (!profileResponse.ok || !email) {
    await revokeGoogleToken(tokens.refresh_token);
    return html("Vérification impossible", "MSDN n'a pas pu vérifier le compte Google autorisé. Recommence la connexion.");
  }
  if (email !== OFFICIAL_EMAIL || profile.email_verified !== true) {
    await revokeGoogleToken(tokens.refresh_token);
    return html("Mauvais compte Google", `Connecte-toi avec ${OFFICIAL_EMAIL}. Aucune connexion n'a été enregistrée.`);
  }

  try {
    await db.ref(TOKEN_PATH).set({ provider: "gmail", email: OFFICIAL_EMAIL, scope: String(tokens.scope || SCOPE).slice(0, 600), refreshToken: encryptToken(tokens.refresh_token), connectedAt: Date.now(), connectedBy: payload.uid });
  } catch (error) {
    console.error("gmail oauth store", String(error?.message || error).slice(0, 120));
    await revokeGoogleToken(tokens.refresh_token);
    return html("Enregistrement impossible", "Google a accordé l'accès, mais MSDN n'a pas pu enregistrer le jeton. Réessaie dans un instant.", 500);
  }
  return html("Gmail connecté", "L'autorisation Gmail a été enregistrée de manière chiffrée. Tu peux fermer cette page.", 200);
}

async function handleRevoke(req, db) {
  if (req.method !== "POST") return jsonError("Méthode attendue : POST.", 405);
  const bearer = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) return jsonError("Connexion Fondateur requise.", 401);
  let user;
  try { user = await getAuth(adminApp()).verifyIdToken(bearer, true); }
  catch { return jsonError("Session invalide. Reconnecte-toi.", 401); }
  if (user.uid !== FOUNDER_UID) return jsonError("Accès réservé au Fondateur.", 403);

  const ref = db.ref(TOKEN_PATH);
  const record = (await ref.get()).val();
  if (record?.provider !== "gmail" || !record.refreshToken) return response(JSON.stringify({ ok: true, message: "Aucune connexion Gmail active." }));
  let refreshToken;
  try { refreshToken = decryptToken(record.refreshToken); }
  catch (error) {
    console.error("gmail oauth revoke token unreadable", String(error?.message || "").slice(0, 80));
    return jsonError("Le jeton enregistré ne peut pas être déchiffré; aucune donnée n’a été supprimée.", 503);
  }
  if (!await revokeGoogleToken(refreshToken)) return jsonError("Google n’a pas confirmé la révocation. La connexion locale est conservée; réessaie.", 502);
  const claim = await ref.transaction((current) => current?.refreshToken?.data === record.refreshToken.data && current?.refreshToken?.tag === record.refreshToken.tag ? null : undefined);
  if (!claim.committed) return jsonError("La connexion Gmail a changé pendant la révocation. Actualise l’état avant de continuer.", 409);
  return response(JSON.stringify({ ok: true, message: "Gmail a été déconnecté et l’autorisation Google révoquée." }));
}

export default async function handler(req) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  try {
    if (path.endsWith("/start")) {
      if (req.method !== "POST") return jsonError("Méthode attendue : POST.", 405);
      const app = adminApp();
      const bearer = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
      if (!bearer) return jsonError("Connexion Fondateur requise.", 401);
      let user;
      try { user = await getAuth(app).verifyIdToken(bearer, true); }
      catch { return jsonError("Session invalide. Reconnecte-toi.", 401); }
      if (user.uid !== FOUNDER_UID) return jsonError("Accès réservé au Fondateur.", 403);
      const { clientId, clientSecret } = googleConfig();
      const nonce = randomBytes(16).toString("hex"), now = Math.floor(Date.now() / 1000);
      const options = await req.json().catch(() => ({}));
      const state = await signState({ uid: user.uid, nonce, iat: now, exp: now + 600 }, clientSecret);
      const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authUrl.search = new URLSearchParams({ client_id: clientId, redirect_uri: REDIRECT_URI, response_type: "code", scope: options?.inbox === true ? `${SCOPE} ${READ_SCOPE}` : SCOPE, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state }).toString();
      return response(JSON.stringify({ ok: true, authorizationUrl: authUrl.toString(), redirectUri: REDIRECT_URI, expiresIn: 600 }));
    }
    if (path.endsWith("/revoke")) return await handleRevoke(req, getDatabase(adminApp()));
    if (path.endsWith("/callback")) {
      if (req.method !== "GET") return html("Méthode invalide", "Recommence la connexion Google depuis l'espace Fondateur.");
      return await handleCallback(url, getDatabase(adminApp()));
    }
    return jsonError("Route OAuth invalide.", 404);
  } catch (error) {
    const msg = String(error?.message || "");
    console.error("gmail oauth", msg.slice(0, 140));
    const configKey = Object.keys(CONFIG_MESSAGES).find(k => msg === k);
    if (path.endsWith("/callback")) {
      return html("Erreur de connexion", configKey ? CONFIG_MESSAGES[configKey] : "Une erreur serveur est survenue pendant la connexion Google. Recommence depuis l'espace Fondateur.", configKey ? 503 : 500);
    }
    if (configKey) return jsonError(CONFIG_MESSAGES[configKey], 503);
    return jsonError("Impossible de finaliser OAuth Google.", 500);
  }
}
