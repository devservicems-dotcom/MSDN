// Vérifie qu'une clé publique VAPID et une clé privée forment une paire, AVANT de les mettre sur Cloudflare.
// Usage : VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... node scripts/vapid-check.mjs
// Même contrôle que le Worker (signature puis vérification), sans dépendance externe.
import { pathToFileURL } from "node:url";

const b64uToBytes = (s) => new Uint8Array(Buffer.from(String(s || "").replace(/\s/g, ""), "base64url"));
const bytesToB64u = (b) => Buffer.from(b).toString("base64url");

export async function checkVapidPair(publicKey, privateKey) {
  const pub = String(publicKey || "").trim();
  const priv = String(privateKey || "").trim();
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(pub)) return { ok: false, reason: "Clé publique : format invalide (87 caractères attendus, base64url)." };
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(priv)) return { ok: false, reason: "Clé privée : format invalide (43 caractères attendus, base64url)." };
  try {
    const bytes = b64uToBytes(pub);
    if (bytes.length !== 65 || bytes[0] !== 4) return { ok: false, reason: "Clé publique : elle doit commencer par un point non compressé (65 octets)." };
    const signer = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: priv, x: bytesToB64u(bytes.slice(1, 33)), y: bytesToB64u(bytes.slice(33, 65)), ext: true, key_ops: ["sign"] }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const probe = new TextEncoder().encode("msdn-vapid-check");
    const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer, probe));
    const verifier = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: bytesToB64u(bytes.slice(1, 33)), y: bytesToB64u(bytes.slice(33, 65)), ext: true, key_ops: ["verify"] }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const match = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifier, sig, probe);
    return match ? { ok: true } : { ok: false, reason: "La clé privée ne correspond pas à cette clé publique. Génère une nouvelle paire et enregistre les deux." };
  } catch {
    // WebCrypto refuse souvent d’importer une clé privée qui ne correspond pas à la clé publique : c’est un désaccord de paire.
    return { ok: false, reason: "La clé privée ne correspond pas à cette clé publique. Génère une nouvelle paire et enregistre les deux." };
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await checkVapidPair(process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  if (result.ok) console.log("Paire VAPID valide : tu peux la mettre sur les Workers Fondateur ET Membres.");
  else { console.error("Paire VAPID invalide : " + result.reason); process.exitCode = 1; }
}
