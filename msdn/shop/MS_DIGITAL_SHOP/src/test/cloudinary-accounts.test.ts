import { describe, expect, it } from "vitest";

import { decryptStoredSecret, firstStoredAccount } from "@/lib/cloudinary-accounts.server";

const MASTER = "0123456789abcdef0123456789abcdef-master";

function b64(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (b) => String.fromCodePoint(b)).join(""));
}

// Same scheme as the MSDN member/founder secret store: AES-GCM, key = SHA-256(master).
async function encrypt(value: string): Promise<{ iv: string; data: string }> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(MASTER));
  const key = await crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value)),
  );
  return { iv: b64(iv), data: b64(cipher) };
}

describe("Cloudinary accounts saved in the Founder settings", () => {
  it("reads the account the Founder saved, so the shop uploads to Cloudinary", async () => {
    const saved = JSON.stringify([{ cloudName: "msdn", apiKey: "123456", apiSecret: "s3cret" }]);
    const { iv, data } = await encrypt(saved);
    const json = await decryptStoredSecret(MASTER, iv, data);
    expect(json).toBe(saved);
    expect(firstStoredAccount(json ?? "")).toEqual({
      cloudName: "msdn",
      apiKey: "123456",
      apiSecret: "s3cret",
    });
  });

  it("refuses a wrong or too short master key", async () => {
    const { iv, data } = await encrypt("[]");
    expect(await decryptStoredSecret("short", iv, data)).toBeNull();
    expect(await decryptStoredSecret(`${MASTER}-other`, iv, data)).toBeNull();
  });

  it("skips incomplete accounts and unreadable lists", () => {
    expect(firstStoredAccount("not json")).toBeNull();
    expect(firstStoredAccount("{}")).toBeNull();
    expect(
      firstStoredAccount(
        JSON.stringify([{ cloudName: "x" }, { cloudName: "b", apiKey: "k", apiSecret: "s" }]),
      ),
    ).toEqual({ cloudName: "b", apiKey: "k", apiSecret: "s" });
  });
});
