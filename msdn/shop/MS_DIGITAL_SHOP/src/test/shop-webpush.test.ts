import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  b64uToBytes,
  bytesToB64u,
  encryptPayload,
  vapidAuthorization,
} from "@/lib/shop-webpush.server";

describe("alertes du téléphone (Web Push)", () => {
  it("chiffre le message pour que seul l'appareil abonné puisse le lire", async () => {
    const device = createECDH("prime256v1");
    device.generateKeys();
    const auth = randomBytes(16);
    const body = Buffer.from(
      await encryptPayload(
        JSON.stringify({ title: "Commande payée" }),
        bytesToB64u(device.getPublicKey()),
        bytesToB64u(auth),
      ),
    );
    const salt = body.subarray(0, 16);
    const idLength = body[20] ?? 0;
    const senderKey = body.subarray(21, 21 + idLength);
    const cipher = body.subarray(21 + idLength);
    const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
    const ikm = hmac(
      hmac(auth, device.computeSecret(senderKey)),
      Buffer.concat([
        Buffer.from("WebPush: info\0"),
        device.getPublicKey(),
        senderKey,
        Buffer.from([1]),
      ]),
    );
    const prk = hmac(salt, ikm);
    const cek = hmac(
      prk,
      Buffer.concat([Buffer.from("Content-Encoding: aes128gcm\0"), Buffer.from([1])]),
    ).subarray(0, 16);
    const nonce = hmac(
      prk,
      Buffer.concat([Buffer.from("Content-Encoding: nonce\0"), Buffer.from([1])]),
    ).subarray(0, 12);
    const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
    decipher.setAuthTag(cipher.subarray(cipher.length - 16));
    const plain = Buffer.concat([
      decipher.update(cipher.subarray(0, cipher.length - 16)),
      decipher.final(),
    ]);
    expect(plain.subarray(0, plain.length - 1).toString("utf8")).toBe('{"title":"Commande payée"}');
    expect(plain[plain.length - 1]).toBe(2);
  });

  it("signe l'envoi avec la clé de la boutique pour le bon service", async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const publicKey = bytesToB64u(
      new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
    );
    const header = await vapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc",
      { subject: "mailto:support@msdigitalnetwork.site", publicKey, privateKey: jwk.d ?? "" },
      1_800_000_000,
    );
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/u.exec(header);
    expect(match).not.toBeNull();
    const [, head = "", claims = "", signature = "", key = ""] = match ?? [];
    expect(key).toBe(publicKey);
    const decoded: unknown = JSON.parse(Buffer.from(b64uToBytes(claims)).toString("utf8"));
    expect(decoded).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: 1_800_000_000 + 12 * 3600,
      sub: "mailto:support@msdigitalnetwork.site",
    });
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pair.publicKey,
      b64uToBytes(signature),
      new TextEncoder().encode(`${head}.${claims}`),
    );
    expect(valid).toBe(true);
  });
});
