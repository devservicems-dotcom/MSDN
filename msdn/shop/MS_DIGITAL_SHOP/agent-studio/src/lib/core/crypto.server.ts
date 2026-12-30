// Chiffrement AES-256-GCM des clés et secrets des utilisateurs (WebCrypto, compatible Workers).
import { getCloudflareEnv } from "../cloudflare/env.server";
const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function importKey(material: string): Promise<CryptoKey> {
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(material));
  return crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptSecret(plain: string, material: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const key = await importKey(material);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plain));
  return `v1.${toB64(iv)}.${toB64(new Uint8Array(ct))}`;
}

export async function decryptSecret(stored: string, material: string): Promise<string> {
  const parts = stored.split(".");
  const iv = parts[1];
  const ct = parts[2];
  if (parts[0] !== "v1" || !iv || !ct) throw new Error("Format de secret inconnu");
  const key = await importKey(material);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, key, fromB64(ct));
  return dec.decode(pt);
}

/** Indice affichable : jamais plus que les 4 derniers caractères. */
export function keyHint(secret: string): string {
  const s = secret.trim();
  if (s.length < 8) return "••••";
  return `••••${s.slice(-4)}`;
}

export function getKeyMaterial(): string {
  const m = getCloudflareEnv().SECRETS_ENCRYPTION_KEY;
  if (!m || m.length < 16)
    throw new Error("SECRETS_ENCRYPTION_KEY n'est pas configurée sur le serveur.");
  return m;
}

/** Retire toute occurrence d'un secret d'un texte destiné aux journaux ou à l'interface. */
export function redact(text: string, secrets: (string | null | undefined)[]): string {
  let out = text;
  for (const s of secrets) {
    if (s && s.length >= 6) out = out.split(s).join("[secret masqué]");
  }
  return out;
}
