const encoder = new TextEncoder();
const GRAPH_API_VERSION = "v23.0";
const EVENTS_TABLE = "whatsapp_webhook_events";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  }
});

const text = (value, max = 4096) => String(value ?? "").trim().slice(0, max);

function timingSafeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function bytesToHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256HmacHex(secret, payload) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return bytesToHex(new Uint8Array(signature));
}

export async function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  const secret = text(appSecret, 512);
  const received = text(signatureHeader, 256).toLowerCase();
  if (!secret || !/^sha256=[0-9a-f]{64}$/.test(received)) return false;
  const expected = `sha256=${await sha256HmacHex(secret, rawBody)}`;
  return timingSafeEqual(received, expected);
}

function normalizePhone(value) {
  return String(value ?? "").replace(/[^0-9]/g, "");
}

function normalizeMessage(value) {
  return text(value, 1000).toLocaleLowerCase("fr-FR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function frenchReply(message) {
  const normalized = normalizeMessage(message);
  if (!normalized) return null;
  if (/^(bonjour|bonsoir|salut|hello|slt)\b/.test(normalized)) {
    return "Bonjour et bienvenue chez MS DIGITAL NETWORK. Écrivez « aide » pour découvrir les services MSDN.";
  }
  if (/\b(aide|menu|options|service|services)\b/.test(normalized)) {
    return "Voici les services MSDN :\n• Espace Membres\n• Founder Center\n• MS CHOP, notre boutique numérique\n• Accompagnement et solutions digitales\n\nÉcrivez « membre », « fondateur », « boutique » ou « contact » pour en savoir plus.";
  }
  if (/\b(membre|inscription|inscrire|adhesion|adhesion)\b/.test(normalized)) {
    return "Pour rejoindre l’espace Membres MSDN, consultez https://msdigitalnetwork.site/ puis choisissez l’accès Membres. Notre équipe vous guidera pour la suite.";
  }
  if (/\b(fondateur|founder|administration)\b/.test(normalized)) {
    return "Le Founder Center est réservé aux comptes Fondateur et aux collaborateurs autorisés. Pour une demande professionnelle, écrivez « contact ».";
  }
  if (/\b(boutique|shop|ms chop|produit|produits)\b/.test(normalized)) {
    return "Découvrez MS CHOP, la boutique numérique MSDN : https://msdigitalnetwork.site/shop/";
  }
  if (/\b(contact|joindre|telephone|email|e-mail)\b/.test(normalized)) {
    return "Merci pour votre message. Présentez brièvement votre besoin et notre équipe MSDN vous répondra dès que possible. Vous pouvez aussi consulter https://msdigitalnetwork.site/.";
  }
  return "Merci pour votre message. Je suis le bot WhatsApp de MS DIGITAL NETWORK. Écrivez « aide » pour voir les services disponibles, ou « contact » pour être orienté vers notre équipe.";
}

async function ensureEventsTable(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS ${EVENTS_TABLE} (
    message_id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    received_at INTEGER NOT NULL,
    processed_at INTEGER,
    status TEXT NOT NULL
  )`).run();
}

async function claimMessage(db, messageId, now) {
  const result = await db.prepare(`INSERT OR IGNORE INTO ${EVENTS_TABLE}
    (message_id, event_type, received_at, status) VALUES (?, 'message', ?, 'received')`)
    .bind(messageId, now)
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

async function markProcessed(db, messageId, now, status) {
  await db.prepare(`UPDATE ${EVENTS_TABLE} SET processed_at = ?, status = ? WHERE message_id = ?`)
    .bind(now, status, messageId)
    .run();
}

async function sendWhatsAppText(to, body, env) {
  const accessToken = text(env.WHATSAPP_ACCESS_TOKEN, 4096);
  const phoneNumberId = text(env.WHATSAPP_PHONE_NUMBER_ID, 128);
  if (!accessToken || !phoneNumberId) throw new Error("WhatsApp Cloud API non configurée.");
  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { preview_url: false, body: text(body) }
    }),
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`WhatsApp Cloud API HTTP ${response.status}`);
  return response.json().catch(() => ({}));
}

function extractEvents(payload, configuredPhoneNumberId) {
  const events = [];
  for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const value = change?.value || {};
      const metadataId = text(value?.metadata?.phone_number_id, 128);
      if (configuredPhoneNumberId && metadataId && metadataId !== configuredPhoneNumberId) continue;
      for (const message of Array.isArray(value.messages) ? value.messages : []) {
        const id = text(message?.id, 256);
        const from = normalizePhone(message?.from);
        const body = message?.type === "text" ? text(message?.text?.body, 1000) : "";
        if (id && from && body) events.push({ id, from, body });
      }
      for (const status of Array.isArray(value.statuses) ? value.statuses : []) {
        const id = text(status?.id, 256);
        if (id) events.push({ id: `status:${id}:${text(status?.status, 64)}`, status: true });
      }
    }
  }
  return events;
}

export async function handleWhatsAppWebhook(request, env, ctx = {}) {
  if (request.method === "GET") {
    const url = new URL(request.url);
    const mode = url.searchParams.get("hub.mode");
    const verifyToken = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    const configuredToken = text(env.WHATSAPP_VERIFY_TOKEN, 512);
    if (!configuredToken) return json({ error: "Webhook WhatsApp non configuré." }, 503);
    if (mode !== "subscribe" || !challenge || !verifyToken || !timingSafeEqual(verifyToken, configuredToken)) {
      return new Response("Forbidden", { status: 403, headers: { "cache-control": "no-store" } });
    }
    return new Response(challenge, { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }

  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  const appSecret = text(env.WHATSAPP_APP_SECRET, 512);
  if (!appSecret) return json({ error: "Webhook WhatsApp non configuré." }, 503);
  const rawBody = await request.text();
  if (!await verifyMetaSignature(rawBody, request.headers.get("x-hub-signature-256"), appSecret)) {
    return json({ error: "Signature invalide." }, 401);
  }

  let payload;
  try { payload = JSON.parse(rawBody); }
  catch { return json({ error: "JSON invalide." }, 400); }
  const events = extractEvents(payload, text(env.WHATSAPP_PHONE_NUMBER_ID, 128));
  const messageEvents = events.filter(event => !event.status);
  const statusCount = events.length - messageEvents.length;
  if (!messageEvents.length) return json({ ok: true, received: true, statuses: statusCount });
  if (!env.GROWTH_DB) return json({ error: "Binding D1 indisponible." }, 503);

  try { await ensureEventsTable(env.GROWTH_DB); }
  catch { return json({ error: "Déduplication indisponible." }, 503); }
  const now = Date.now();
  const jobs = [];
  let claimed = 0;
  for (const event of messageEvents) {
    if (!await claimMessage(env.GROWTH_DB, event.id, now)) continue;
    claimed += 1;
    const reply = frenchReply(event.body);
    if (!reply) continue;
    const job = (async () => {
      try {
        await sendWhatsAppText(event.from, reply, env);
        await markProcessed(env.GROWTH_DB, event.id, Date.now(), "sent");
      } catch (error) {
        await markProcessed(env.GROWTH_DB, event.id, Date.now(), "send_failed");
        console.error("WhatsApp réponse échouée", String(error?.message || "erreur").slice(0, 120));
      }
    })();
    jobs.push(job);
  }
  if (typeof ctx.waitUntil === "function") {
    for (const job of jobs) ctx.waitUntil(job);
  } else {
    await Promise.all(jobs);
  }
  return json({ ok: true, received: true, claimed, statuses: statusCount });
}

export const __test__ = { extractEvents, normalizePhone, sha256HmacHex };
