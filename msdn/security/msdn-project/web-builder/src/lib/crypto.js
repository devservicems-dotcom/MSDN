// Chiffrement AES-GCM des secrets de projet. La clé vient du secret Cloudflare SECRETS_KEY.
import { ApiError, b64url, fromB64url, utf8 } from "./util.js";

async function key(env) {
  const master = String(env.SECRETS_KEY || "");
  if (master.length < 32) throw new ApiError(503, "Le coffre des secrets n’est pas encore activé par l’administrateur.", "SECRETS_NOT_CONFIGURED");
  const digest = await crypto.subtle.digest("SHA-256", utf8(master));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptValue(env, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(env), utf8(plain)));
  return `v1.${b64url(iv)}.${b64url(data)}`;
}

export async function decryptValue(env, stored) {
  const [v, iv, data] = String(stored).split(".");
  if (v !== "v1") throw new ApiError(500, "Secret illisible.", "BAD_SECRET");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv) }, await key(env), fromB64url(data));
  return new TextDecoder().decode(plain);
}
