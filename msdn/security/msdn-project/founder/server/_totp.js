// Double authentification du Fondateur (TOTP, RFC 6238) sans offre payante Firebase.
// Éteinte tant que la variable FOUNDER_TOTP_SECRET n'est pas définie : aucun changement de comportement.
// Une fois active, le Fondateur principal saisit un code à 6 chiffres (application d'authentification) ;
// une session de 15 minutes est alors ouverte pour ses actions sensibles. Un code ne sert qu'une fois.
import { createHmac, randomBytes } from "node:crypto";
import { hitRateLimit } from "./_ratelimit.js";

const DB_ROOT = "msdn/v3";
export const FOUNDER_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
export const SESSION_MS = 15 * 60 * 1000;
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Decode(s) {
  const clean = String(s || "").toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, val = 0; const out = [];
  for (const c of clean) {
    const i = B32.indexOf(c); if (i < 0) return null;
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export function base32Encode(buf) {
  let bits = 0, val = 0, out = "";
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export const generateSecret = () => base32Encode(randomBytes(20));
export const otpauthUri = (secret, account = "Fondateur", issuer = "MS Digital Network") =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

export function hotp(key, counter, digits = 6) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", key).update(c).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** digits).padStart(digits, "0");
}
export const stepOf = (now = Date.now()) => Math.floor(now / 30000);
export const totpCode = (secretB32, now = Date.now()) => hotp(base32Decode(secretB32), stepOf(now));

// Renvoie le pas de temps accepté, ou null. Fenêtre ±1 pas (±30 s) pour l'écart d'horloge du téléphone.
export function matchTotp(secretB32, code, now = Date.now()) {
  const key = base32Decode(secretB32); const c = String(code || "").replace(/\s/g, "");
  if (!key || !key.length || !/^\d{6}$/.test(c)) return null;
  for (const d of [0, -1, 1]) { const s = stepOf(now) + d; if (hotp(key, s) === c) return s; }
  return null;
}

export const totpEnabled = () => !!base32Decode(process.env.FOUNDER_TOTP_SECRET)?.length;
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function sessionOpen(db, uid, now = Date.now()) {
  return Number((await db.ref(`${DB_ROOT}/security/totpSessions/${uid}/until`).get()).val()) > now;
}
// À appeler dans les fonctions sensibles. Renvoie une Response 403 à retourner telle quelle, ou null si tout va bien.
export async function enforceTotp(db, uid, now = Date.now()) {
  if (uid !== FOUNDER_UID || !totpEnabled()) return null;
  if (await sessionOpen(db, uid, now)) return null;
  return json({ ok: false, code: "TOTP_REQUIRED", message: "Code de double authentification requis." }, 403);
}
export async function openSession(db, uid, code, now = Date.now()) {
  if (uid !== FOUNDER_UID || !totpEnabled()) return { ok: false, status: 403, code: "FORBIDDEN", message: "Non disponible." };
  const rl = await hitRateLimit(db, "founderTotp", uid, { limit: 5, windowMs: 900000, now });
  if (!rl.allowed) return { ok: false, status: 429, code: "RATE_LIMIT", message: "Trop d'essais. Réessaie dans 15 minutes." };
  const step = matchTotp(process.env.FOUNDER_TOTP_SECRET, code, now);
  if (step === null) return { ok: false, status: 401, code: "TOTP_INVALID", message: "Code incorrect ou expiré." };
  const tx = await db.ref(`${DB_ROOT}/security/totpLastStep/${uid}`).transaction((last) => (Number(last) >= step ? undefined : step));
  if (!tx.committed) return { ok: false, status: 401, code: "TOTP_USED", message: "Ce code a déjà servi. Attends le suivant." };
  const until = now + SESSION_MS;
  await db.ref(`${DB_ROOT}/security/totpSessions/${uid}`).set({ until, openedAt: now });
  await db.ref(`${DB_ROOT}/adminLogs/${now}_totp`).set({ actorUid: uid, action: "security.totp.session", createdAt: now });
  return { ok: true, until };
}
