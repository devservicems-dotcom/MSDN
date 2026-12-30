// Envoi Web Push sans dépendance Node (WebCrypto uniquement), compatible Cloudflare Workers.
// Standards : RFC 8291 (chiffrement aes128gcm du message), RFC 8188 (format du contenu), RFC 8292 (VAPID, ES256).
const enc = new TextEncoder();

export function b64uToBytes(s) {
  const clean = String(s || "").replace(/\s/g, "");
  const pad = "=".repeat((4 - (clean.length % 4)) % 4);
  const bin = atob((clean + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
export function bytesToB64u(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function hmacSha256(keyBytes, data) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
}

// Clé privée VAPID (32 octets) + clé publique (65 octets non compressés) -> clé de signature ES256.
async function vapidSigningKey(publicKey, privateKey) {
  const pub = b64uToBytes(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY invalide");
  const jwk = { kty: "EC", crv: "P-256", d: privateKey, x: bytesToB64u(pub.slice(1, 33)), y: bytesToB64u(pub.slice(33, 65)), ext: true, key_ops: ["sign"] };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

// En-tête Authorization VAPID (RFC 8292) pour l'origine du service push.
export async function vapidAuthorization(endpoint, { subject, publicKey, privateKey }, nowSeconds = Math.floor(Date.now() / 1000)) {
  const header = bytesToB64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bytesToB64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSeconds + 12 * 3600, sub: subject })));
  const input = `${header}.${claims}`;
  const key = await vapidSigningKey(publicKey, privateKey);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(input)));
  return `vapid t=${input}.${bytesToB64u(sig)}, k=${publicKey}`;
}

// Chiffrement du message pour l'abonné (RFC 8291 + RFC 8188, enregistrement unique).
export async function encryptPayload(payload, uaPublicB64u, authB64u) {
  const uaPublic = b64uToBytes(uaPublicB64u);
  const authSecret = b64uToBytes(authB64u);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("Clé p256dh invalide");
  if (authSecret.length < 16) throw new Error("Clé auth invalide");

  const asPair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", asPair.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, asPair.privateKey, 256));

  // RFC 8291 §3.3 : IKM dérivé du secret ECDH et de l'authentification de l'abonné.
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concat(enc.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hmacSha256(prkKey, concat(keyInfo, Uint8Array.of(1)));

  // RFC 8188 §2.2 : clé de contenu et nonce.
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);
  const cek = (await hmacSha256(prk, concat(enc.encode("Content-Encoding: aes128gcm\0"), Uint8Array.of(1)))).slice(0, 16);
  const nonce = (await hmacSha256(prk, concat(enc.encode("Content-Encoding: nonce\0"), Uint8Array.of(1)))).slice(0, 12);

  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const record = concat(enc.encode(String(payload)), Uint8Array.of(2)); // 0x02 = dernier enregistrement
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, record));

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, Uint8Array.of(asPublic.length), asPublic, ciphertext);
}

// Envoi d'une notification à un abonnement. Lève une erreur porteuse de statusCode si le service refuse.
export async function sendWebPush(subscription, payload, { ttl = 3600, vapid }) {
  const body = await encryptPayload(payload, subscription.keys.p256dh, subscription.keys.auth);
  const res = await fetch(subscription.endpoint, {
    method: "POST",
    headers: {
      TTL: String(ttl),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      Authorization: await vapidAuthorization(subscription.endpoint, vapid),
    },
    body,
  });
  if (res.status >= 200 && res.status < 300) return { statusCode: res.status };
  const error = new Error(`Service push : erreur ${res.status}`);
  error.statusCode = res.status;
  error.body = (await res.text().catch(() => "")).slice(0, 180);
  error.hint = pushErrorHint(res.status);
  throw error;
}

// Vérifie que la clé privée correspond bien à la clé publique (signature test + vérification).
export async function vapidKeysMatch(publicKey, privateKey) {
  try {
    const pub = b64uToBytes(publicKey);
    if (pub.length !== 65 || pub[0] !== 4) return false;
    const signer = await vapidSigningKey(publicKey, privateKey);
    const probe = enc.encode("msdn-vapid-check");
    const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer, probe));
    const verifier = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: bytesToB64u(pub.slice(1, 33)), y: bytesToB64u(pub.slice(33, 65)), ext: true, key_ops: ["verify"] }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifier, sig, probe);
  } catch { return false; }
}

// Empreinte courte d'une clé publique VAPID : permet de vérifier que les deux Workers utilisent la même clé.
export async function vapidFingerprint(publicKey) {
  const key = String(publicKey || "").trim();
  if (!key) return "";
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(key)));
  return Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Empreinte non réversible du sujet VAPID ; compare les deux Workers sans exposer la valeur configurée.
export async function vapidSubjectFingerprint(subject) {
  const value = String(subject || "").trim();
  if (!value) return "";
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value)));
  return Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Explication lisible d'un refus du service Push.
export function pushErrorHint(status) {
  const s = Number(status);
  if (s === 401 || s === 403) return "Le service Push a refusé l’authentification VAPID. Vérifie que VAPID_PUBLIC_KEY correspond sur les deux Workers et que VAPID_PRIVATE_KEY correspond à cette clé publique, puis réabonne cet appareil aux notifications.";
  if (s === 400) return "Requête refusée par le service Push (format du message ou des en-têtes).";
  if (s === 413) return "Message trop volumineux pour le service Push.";
  if (s === 429) return "Trop de notifications envoyées au service Push. Réessaie plus tard.";
  if (s >= 500) return "Service Push temporairement indisponible. Réessaie plus tard.";
  return "";
}
