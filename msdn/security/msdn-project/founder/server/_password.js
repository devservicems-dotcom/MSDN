// Mots de passe des cofondateurs : jamais stockés en clair. Hachage scrypt + sel aléatoire.
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";

const N = 16384, R = 8, P = 1, KEYLEN = 64;

export function validateUsername(u) {
  const v = String(u || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(v)) return { ok: false, code: "USERNAME", message: "Identifiant : 3 à 30 caractères (lettres, chiffres, point, tiret ou underscore)." };
  return { ok: true, username: v };
}

export function validatePassword(pw, username = "") {
  const p = String(pw || "");
  if (p.length < 10) return { ok: false, code: "PASSWORD_SHORT", message: "Mot de passe : au moins 10 caractères." };
  if (p.length > 128) return { ok: false, code: "PASSWORD_LONG", message: "Mot de passe trop long." };
  if (username && p.toLowerCase() === String(username).toLowerCase()) return { ok: false, code: "PASSWORD_WEAK", message: "Le mot de passe ne doit pas être identique à l'identifiant." };
  return { ok: true };
}

export function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = scryptSync(String(pw), salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export function verifyPassword(pw, stored) {
  try {
    const [alg, n, r, p, saltB64, keyB64] = String(stored || "").split("$");
    if (alg !== "scrypt") return false;
    const key = scryptSync(String(pw), Buffer.from(saltB64, "base64"), Buffer.from(keyB64, "base64").length, { N: Number(n), r: Number(r), p: Number(p) });
    const expected = Buffer.from(keyB64, "base64");
    return key.length === expected.length && timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}
