// Appareils de confiance MSDN — logique serveur (sans accès réseau direct, base et envoi injectés).
// Aucun secret, code ou hash n'est renvoyé à l'interface, sauf le secret d'appareil remis UNE fois.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const ROOT = "msdn/v3/deviceTrust";
export const DEVICE_INACTIVITY_MS = 30 * 24 * 3600 * 1000;   // 30 jours d'inactivité
export const DEVICE_TOUCH_MS = 10 * 60 * 1000;               // mise à jour de lastSeen au plus toutes les 10 min
export const CODE_TTL_MS = 5 * 60 * 1000;                    // code valable 5 minutes
export const MAX_CODE_ATTEMPTS = 5;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_SENDS_PER_HOUR = 5;
export const MAX_SENDS_PER_IP_HOUR = 20;
export const MAX_RECOVERY_ATTEMPTS_PER_HOUR = 5;
export const MAX_DEVICES = 10;
export const RECOVERY_CODE_COUNT = 10;
const HOUR = 3600 * 1000;
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{32,64}$/;
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sans caractères ambigus

export class DeviceTrustError extends Error {
  constructor(code, extra = {}) { super(code); this.code = code; Object.assign(this, extra); }
}

// Clé dérivée (séparée des autres usages) à partir de la clé de chiffrement existante : aucun nouveau secret requis.
export function deriveKey(masterKey) {
  return createHmac("sha256", masterKey).update("msdn-device-trust-v1").digest();
}
const hmacHex = (key, text) => createHmac("sha256", key).update(text).digest("hex");
const sha256Hex = (text) => createHash("sha256").update(text).digest("hex");
function safeEqualHex(a, b) {
  const x = Buffer.from(String(a || ""), "hex"), y = Buffer.from(String(b || ""), "hex");
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}
function randomBase64Url(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
// Six chiffres sans biais (rejet des valeurs au-delà du multiple de 10^6).
export function randomSixDigits() {
  const limit = 4294967296 - (4294967296 % 1000000);
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return String(buf[0] % 1000000).padStart(6, "0");
  }
}
function randomRecoveryCode() {
  const out = [];
  const buf = new Uint8Array(8);
  crypto.getRandomValues(buf);
  for (const b of buf) out.push(RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]);
  return `${out.slice(0, 4).join("")}-${out.slice(4).join("")}`;
}
const normalizeRecovery = (value) => String(value || "").toUpperCase().replace(/[\s-]/g, "");
const isDeviceId = (value) => typeof value === "string" && DEVICE_ID_RE.test(value);

// Transaction générique : `fn` reçoit la valeur courante et renvoie la nouvelle valeur, ou undefined pour annuler.
async function tx(db, path, fn) {
  return db.ref(path).transaction(fn);
}

// Limite de débit par compartiment (ex. « send:uid », « ip:hash »). Renvoie true si l'action est autorisée.
export async function consumeRate(db, bucket, limit, windowMs, now) {
  let allowed = false;
  await tx(db, `${ROOT}/rates/${bucket}`, (cur) => {
    const within = cur && now - cur.windowStart < windowMs;
    const count = within ? cur.count : 0;
    if (count >= limit) { allowed = false; return undefined; }
    allowed = true;
    return { windowStart: within ? cur.windowStart : now, count: count + 1 };
  });
  return allowed;
}

// ---- Envoi du code -------------------------------------------------------------------------
export async function startChallenge({ db, key, now, uid, deviceId, email, ip, sendCode }) {
  if (!isDeviceId(deviceId)) throw new DeviceTrustError("DEVICE_ID_INVALID");
  if (!email) throw new DeviceTrustError("EMAIL_MISSING");
  const ipBucket = `ip_${sha256Hex(String(ip || "unknown")).slice(0, 32)}`;
  if (!await consumeRate(db, ipBucket, MAX_SENDS_PER_IP_HOUR, HOUR, now)) throw new DeviceTrustError("RATE_LIMITED_IP", { retryAfterMs: HOUR });

  let generated = null, blocked = null;
  await tx(db, `${ROOT}/challenges/${uid}`, (cur) => {
    generated = null; blocked = null;
    if (cur && cur.lastSentAt && now - cur.lastSentAt < RESEND_COOLDOWN_MS) {
      blocked = { code: "COOLDOWN", retryAfterMs: RESEND_COOLDOWN_MS - (now - cur.lastSentAt) };
      return undefined;
    }
    const windowOpen = cur && now - (cur.sendWindowStart || 0) < HOUR;
    const sends = windowOpen ? cur.sendCount : 0;
    if (sends >= MAX_SENDS_PER_HOUR) { blocked = { code: "RATE_LIMITED", retryAfterMs: HOUR }; return undefined; }
    const code = randomSixDigits();
    generated = code;
    const challengeId = randomBase64Url(12);
    return {
      id: challengeId, deviceId,
      codeMac: hmacHex(key, `challenge|${uid}|${deviceId}|${challengeId}|${code}`),
      createdAt: now, expiresAt: now + CODE_TTL_MS,
      attempts: 0, consumedAt: null,
      lastSentAt: now,
      sendWindowStart: windowOpen ? cur.sendWindowStart : now,
      sendCount: sends + 1
    };
  });
  if (blocked) throw new DeviceTrustError(blocked.code, { retryAfterMs: blocked.retryAfterMs });
  if (!generated) throw new DeviceTrustError("CHALLENGE_NOT_CREATED");

  try {
    await sendCode({ to: email, code: generated, expiresAt: now + CODE_TTL_MS });
  } catch {
    // Code non délivré : on supprime le défi pour éviter un code inconnu de l'utilisateur.
    await db.ref(`${ROOT}/challenges/${uid}`).remove().catch(() => {});
    throw new DeviceTrustError("MAIL_FAILED");
  }
  return { ok: true, expiresAt: now + CODE_TTL_MS };
}

// ---- Vérification du code : usage unique, lié à l'appareil, limité en tentatives ------------
export async function verifyChallenge({ db, key, now, uid, deviceId, code, label }) {
  if (!isDeviceId(deviceId)) throw new DeviceTrustError("DEVICE_ID_INVALID");
  if (!/^\d{6}$/.test(String(code || ""))) throw new DeviceTrustError("WRONG_CODE", { attemptsLeft: null });

  let outcome = null;
  await tx(db, `${ROOT}/challenges/${uid}`, (cur) => {
    outcome = null;
    if (!cur || cur.deviceId !== deviceId || cur.consumedAt) { outcome = { error: "NO_CHALLENGE" }; return undefined; }
    if (now > cur.expiresAt) { outcome = { error: "EXPIRED" }; return undefined; }
    if (cur.attempts >= MAX_CODE_ATTEMPTS) { outcome = { error: "LOCKED" }; return undefined; }
    const mac = hmacHex(key, `challenge|${uid}|${deviceId}|${cur.id}|${String(code)}`);
    if (safeEqualHex(mac, cur.codeMac)) {
      outcome = { ok: true };
      return { ...cur, consumedAt: now }; // marqué consommé dans la même transaction : pas de double validation
    }
    const attempts = cur.attempts + 1;
    outcome = { error: attempts >= MAX_CODE_ATTEMPTS ? "LOCKED" : "WRONG_CODE", attemptsLeft: Math.max(0, MAX_CODE_ATTEMPTS - attempts) };
    return { ...cur, attempts };
  });
  if (!outcome || !outcome.ok) throw new DeviceTrustError(outcome?.error || "NO_CHALLENGE", { attemptsLeft: outcome?.attemptsLeft });
  await db.ref(`${ROOT}/challenges/${uid}`).remove();
  return registerDevice({ db, now, uid, deviceId, label });
}

// ---- Enregistrement : le serveur ne garde que le hash du secret d'appareil -----------------
export async function registerDevice({ db, now, uid, deviceId, label }) {
  const devices = (await db.ref(`${ROOT}/devices/${uid}`).get()).val() || {};
  const active = Object.values(devices).filter(d => d && !d.revokedAt).length;
  if (!devices[deviceId] && active >= MAX_DEVICES) throw new DeviceTrustError("TOO_MANY_DEVICES");
  const deviceSecret = randomBase64Url(32);
  await db.ref(`${ROOT}/devices/${uid}/${deviceId}`).set({
    secretHash: sha256Hex(deviceSecret),
    label: String(label || "Appareil").replace(/[\u0000-\u001F<>]/g, "").slice(0, 80),
    createdAt: now, lastSeenAt: now, revokedAt: null
  });
  return { ok: true, deviceId, deviceSecret }; // affiché / stocké une seule fois côté navigateur (IndexedDB)
}

// ---- Autorisation d'une requête : appareil connu, secret valide, non révoqué, non expiré ---
export async function authorizeDevice({ db, now, uid, deviceId, deviceSecret }) {
  if (!isDeviceId(deviceId) || !deviceSecret) throw new DeviceTrustError("NOT_TRUSTED");
  const device = (await db.ref(`${ROOT}/devices/${uid}/${deviceId}`).get()).val();
  if (!device || device.revokedAt) throw new DeviceTrustError("NOT_TRUSTED");
  if (!safeEqualHex(sha256Hex(String(deviceSecret)), device.secretHash)) throw new DeviceTrustError("NOT_TRUSTED");
  if (now - (device.lastSeenAt || 0) > DEVICE_INACTIVITY_MS) {
    await db.ref(`${ROOT}/devices/${uid}/${deviceId}/revokedAt`).set(now).catch(() => {});
    throw new DeviceTrustError("DEVICE_EXPIRED");
  }
  if (now - (device.lastSeenAt || 0) > DEVICE_TOUCH_MS) {
    await db.ref(`${ROOT}/devices/${uid}/${deviceId}/lastSeenAt`).set(now).catch(() => {});
  }
  return { ok: true, deviceId };
}

// ---- Liste pour le membre : jamais de secret ni de hash -----------------------------------
export async function listDevices({ db, now, uid, currentDeviceId }) {
  const devices = (await db.ref(`${ROOT}/devices/${uid}`).get()).val() || {};
  return Object.entries(devices).map(([deviceId, d]) => ({
    deviceId,
    label: d.label || "Appareil",
    createdAt: d.createdAt || null,
    lastSeenAt: d.lastSeenAt || null,
    current: deviceId === currentDeviceId,
    active: !d.revokedAt && now - (d.lastSeenAt || 0) <= DEVICE_INACTIVITY_MS
  })).sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
}

// ---- Révocation par le membre (ou le Fondateur) --------------------------------------------
export async function revokeDevice({ db, now, uid, deviceId }) {
  if (!isDeviceId(deviceId)) throw new DeviceTrustError("DEVICE_ID_INVALID");
  const device = (await db.ref(`${ROOT}/devices/${uid}/${deviceId}`).get()).val();
  if (!device) throw new DeviceTrustError("DEVICE_NOT_FOUND");
  if (!device.revokedAt) await db.ref(`${ROOT}/devices/${uid}/${deviceId}/revokedAt`).set(now);
  return { ok: true };
}

// ---- Codes de récupération : 10 codes à usage unique, hachés avec la clé serveur ----------
export async function generateRecoveryCodes({ db, key, now, uid }) {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => randomRecoveryCode());
  const entries = codes.map(c => ({ mac: hmacHex(key, `recovery|${uid}|${normalizeRecovery(c)}`), usedAt: null }));
  await db.ref(`${ROOT}/recovery/${uid}`).set({ createdAt: now, codes: entries }); // remplace les anciens codes
  return { ok: true, codes }; // affichés une seule fois au membre
}

export async function consumeRecoveryCode({ db, key, now, uid, code, deviceId, label }) {
  if (!isDeviceId(deviceId)) throw new DeviceTrustError("DEVICE_ID_INVALID");
  if (!await consumeRate(db, `recovery_${uid}`, MAX_RECOVERY_ATTEMPTS_PER_HOUR, HOUR, now)) throw new DeviceTrustError("RATE_LIMITED", { retryAfterMs: HOUR });
  const set = (await db.ref(`${ROOT}/recovery/${uid}`).get()).val();
  if (!set || !Array.isArray(set.codes)) throw new DeviceTrustError("RECOVERY_INVALID");
  const mac = hmacHex(key, `recovery|${uid}|${normalizeRecovery(code)}`);
  const index = set.codes.findIndex(c => c && !c.usedAt && safeEqualHex(mac, c.mac));
  if (index < 0) throw new DeviceTrustError("RECOVERY_INVALID");
  let consumed = false;
  await tx(db, `${ROOT}/recovery/${uid}/codes/${index}`, (cur) => {
    consumed = false;
    if (!cur || cur.usedAt || cur.mac !== set.codes[index].mac) return undefined;
    consumed = true;
    return { ...cur, usedAt: now };
  });
  if (!consumed) throw new DeviceTrustError("RECOVERY_INVALID");
  const registered = await registerDevice({ db, now, uid, deviceId, label });
  return { ...registered, remaining: set.codes.filter((c, i) => i !== index && c && !c.usedAt).length };
}
