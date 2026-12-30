// La session TOTP du Fondateur est vérifiée dans Firebase partagé.
// Le secret reste uniquement sur le Worker Fondateur : Membres applique toujours le verrouillage.
export const FOUNDER_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
const DB_ROOT = "msdn/v3";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export async function sessionOpen(db, uid, now = Date.now()) {
  return Number((await db.ref(`${DB_ROOT}/security/totpSessions/${uid}/until`).get()).val()) > now;
}

// Le Fondateur doit avoir ouvert une session TOTP sur le Worker Fondateur.
// Fail closed : l'absence de secret local sur Membres ne désactive jamais le contrôle.
export async function enforceTotp(db, uid, now = Date.now()) {
  if (uid !== FOUNDER_UID) return null;
  if (await sessionOpen(db, uid, now)) return null;
  return json({ ok: false, code: "TOTP_REQUIRED", message: "Code de double authentification requis." }, 403);
}

// Génération du secret TOTP (base32, 160 bits) et de l'URI otpauth pour les applications d'authentification.
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function generateSecret() {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}
export function otpauthUri(secret, label = "Fondateur", issuer = "MS Digital Network") {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(label)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
