const SECTION_NAMES = new Set([
  "overview","members","tasks","payments","subscriptions","withdrawals","passes",
  "settings","media","content","marketplace","marketing","opportunities","live",
  "community","notifications","applications","logs","wallet","support","messages",
  "rewards","activity","ai"
]);

const json = (data, status = 200) => Response.json(data, {
  status,
  headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" }
});

class HttpError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function getBearer(request) {
  const value = request.headers.get("authorization") || "";
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

async function callFounder(env, path, token, method = "GET", body) {
  if (!env.FOUNDER) throw new HttpError("Service Fondateur indisponible.", 503);
  const headers = { authorization: "Bearer " + token, accept: "application/json" };
  const init = { method, headers };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const response = await env.FOUNDER.fetch(new Request("https://manager-internal" + path, init));
  const data = await response.json().catch(() => ({ message: "Réponse du service Fondateur invalide." }));
  return { status: response.status, data };
}

/*
 * The Founder service validates the Firebase ID token and Founder Center access.
 * Owner-only operations additionally call ecosystem-stats, which checks the
 * exact primary founder UID on the server. No browser-provided role is trusted.
 */
async function authorize(env, token, ownerOnly = false) {
  if (!token) throw new HttpError("Connexion Firebase requise.", 401);
  const access = await callFounder(env, "/fn/pending-counts", token);
  if (access.status !== 200 || access.data?.ok === false) {
    throw new HttpError(access.data?.message || "Accès Founder Center refusé.", access.status || 403);
  }
  if (ownerOnly) {
    const owner = await callFounder(env, "/fn/ecosystem-stats", token);
    if (owner.status !== 200 || owner.data?.ok !== true) {
      throw new HttpError("Cette fonction est réservée au fondateur principal.", owner.status === 401 ? 401 : 403);
    }
  }
  return access.data;
}

function parseBodySize(request, limit = 1024 * 1024) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > limit) throw new HttpError("Contenu trop volumineux.", 413);
}

async function readJson(request, limit = 1024 * 1024) {
  parseBodySize(request, limit);
  const type = request.headers.get("content-type") || "";
  if (!type.toLowerCase().includes("application/json")) throw new HttpError("Format JSON requis.", 415);
  return request.json().catch(() => { throw new HttpError("JSON invalide."); });
}

async function audit(env, actor, action, details = {}) {
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      "INSERT INTO audit_logs (id, actor, action, details, created_at) VALUES (?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), actor || "founder", action, JSON.stringify(details).slice(0, 4000), new Date().toISOString()).run();
  } catch (error) {
    console.error("manager audit write failed", String(error?.message || error).slice(0, 120));
  }
}

function constantTimeEqual(a, b) {
  const left = new TextEncoder().encode(String(a || ""));
  const right = new TextEncoder().encode(String(b || ""));
  let diff = left.length ^ right.length;
  const max = Math.max(left.length, right.length);
  for (let i = 0; i < max; i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

async function telegramCall(env, method, payload) {
  const token = String(env.TELEGRAM_BOT_TOKEN || "").trim();
  if (!token) throw new HttpError("Ajoute le secret TELEGRAM_BOT_TOKEN dans Cloudflare.", 503);
  const response = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) {
    console.error("Telegram API error", method, response.status, String(data.description || "").slice(0, 160));
    throw new HttpError("Telegram a refusé la demande. Vérifie le bot, le chat et ses autorisations.", 502);
  }
  return data.result || {};
}

async function telegramStatus(env) {
  const status = {
    botTokenConfigured: !!env.TELEGRAM_BOT_TOKEN,
    webhookSecretConfigured: !!env.TELEGRAM_WEBHOOK_SECRET,
    defaultChatConfigured: !!env.TELEGRAM_CHAT_ID,
    driveConfigured: !!(env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON && env.GOOGLE_DRIVE_FOLDER_ID),
    founderServiceConfigured: !!env.FOUNDER,
    memberServiceConfigured: !!env.MEMBER,
    aiConfigured: aiProviders(env).length > 0 || !!env.FOUNDER,
    aiProviders: [...aiProviders(env), ...(env.FOUNDER ? ["coffre IA partagé · Founder Center"] : [])],
    databaseConfigured: !!env.DB
  };
  if (!env.DB) return { ...status, chats: [], publications: [] };
  const [chats, publications] = await Promise.all([
    env.DB.prepare("SELECT chat_id, chat_type, title, username, is_active, created_at FROM telegram_chats ORDER BY created_at DESC LIMIT 100").all(),
    env.DB.prepare("SELECT id, chat_id, message_id, status, created_at FROM telegram_publications ORDER BY created_at DESC LIMIT 30").all()
  ]);
  return { ...status, chats: chats.results || [], publications: publications.results || [] };
}

async function telegramSend(env, chatId, text, actor, courseId = null) {
  const target = String(chatId || env.TELEGRAM_CHAT_ID || "").trim();
  const message = String(text || "").trim();
  if (!target) throw new HttpError("Aucun chat Telegram. Configure TELEGRAM_CHAT_ID ou enregistre un chat avec le bot.", 400);
  if (!message || message.length > 4096) throw new HttpError("Le message doit contenir entre 1 et 4096 caractères.", 422);
  if (target !== String(env.TELEGRAM_CHAT_ID || "").trim()) {
    if (!env.DB) throw new HttpError("Base de données indisponible pour vérifier ce chat.", 503);
    const known = await env.DB.prepare("SELECT chat_id FROM telegram_chats WHERE chat_id = ? AND is_active = 1 LIMIT 1").bind(target).first();
    if (!known) throw new HttpError("Chat non autorisé. Autorise-le d'abord dans « Chats connus du bot », ou utilise le chat par défaut.", 403);
  }
  const id = crypto.randomUUID();
  let sent;
  try {
    sent = await telegramCall(env, "sendMessage", { chat_id: target, text: message, disable_web_page_preview: true });
    if (env.DB) {
      await env.DB.prepare(
        "INSERT INTO telegram_publications (id, course_id, chat_id, message_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(id, courseId, target, String(sent.message_id || ""), "sent", new Date().toISOString()).run();
    }
    await audit(env, actor, "telegram.message.sent", { chat_id: target, message_id: sent.message_id || "" });
    return { ok: true, messageId: sent.message_id, chatId: target };
  } catch (error) {
    if (env.DB) {
      await env.DB.prepare(
        "INSERT INTO telegram_publications (id, course_id, chat_id, message_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(id, courseId, target, "", "failed", new Date().toISOString()).run().catch(() => {});
    }
    throw error;
  }
}

function base64url(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function pemBytes(pem) {
  const body = String(pem || "").replace(/-----BEGIN PRIVATE KEY-----/g, "").replace(/-----END PRIVATE KEY-----/g, "").replace(/\s/g, "");
  const raw = atob(body);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function driveAccessToken(env) {
  if (!env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON || !env.GOOGLE_DRIVE_FOLDER_ID) {
    throw new HttpError("Ajoute GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON et GOOGLE_DRIVE_FOLDER_ID pour activer Drive.", 503);
  }
  let account;
  try { account = JSON.parse(env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON); }
  catch { throw new HttpError("Le JSON du compte de service Google Drive est invalide.", 503); }
  if (!account.client_email || !account.private_key || !account.token_uri) throw new HttpError("Le compte de service Drive est incomplet.", 503);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." +
    base64url(JSON.stringify({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/drive.file",
      aud: account.token_uri,
      iat: now,
      exp: now + 3600
    }));
  const key = await crypto.subtle.importKey("pkcs8", pemBytes(account.private_key), {
    name: "RSASSA-PKCS1-v1_5", hash: "SHA-256"
  }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const sigBytes = new Uint8Array(signature);
  let binary = "";
  for (const byte of sigBytes) binary += String.fromCharCode(byte);
  const assertion = unsigned + "." + btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const form = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion
  });
  const response = await fetch(account.token_uri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new HttpError("Google Drive n'a pas accepté le compte de service.", 502);
  return data.access_token;
}

async function driveUpload(env, name, content, mimeType = "text/plain") {
  const cleanName = String(name || "").trim().slice(0, 150);
  const text = String(content || "");
  if (!cleanName || !text.trim()) throw new HttpError("Nom et contenu du document obligatoires.", 422);
  if (new TextEncoder().encode(text).length > 2 * 1024 * 1024) throw new HttpError("Document limité à 2 Mo.", 413);
  const allowedTypes = new Set(["text/plain", "text/markdown", "text/html", "application/json"]);
  const type = allowedTypes.has(mimeType) ? mimeType : "text/plain";
  const accessToken = await driveAccessToken(env);
  const boundary = "msdn_" + crypto.randomUUID().replace(/-/g, "");
  const metadata = { name: cleanName, mimeType: type, parents: [String(env.GOOGLE_DRIVE_FOLDER_ID)] };
  const body = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
    JSON.stringify(metadata) + "\r\n--" + boundary + "\r\nContent-Type: " + type + "\r\n\r\n" +
    text + "\r\n--" + boundary + "--";
  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink", {
    method: "POST",
    headers: { authorization: "Bearer " + accessToken, "content-type": "multipart/related; boundary=" + boundary },
    body
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.id) throw new HttpError("Échec de l'envoi vers Google Drive. Vérifie le partage du dossier et l'API Drive.", 502);
  return data;
}

/*
 * Assistant IA avec secours déterministe : Groq d'abord, Gemini 2.5 Flash ensuite,
 * puis Workers AI. Une limite Groq déclenche donc immédiatement Gemini.
 * Les clés restent exclusivement dans les secrets du Worker.
 */
function geminiKeys(env) {
  const raw = String(env.GEMINI_API_KEYS || "").trim();
  let configured = [];
  if (raw.startsWith("[")) {
    try { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) configured = parsed; } catch { /* format texte */ }
  }
  if (!configured.length && raw) configured = raw.split(/[\r\n,;]+/);
  configured.push(String(env.GEMINI_API_KEY || ""));
  return [...new Set(configured.map((key) => String(key || "").trim()).filter(Boolean))];
}

export function aiProviders(env) {
  const list = [];
  if (String(env.GROQ_API_KEY || "").trim()) list.push("groq");
  if (geminiKeys(env).length) list.push("gemini");
  if (env.AI) list.push("cloudflare");
  return list;
}

function cleanAiText(value) {
  let text = String(value || "");
  text = text.replace(/```[\w-]*\s*/g, "").replace(/```/g, "").replace(/`/g, "");
  text = text.replace(/^\s{0,3}#{1,6}\s*/gm, "");
  text = text.replace(/^\s*[-*•+]\s+/gm, "");
  text = text.replace(/\*\*|__|\*|~~/g, "");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/^\s*>\s?/gm, "");
  text = text.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n");
  return text.trim();
}

export async function runAssistant(env, system, user, founderToken) {
  // Le Manager utilise le même routeur sécurisé que le Founder Center : cela permet
  // d'appliquer les clés enregistrées dans Paramètres sans dupliquer les secrets.
  const result = await callFounder(env, "/fn/ai-assistant", founderToken, "POST", {
    prompt: String(user || "").slice(0, 6000),
    system: String(system || "").slice(0, 2500),
  });
  if (result.status !== 200 || !result.data?.answer) {
    throw new HttpError(result.data?.error || result.data?.message || "Le coffre des fournisseurs IA du Founder Center est indisponible.", result.status || 502);
  }
  const content = cleanAiText(result.data.answer);
  if (!content) throw new HttpError("Le fournisseur IA n’a renvoyé aucun contenu.", 502);
  return { content, provider: result.data.provider || "Founder Center · pool IA" };
}

async function handleTelegramWebhook(request, env) {
  const expected = String(env.TELEGRAM_WEBHOOK_SECRET || "");
  const received = request.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!expected || !constantTimeEqual(expected, received)) return json({ ok: false }, 401);
  const update = await request.json().catch(() => null);
  if (!update || !Number.isSafeInteger(Number(update.update_id))) return json({ ok: true, ignored: true });
  if (env.DB) {
    const once = await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)").bind(
      "telegram_update_" + String(update.update_id), new Date().toISOString()
    ).run();
    if ((once.meta?.changes || 0) === 0) return json({ ok: true, duplicate: true });
  }
  const message = update.message || update.channel_post;
  if (!message?.chat?.id) return json({ ok: true });
  const chat = message.chat;
  if (env.DB) {
    // Un nouveau chat est seulement « connu » : il ne peut recevoir de publication qu'après
    // autorisation explicite du Fondateur. Seul le chat par défaut (TELEGRAM_CHAT_ID) est actif d'office.
    const trusted = String(chat.id) === String(env.TELEGRAM_CHAT_ID || "").trim() ? 1 : 0;
    await env.DB.prepare(
      "INSERT INTO telegram_chats (chat_id, chat_type, title, username, is_active) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(chat_id) DO UPDATE SET chat_type=excluded.chat_type, title=excluded.title, username=excluded.username"
    ).bind(
      String(chat.id),
      String(chat.type || "unknown"),
      String(chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(" ") || "").slice(0, 160),
      String(chat.username || "").slice(0, 100),
      trusted
    ).run();
  }
  const text = String(message.text || message.caption || "").trim();
  if (chat.type === "private" && text && env.DB && !text.startsWith("/")) {
    await env.DB.prepare(
      "INSERT INTO support_messages (id, telegram_user_id, member_id, message, status) VALUES (?, ?, NULL, ?, 'open')"
    ).bind(crypto.randomUUID(), String(message.from?.id || chat.id), text.slice(0, 3000)).run();
    await telegramCall(env, "sendMessage", { chat_id: chat.id, text: "Message reçu par MS Digital Network. Notre équipe te répondra dès que possible." }).catch(() => {});
  } else if (chat.type === "private" && /^\/(start|help)(@\w+)?\b/i.test(text)) {
    await telegramCall(env, "sendMessage", {
      chat_id: chat.id,
      text: "Bienvenue sur MS Digital Network.\nEnvoie ton message ici pour contacter l'équipe. Pour les formations et les accès, utilise ton espace membre officiel."
    }).catch(() => {});
  }
  return json({ ok: true });
}

let managerSchemaPromise = null;
async function ensureManagerSchema(env) {
  if (!env.DB) return false;
  if (!managerSchemaPromise) {
    managerSchemaPromise = (async () => {
      const statements = [
        `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS telegram_chats (chat_id TEXT PRIMARY KEY, chat_type TEXT NOT NULL, title TEXT NOT NULL, username TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
        `CREATE TABLE IF NOT EXISTS telegram_publications (id TEXT PRIMARY KEY, course_id TEXT, chat_id TEXT NOT NULL, message_id TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
        `CREATE TABLE IF NOT EXISTS support_messages (id TEXT PRIMARY KEY, telegram_user_id TEXT NOT NULL, member_id TEXT, message TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`
      ];
      for (const sql of statements) await env.DB.prepare(sql).run();
    })().catch(error => { managerSchemaPromise = null; throw error; });
  }
  await managerSchemaPromise;
  return true;
}


const MANAGER_POSTS_WITH_SPECIFIC_NOTICE = new Set([
  "/api/autonomy/config", "/api/autonomy/run", "/api/ceo/config", "/api/ceo/run",
  "/api/integrations/telegram/chat", "/api/platform/assistant", "/api/integrations/telegram/setup",
  "/api/integrations/telegram/test", "/api/integrations/telegram/send", "/api/integrations/drive/upload",
]);
function managerActionLabel(path) {
  const tail = String(path || "").split("/").filter(Boolean).slice(-2).join(" · ");
  return tail.replace(/[^A-Za-z0-9 _.-]/g, "").slice(0, 80) || "action";
}

async function notifyManagerResult(env, token, { title, message, eventId }) {
  if (!env.MEMBER || typeof env.MEMBER.fetch !== "function") return false;
  try {
    const response = await env.MEMBER.fetch(new Request("https://member-internal/fn/notification-event", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ app: "MS AI Manager", title, message, eventId: String(eventId || crypto.randomUUID()) }),
    }));
    return response.ok;
  } catch (error) {
    console.warn("AI Manager notification unavailable", String(error?.message || error).slice(0, 120));
    return false;
  }
}

async function routeApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === "/api/health" && request.method === "GET") {
    return json({ ok: true, service: "MSDN AI MANAGER", version: "unified-2026.11" });
  }
  await ensureManagerSchema(env);
  if (path === "/api/integrations/telegram/webhook" && request.method === "POST") {
    return handleTelegramWebhook(request, env);
  }

  const token = getBearer(request);
  if (!token) throw new HttpError("Connecte-toi avec ton compte Fondateur.", 401);

  if (path === "/api/autonomy/status" && request.method === "GET") {
    await authorize(env, token, true);
    const result = await callFounder(env, "/fn/msdn-autonomy", token);
    return json(result.data, result.status);
  }
  if (path === "/api/autonomy/config" && request.method === "POST") {
    await authorize(env, token, true);
    const body = await readJson(request, 10000);
    const result = await callFounder(env, "/fn/msdn-autonomy", token, "POST", body);
    const succeeded = result.status >= 200 && result.status < 300 && result.data?.ok !== false;
    await notifyManagerResult(env, token, {
      title: succeeded ? "Configuration Autonomy enregistrée" : "Configuration Autonomy non enregistrée",
      message: succeeded ? "La configuration de MSDN Autonomy a été enregistrée." : "La configuration de MSDN Autonomy n’a pas pu être enregistrée.",
      eventId: "autonomy-config:" + crypto.randomUUID(),
    });
    return json(result.data, result.status);
  }
  if (path === "/api/autonomy/run" && request.method === "POST") {
    await authorize(env, token, true);
    const body = await readJson(request, 10000);
    const result = await callFounder(env, "/fn/msdn-autonomy", token, "POST", body);
    const succeeded = result.status >= 200 && result.status < 300 && result.data?.ok !== false;
    await notifyManagerResult(env, token, {
      title: succeeded ? "Exécution autonome terminée" : "Exécution autonome non terminée",
      message: succeeded
        ? "Le résultat de l’exécution MSDN Autonomy est disponible dans MS AI Manager."
        : "L’exécution MSDN Autonomy n’a pas abouti. Consulte le résultat et les journaux du Manager avant de réessayer.",
      eventId: "autonomy-run:" + crypto.randomUUID(),
    });
    return json(result.data, result.status);
  }

  if (path === "/api/ceo/status" && request.method === "GET") {
    await authorize(env, token, true);
    const result = await callFounder(env, "/fn/ceo-automation", token);
    return json(result.data, result.status);
  }
  if ((path === "/api/ceo/config" || path === "/api/ceo/run") && request.method === "POST") {
    await authorize(env, token, true);
    const body = await readJson(request, 10000);
    const action = path === "/api/ceo/run" ? "run-briefing" : "save";
    const result = await callFounder(env, "/fn/ceo-automation", token, "POST", { ...body, action });
    await audit(env, "founder", "ceo." + action, {});
    const succeeded = result.status >= 200 && result.status < 300 && result.data?.ok !== false;
    await notifyManagerResult(env, token, {
      title: action === "run-briefing"
        ? (succeeded ? "Briefing exécuté" : "Briefing non terminé")
        : (succeeded ? "Configuration du briefing enregistrée" : "Configuration du briefing non enregistrée"),
      message: action === "run-briefing"
        ? (succeeded ? "Le briefing du Fondateur est prêt dans MS AI Manager." : "Le briefing du Fondateur n’a pas pu être exécuté. Consulte le résultat du Manager.")
        : (succeeded ? "La configuration du briefing a été enregistrée." : "La configuration du briefing n’a pas pu être enregistrée."),
      eventId: "ceo-" + action + ":" + crypto.randomUUID(),
    });
    return json(result.data, result.status);
  }
  if (path === "/api/integrations/telegram/chat" && request.method === "POST") {
    await authorize(env, token, true);
    if (!env.DB) throw new HttpError("Base D1 indisponible.", 503);
    const body = await readJson(request, 2000);
    const chatId = String(body.chat_id || "").trim();
    if (!/^-?\d{1,20}$/.test(chatId)) throw new HttpError("Identifiant de chat invalide.", 422);
    const done = await env.DB.prepare("UPDATE telegram_chats SET is_active = ? WHERE chat_id = ?").bind(body.active === true ? 1 : 0, chatId).run();
    if (!done.meta?.changes) throw new HttpError("Chat inconnu. Le bot doit d'abord recevoir un message dans ce chat.", 404);
    await audit(env, "founder", body.active === true ? "telegram.chat.authorized" : "telegram.chat.revoked", { chat_id: chatId });
    await notifyManagerResult(env, token, { title: body.active === true ? "Chat Telegram autorisé" : "Chat Telegram révoqué", message: "La liste des chats autorisés du bot Telegram a été mise à jour.", eventId: "telegram-chat:" + chatId + ":" + (body.active === true ? "on" : "off") });
    return json({ ok: true, chatId, active: body.active === true });
  }

  if (path === "/api/platform/overview" && request.method === "GET") {
    const [pending, stats] = await Promise.all([
      callFounder(env, "/fn/pending-counts", token),
      callFounder(env, "/fn/ecosystem-stats", token)
    ]);
    if (pending.status !== 200) throw new HttpError(pending.data?.message || "Accès refusé.", pending.status);
    if (stats.status !== 200) throw new HttpError(stats.data?.message || "Vue d'ensemble réservée au fondateur principal.", stats.status);
    return json({ ok: true, stats: stats.data, pending: pending.data, source: "Services MSDN sécurisés" });
  }

  if (path === "/api/platform/section" && request.method === "GET") {
    const section = String(url.searchParams.get("name") || "");
    if (!SECTION_NAMES.has(section)) throw new HttpError("Rubrique invalide.", 400);
    const result = await callFounder(env, "/fn/msdn-operations?section=" + encodeURIComponent(section), token);
    return json(result.data, result.status);
  }

  if (path === "/api/platform/member-health" && request.method === "GET") {
    await authorize(env, token, true);
    if (!env.MEMBER) throw new HttpError("Service Membres indisponible.", 503);
    const response = await env.MEMBER.fetch(new Request("https://member-internal/fn/health", {
      headers: { authorization: "Bearer " + token, accept: "application/json" }
    }));
    const data = await response.json().catch(() => ({ message: "Réponse invalide." }));
    return json(data, response.status);
  }

  if (path === "/api/platform/assistant" && request.method === "POST") {
    const access = await authorize(env, token, true);
    const body = await readJson(request, 16000);
    const prompt = String(body.prompt || "").trim().slice(0, 7000);
    if (!prompt) throw new HttpError("Écris une question ou une demande de contenu.", 422);
    const context = JSON.stringify({
      founderCenter: access,
      note: "Ces données sont des compteurs autorisés. Ne présente jamais une action comme exécutée."
    }).slice(0, 6000);
    const result = await runAssistant(
      env,
      "Tu es MS NEXUS AI, l'assistant de gestion de MS Digital Network. Réponds en français clair, exact, concret et étape par étape. Pour toute formation, crée un guide progressif sans quiz, QCM ni examen ; ajoute des idées, exemples concrets, étapes détaillées et une mise en pratique. Écris en texte brut, sans astérisques ni décorations Markdown, avec 1 à 3 émojis pertinents comme repères visuels. Tu peux analyser, proposer des plans et rédiger des contenus de formation, publications, ebooks et campagnes. Tu ne prétends jamais avoir publié, payé, modifié ou exécuté une action. Toute dépense, retrait, paiement, changement de prix, solde, commission, accès membre, sanction, suppression ou déploiement exige une validation explicite du fondateur. Pour toute publication récurrente déjà prise en charge, oriente vers le planificateur de MSDN AI GROWTH ; ne prétends pas lancer une tâche en arrière-plan depuis cet assistant. N'invente jamais les chiffres absents.",
      prompt + "\n\nContexte autorisé (compteurs): " + context,
      token
    );
    await audit(env, "founder", "ai.assistant.used", { prompt_length: prompt.length, provider: result.provider });
    await notifyManagerResult(env, token, { title: "Résultat MS NEXUS AI disponible", message: "Votre demande a reçu une réponse. Consultez MS AI Manager pour retrouver le résultat.", eventId: "nexus-result:" + crypto.randomUUID() });
    return json({ ok: true, result });
  }

  if (path === "/api/manager/audit" && request.method === "GET") {
    await authorize(env, token, true);
    if (!env.DB) throw new HttpError("Base D1 indisponible.", 503);
    const result = await env.DB.prepare(
      "SELECT id, actor, action, details, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 100"
    ).all();
    return json({ ok: true, records: result.results || [] });
  }

  if (path === "/api/integrations/status" && request.method === "GET") {
    await authorize(env, token, true);
    return json({ ok: true, integrations: await telegramStatus(env) });
  }

  if (path === "/api/integrations/telegram/setup" && request.method === "POST") {
    await authorize(env, token, true);
    if (!env.TELEGRAM_WEBHOOK_SECRET) throw new HttpError("Ajoute le secret TELEGRAM_WEBHOOK_SECRET dans Cloudflare.", 503);
    const secret = String(env.TELEGRAM_WEBHOOK_SECRET);
    if (secret.length < 32 || !/^[A-Za-z0-9_-]+$/.test(secret)) {
      throw new HttpError("TELEGRAM_WEBHOOK_SECRET doit contenir au moins 32 caractères lettres/chiffres/tiret/tiret bas.", 422);
    }
    const webhookUrl = url.origin + "/api/integrations/telegram/webhook";
    const result = await telegramCall(env, "setWebhook", {
      url: webhookUrl,
      secret_token: secret,
      allowed_updates: ["message", "channel_post"],
      drop_pending_updates: false
    });
    await audit(env, "founder", "telegram.webhook.configured", { url: webhookUrl });
    await notifyManagerResult(env, token, { title: "Webhook Telegram configuré", message: "Le webhook Telegram a été configuré avec succès.", eventId: "telegram-webhook:" + crypto.randomUUID() });
    return json({ ok: true, webhookConfigured: result, webhookUrl });
  }

  if (path === "/api/integrations/telegram/test" && request.method === "POST") {
    await authorize(env, token, true);
    const sent = await telegramSend(env, env.TELEGRAM_CHAT_ID, "Test de connexion : MS NEXUS AI / MS Digital Network est connecté.", "founder");
    await notifyManagerResult(env, token, { title: "Test Telegram réussi", message: "Le bot a répondu au test d’envoi.", eventId: "telegram-test:" + crypto.randomUUID() });
    return json(sent);
  }

  if (path === "/api/integrations/telegram/send" && request.method === "POST") {
    await authorize(env, token, true);
    const body = await readJson(request, 12000);
    if (body.confirm !== true) throw new HttpError("Confirme l'envoi avant publication.", 409);
    const sent = await telegramSend(env, body.chat_id, body.text, "founder", body.course_id || null);
    await notifyManagerResult(env, token, { title: "Message Telegram envoyé", message: "Votre publication Telegram a été envoyée.", eventId: "telegram-send:" + String(sent.messageId || crypto.randomUUID()) });
    return json(sent);
  }

  if (path === "/api/integrations/drive/upload" && request.method === "POST") {
    await authorize(env, token, true);
    const body = await readJson(request, 3 * 1024 * 1024);
    if (body.confirm !== true) throw new HttpError("Confirme l'envoi vers Drive.", 409);
    const file = await driveUpload(env, body.name, body.content, body.mimeType);
    await audit(env, "founder", "drive.file.uploaded", { file_id: file.id, name: file.name });
    await notifyManagerResult(env, token, { title: "Fichier envoyé vers Google Drive", message: "Le fichier a été transféré avec succès vers votre espace Drive.", eventId: "drive-upload:" + String(file.id || crypto.randomUUID()) });
    return json({ ok: true, file });
  }

  if (path.startsWith("/api/")) throw new HttpError("Route API introuvable.", 404);
  throw new HttpError("Route introuvable.", 404);
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      // Normalize the public /ia mount before routing API and static assets.
      if (url.pathname === "/ia") url.pathname = "/";
      else if (url.pathname.startsWith("/ia/")) url.pathname = url.pathname.slice(3);
      request = new Request(url, request);
      if (request.method === "OPTIONS") {
        const origin = request.headers.get("origin");
        if (origin && origin !== url.origin) return new Response(null, { status: 403 });
        return new Response(null, {
          status: 204,
          headers: {
            "access-control-allow-origin": url.origin,
            "access-control-allow-methods": "GET,POST,OPTIONS",
            "access-control-allow-headers": "authorization,content-type,x-telegram-bot-api-secret-token",
            "access-control-max-age": "600"
          }
        });
      }
      if (url.pathname.startsWith("/api/")) {
        const response = await routeApi(request, env);
        const bearer = getBearer(request);
        if (
          request.method === "POST" && bearer &&
          !MANAGER_POSTS_WITH_SPECIFIC_NOTICE.has(url.pathname) &&
          url.pathname !== "/api/integrations/telegram/webhook"
        ) {
          const payload = await response.clone().json().catch(() => ({}));
          const succeeded = response.ok && payload?.ok !== false;
          const label = managerActionLabel(url.pathname);
          await notifyManagerResult(env, bearer, {
            title: succeeded ? "Action terminée dans MS AI Manager" : "Action non terminée dans MS AI Manager",
            message: succeeded
              ? `L’opération « ${label} » est terminée. Consulte MS AI Manager pour retrouver son résultat.`
              : `L’opération « ${label} » n’a pas abouti. Consulte le message et les journaux de MS AI Manager avant de réessayer.`,
            eventId: `manager-api:${url.pathname}:${crypto.randomUUID()}`,
          });
        }
        return response;
      }
      if (!env.ASSETS || typeof env.ASSETS.fetch !== "function") {
        return json({ ok: false, message: "Interface statique indisponible : binding Cloudflare ASSETS manquant." }, 503);
      }
      const assetResponse = await env.ASSETS.fetch(request);
      const headers = new Headers(assetResponse.headers);
      headers.set("x-content-type-options", "nosniff");
      headers.set("x-frame-options", "DENY");
      headers.set("referrer-policy", "strict-origin-when-cross-origin");
      if (request.method === "GET" && (url.pathname === "/" || url.pathname.endsWith("/index.html"))) {
        headers.set("cache-control", "no-store");
      }
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers
      });
    } catch (error) {
      const failedUrl = new URL(request.url);
      if (request.method === "POST" && failedUrl.pathname.startsWith("/api/")) {
        const token = getBearer(request);
        if (token) {
          await notifyManagerResult(env, token, {
            title: "Action MS AI Manager non terminée",
            message: "Une opération du Manager n’a pas abouti. Consulte le message affiché et les journaux avant de réessayer.",
            eventId: "manager-failed:" + failedUrl.pathname + ":" + crypto.randomUUID(),
          });
        }
      }
      if (error instanceof HttpError) return json({ ok: false, message: error.message }, error.status);
      console.error("MSDN AI MANAGER error", String(error?.message || error).slice(0, 180));
      return json({ ok: false, message: "Erreur interne du Manager. Consulte les journaux Cloudflare." }, 500);
    }
  }
};
