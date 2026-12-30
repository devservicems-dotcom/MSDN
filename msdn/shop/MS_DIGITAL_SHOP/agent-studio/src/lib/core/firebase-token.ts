// Vérification côté serveur d'un jeton d'identité Firebase (compte MS DIGITAL NETWORK).
export interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}
export interface FirebaseIdentity {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}
export class TokenError extends Error {}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function decodeJson(part: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(b64urlToBytes(part)));
    if (typeof v === "object" && v !== null) return v as Record<string, unknown>;
  } catch {
    /* ignore */
  }
  throw new TokenError("Jeton illisible.");
}

export const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

export async function verifyFirebaseIdToken(
  token: string,
  opts: { projectId: string; getJwks: () => Promise<Jwk[]>; nowSeconds?: number },
): Promise<FirebaseIdentity> {
  const parts = token.split(".");
  const [h, p, s] = parts;
  if (parts.length !== 3 || !h || !p || !s) throw new TokenError("Jeton mal formé.");
  const header = decodeJson(h);
  const payload = decodeJson(p);
  if (header["alg"] !== "RS256" || typeof header["kid"] !== "string")
    throw new TokenError("Algorithme de signature refusé.");
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (payload["aud"] !== opts.projectId)
    throw new TokenError("Ce jeton n'a pas été émis pour MS DIGITAL NETWORK.");
  if (payload["iss"] !== `https://securetoken.google.com/${opts.projectId}`)
    throw new TokenError("Émetteur du jeton invalide.");
  if (typeof payload["exp"] !== "number" || payload["exp"] <= now)
    throw new TokenError("Jeton expiré.");
  if (typeof payload["iat"] !== "number" || payload["iat"] > now + 300)
    throw new TokenError("Date d'émission invalide.");
  if (typeof payload["sub"] !== "string" || !payload["sub"] || payload["sub"].length > 128)
    throw new TokenError("Identifiant de membre absent.");
  const jwk = (await opts.getJwks()).find((k) => k.kid === header["kid"]);
  if (!jwk) throw new TokenError("Clé de signature inconnue.");
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlToBytes(s),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!ok) throw new TokenError("Signature invalide.");
  return {
    uid: payload["sub"],
    email: typeof payload["email"] === "string" ? payload["email"].toLowerCase() : null,
    emailVerified: payload["email_verified"] === true,
  };
}
