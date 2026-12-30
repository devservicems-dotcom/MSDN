// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { verifyFirebaseIdToken, type Jwk } from "@/lib/core/firebase-token";

const b64url = (b: Uint8Array | string) => Buffer.from(b).toString("base64url");
let keys: CryptoKeyPair;
let jwks: Jwk[];
const now = 1_800_000_000;
const projectId = "ms-digital-network";

async function sign(
  payload: object,
  header: object = { alg: "RS256", kid: "k1", typ: "JWT" },
  key = keys.privateKey,
) {
  const head = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head));
  return `${head}.${b64url(new Uint8Array(sig))}`;
}
const base = {
  aud: projectId,
  iss: `https://securetoken.google.com/${projectId}`,
  sub: "uid123",
  exp: now + 3600,
  iat: now - 10,
  email: "Membre@Example.com",
  email_verified: true,
};

beforeAll(async () => {
  keys = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  jwks = [{ kid: "k1", kty: "RSA", n: jwk.n ?? "", e: jwk.e ?? "" }];
});
const verify = (t: string) =>
  verifyFirebaseIdToken(t, { projectId, getJwks: async () => jwks, nowSeconds: now });

describe("vérification du compte MS DIGITAL NETWORK", () => {
  it("accepte un jeton valide et renvoie l'identité", async () => {
    expect(await verify(await sign(base))).toEqual({
      uid: "uid123",
      email: "membre@example.com",
      emailVerified: true,
    });
  });
  it("refuse un jeton d'un autre projet, expiré, ou d'un autre émetteur", async () => {
    await expect(verify(await sign({ ...base, aud: "autre-projet" }))).rejects.toThrow(
      /MS DIGITAL NETWORK/,
    );
    await expect(verify(await sign({ ...base, exp: now - 1 }))).rejects.toThrow(/expiré/);
    await expect(verify(await sign({ ...base, iss: "https://evil.example" }))).rejects.toThrow(
      /Émetteur/,
    );
  });
  it("refuse une signature falsifiée, une autre clé, ou l'algorithme « none »", async () => {
    const good = await sign(base);
    const [h, , s] = good.split(".");
    const forged = `${h}.${b64url(JSON.stringify({ ...base, sub: "admin" }))}.${s}`;
    await expect(verify(forged)).rejects.toThrow(/Signature/);
    const other = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    await expect(verify(await sign(base, undefined, other.privateKey))).rejects.toThrow(
      /Signature/,
    );
    await expect(
      verify(`${b64url(JSON.stringify({ alg: "none" }))}.${b64url(JSON.stringify(base))}.x`),
    ).rejects.toThrow(/Algorithme/);
    await expect(verify(await sign(base, { alg: "RS256", kid: "inconnue" }))).rejects.toThrow(
      /inconnue/,
    );
  });
});
