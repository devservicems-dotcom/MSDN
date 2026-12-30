// Envoi d'e-mails via le Gmail OAuth MSDN déjà connecté (portage à l'identique de l'envoi du Fondateur).
// Lecture seule du jeton chiffré ; aucune écriture ; aucun repli vers un autre service.
import { createDecipheriv, randomBytes } from "node:crypto";
import { mailHeaders } from "./_mail-identity.js";

const TOKEN_PATH = "msdn/v3/private/mail/google";
const OFFICIAL_SENDER = "msdigitalnetworkofficiel@gmail.com";

function cleanEnv(raw) {
  let v = String(raw ?? "").trim();
  if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0]) v = v.slice(1, -1).trim();
  return v;
}
function keyBytes() {
  const raw = cleanEnv(process.env.GMAIL_TOKEN_ENCRYPTION_KEY);
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  const b = Buffer.from(raw, "base64");
  if (b.length !== 32) throw new Error("GMAIL_TOKEN_ENCRYPTION_KEY_INVALID");
  return b;
}
function decryptToken(box) {
  if (!box || box.v !== 1) throw new Error("GMAIL_TOKEN_INVALID");
  const d = createDecipheriv("aes-256-gcm", keyBytes(), Buffer.from(box.iv, "base64"));
  d.setAuthTag(Buffer.from(box.tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(box.data, "base64")), d.final()]).toString("utf8");
}
async function accessToken(db) {
  const record = (await db.ref(TOKEN_PATH).get()).val();
  if (record?.provider !== "gmail" || !record.refreshToken) throw new Error("GMAIL_NOT_CONNECTED");
  const refreshToken = decryptToken(record.refreshToken);
  const clientId = cleanEnv(process.env.GOOGLE_OAUTH_CLIENT_ID);
  const clientSecret = cleanEnv(process.env.GOOGLE_OAUTH_CLIENT_SECRET);
  if (!clientId || !clientSecret) throw new Error("GOOGLE_OAUTH_CONFIG_MISSING");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error(data.error === "invalid_grant" ? "GMAIL_REAUTH_REQUIRED" : `GMAIL_REFRESH_FAILED_${response.status}`);
  return data.access_token;
}
const wrap = (v) => String(v || "").replace(/.{1,76}/g, "$&\r\n").trim();
const mimeHeader = (v) => `=?UTF-8?B?${Buffer.from(String(v || ""), "utf8").toString("base64")}?=`;
function rawMessage({ to, subject, html, text, attachments = [], role, unsubscribe }) {
  const alt = `msdn_${randomBytes(16).toString("hex")}`;
  const mixed = `msdn_mix_${randomBytes(16).toString("hex")}`;
  const altBlock = [
    `Content-Type: multipart/alternative; boundary="${alt}"`, "",
    `--${alt}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(Buffer.from(String(text || ""), "utf8").toString("base64")),
    `--${alt}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(Buffer.from(String(html || ""), "utf8").toString("base64")),
    `--${alt}--`,
  ];
  const parts = attachments.length ? [
    `Content-Type: multipart/mixed; boundary="${mixed}"`, "",
    `--${mixed}`, ...altBlock,
    ...attachments.flatMap(a => [
      `--${mixed}`,
      `Content-Type: ${a.mime}; name="${a.filename}"`,
      `Content-Disposition: attachment; filename="${a.filename}"`,
      "Content-Transfer-Encoding: base64", "", wrap(Buffer.from(a.data).toString("base64")),
    ]),
    `--${mixed}--`,
  ] : altBlock;
  const lines = [
    ...mailHeaders({ role, mailbox: OFFICIAL_SENDER, unsubscribe }), `To: ${to}`, `Subject: ${mimeHeader(subject)}`,
    "MIME-Version: 1.0", ...parts, ""
  ];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
// PDF d'e-book joint à l'e-mail de livraison. Hôte Cloudinary uniquement, taille limitée ; sinon null (le lien reste dans la bibliothèque).
export async function ebookPdfAttachment(fileUrl, title) {
  try {
    const url = new URL(String(fileUrl || ""));
    if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") return null;
    const res = await fetch(url.href, { redirect: "follow", signal: AbortSignal.timeout(20000) });
    if (!res.ok || !res.body) return null;
    if (res.url && new URL(res.url).hostname !== "res.cloudinary.com") return null;
    const length = Number(res.headers.get("content-length") || 0);
    if (length > 15 * 1024 * 1024) return null;
    const data = Buffer.from(await res.arrayBuffer());
    if (!data.length || data.length > 15 * 1024 * 1024) return null;
    const filename = String(title || "ebook-msdn").normalize("NFKD").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 80) || "ebook-msdn";
    return { filename: filename + ".pdf", mime: "application/pdf", data };
  } catch { return null; }
}
// Lève une erreur en cas d'échec : l'appelant décide quoi faire (le défi d'appareil est alors supprimé).
// `role` : noreply (défaut), officiel ou support — voir _mail-identity.js.
export async function sendWithMemberGmail({ db, to, subject, html, text, attachments = [], role = "noreply", unsubscribe = false }) {
  const recipient = String(to || "").trim();
  if (!/^\S+@\S+\.\S{2,}$/.test(recipient) || recipient.length > 254) throw new Error("RECIPIENT_INVALID");
  const token = await accessToken(db);
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: rawMessage({ to: recipient, subject: String(subject || "").slice(0, 200), html, text, attachments, role, unsubscribe }) })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.id) {
    const reason = String(data?.error?.errors?.[0]?.reason || data?.error?.status || "");
    if (response.status === 429 || /rateLimit|dailyLimit|userRateLimit|quota|RESOURCE_EXHAUSTED/i.test(reason)) throw new Error("GMAIL_SEND_LIMIT_REACHED");
    throw new Error(`GMAIL_SEND_FAILED_${response.status}`);
  }
  return { ok: true, id: String(data.id) };
}
