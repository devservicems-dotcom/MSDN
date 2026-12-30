// Envoi Web Push avec WebCrypto uniquement (compatible Cloudflare Workers).
// Standards : RFC 8291 (chiffrement aes128gcm), RFC 8188 (format du contenu), RFC 8292 (VAPID, ES256).
const enc = new TextEncoder();

export interface VapidKeys {
  subject: string;
  publicKey: string;
  privateKey: string;
}

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export function b64uToBytes(value: string): Uint8Array<ArrayBuffer> {
  const clean = value.replace(/\s/gu, "");
  const pad = "=".repeat((4 - (clean.length % 4)) % 4);
  const bin = atob((clean + pad).replace(/-/gu, "+").replace(/_/gu, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function bytesToB64u(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) {
    s += String.fromCharCode(b);
  }
  return btoa(s).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

function concat(...parts: Array<Uint8Array>): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

async function hmacSha256(
  keyBytes: Uint8Array<ArrayBuffer>,
  data: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
}

// En-tête Authorization VAPID (RFC 8292) pour l'origine du service push.
export async function vapidAuthorization(
  endpoint: string,
  vapid: VapidKeys,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const pub = b64uToBytes(vapid.publicKey);
  if (pub.length !== 65 || pub[0] !== 4) {
    throw new Error("Le service de notifications doit être vérifié avant de pouvoir activer les alertes.");
  }
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: vapid.privateKey,
      x: bytesToB64u(pub.slice(1, 33)),
      y: bytesToB64u(pub.slice(33, 65)),
      ext: true,
      key_ops: ["sign"],
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const header = bytesToB64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bytesToB64u(
    enc.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: nowSeconds + 12 * 3600,
        sub: vapid.subject,
      }),
    ),
  );
  const input = `${header}.${claims}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(input)),
  );
  return `vapid t=${input}.${bytesToB64u(sig)}, k=${vapid.publicKey}`;
}

// Chiffrement du message pour l'appareil abonné (RFC 8291 + RFC 8188, enregistrement unique).
export async function encryptPayload(
  payload: string,
  uaPublicB64u: string,
  authB64u: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = b64uToBytes(uaPublicB64u);
  const authSecret = b64uToBytes(authB64u);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) {
    throw new Error("Clé p256dh invalide");
  }
  if (authSecret.length < 16) {
    throw new Error("Clé auth invalide");
  }
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const uaKey = await crypto.subtle.importKey(
    "raw",
    uaPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, pair.privateKey, 256),
  );
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const ikm = await hmacSha256(
    prkKey,
    concat(enc.encode("WebPush: info\0"), uaPublic, asPublic, Uint8Array.of(1)),
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);
  const cek = (
    await hmacSha256(prk, concat(enc.encode("Content-Encoding: aes128gcm\0"), Uint8Array.of(1)))
  ).slice(0, 16);
  const nonce = (
    await hmacSha256(prk, concat(enc.encode("Content-Encoding: nonce\0"), Uint8Array.of(1)))
  ).slice(0, 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, [
    "encrypt",
  ]);
  const record = concat(enc.encode(payload), Uint8Array.of(2));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, record),
  );
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, Uint8Array.of(asPublic.length), asPublic, ciphertext);
}

/** Envoie le message à un appareil. Renvoie le code de réponse du service push. */
export async function sendWebPush(
  target: PushTarget,
  payload: string,
  vapid: VapidKeys,
  ttl: number = 3600,
): Promise<number> {
  const body = await encryptPayload(payload, target.keys.p256dh, target.keys.auth);
  const response = await fetch(target.endpoint, {
    method: "POST",
    headers: {
      TTL: String(ttl),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      Authorization: await vapidAuthorization(target.endpoint, vapid),
    },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  return response.status;
}
