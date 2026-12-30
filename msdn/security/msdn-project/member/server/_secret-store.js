// Stockage chiffré des clés API saisies dans les paramètres (AES-GCM).
// La clé maître est la variable secrète Cloudflare SETTINGS_ENCRYPTION_KEY (32 caractères minimum).
// Sans clé maître, rien n'est enregistré ; la valeur n'est jamais renvoyée au navigateur.
import { getDatabase } from "./_cloudflare-database.js";
const enc = new TextEncoder(), dec = new TextDecoder();
const SECRET_ROOT = "msdn/v3/secrets";
const b64 = (u8) => { let s = ""; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0));

async function aesKey() {
  const master = (process.env.SETTINGS_ENCRYPTION_KEY || process.env.SECRETS_ENCRYPTION_KEY || "").trim();
  if (master.length < 32) return null;
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(master));
  return crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
export async function canStoreSecrets() { return !!(await aesKey()); }

export async function saveSecret(app, name, value) {
  const key = await aesKey();
  if (!key) throw new Error("SETTINGS_ENCRYPTION_KEY ou SECRETS_ENCRYPTION_KEY absente ou trop courte (32 caractères minimum).");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(String(value))));
  const last4 = String(value).slice(-4);
  await getDatabase(app).ref(`${SECRET_ROOT}/${name}`).set({ iv: b64(iv), data: b64(ct), last4, updatedAt: Date.now() });
}

export async function deleteSecret(app, name) {
  await getDatabase(app).ref(`${SECRET_ROOT}/${name}`).remove();
}

export async function readSecret(app, name) {
  const rec = (await getDatabase(app).ref(`${SECRET_ROOT}/${name}`).get()).val();
  if (!rec || !rec.iv || !rec.data) return null;
  const key = await aesKey();
  if (!key) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(rec.iv) }, key, unb64(rec.data));
    return dec.decode(pt);
  } catch { return null; }
}

export async function secretStatus(app, name) {
  const rec = (await getDatabase(app).ref(`${SECRET_ROOT}/${name}`).get()).val();
  return rec && rec.last4 ? { stored: true, last4: String(rec.last4), updatedAt: Number(rec.updatedAt) || 0 } : { stored: false };
}

// Clé Chariow : valeur enregistrée (chiffrée) en priorité, sinon variable Cloudflare CHARIOW_API_KEY.
export async function chariowKey(app) {
  const stored = await readSecret(app, "chariow");
  if (stored) return stored;
  return (process.env.CHARIOW_API_KEY || "").trim();
}
