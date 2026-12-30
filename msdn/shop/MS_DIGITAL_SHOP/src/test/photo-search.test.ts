import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanPhotoWords, geminiPhotoKeywords, photoFallbackReady } from "@/lib/ai-providers.server";
import { ALL_PAY_BRANDS, PAY_LOGO_DIR, PAY_MEANS } from "@/lib/payment-means";
import { existsSync } from "node:fs";

const PHOTO = "data:image/jpeg;base64,AAAA";

describe("recherche par photo sans la passerelle", () => {
  beforeEach(() => {
    delete process.env["GEMINI_API_KEY"];
    delete process.env["GEMINI_API_KEYS"];
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env["GEMINI_API_KEY"];
  });

  it("n'est proposée que si une clé Google est présente", () => {
    expect(photoFallbackReady()).toBe(false);
    process.env["GEMINI_API_KEY"] = "g";
    expect(photoFallbackReady()).toBe(true);
  });

  it("envoie la photo et ne garde que des mots simples", async () => {
    process.env["GEMINI_API_KEY"] = "g";
    const fetchMock = vi.fn(async () =>
      Response.json({ candidates: [{ content: { parts: [{ text: "Sac, cuir marron !" }] } }] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await geminiPhotoKeywords(PHOTO)).toBe("Sac cuir marron");
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as {
      contents: Array<{ parts: Array<{ inline_data?: { mime_type: string; data: string } }> }>;
    };
    expect(sent.contents[0]?.parts[1]?.inline_data).toEqual({ mime_type: "image/jpeg", data: "AAAA" });
  });

  it("refuse ce qui n'est pas une photo", async () => {
    process.env["GEMINI_API_KEY"] = "g";
    await expect(geminiPhotoKeywords("data:text/html;base64,AAAA")).rejects.toThrow();
  });

  it("nettoie la ponctuation", () => {
    expect(cleanPhotoWords("  Chaussure - sport, rouge.\n")).toBe("Chaussure - sport rouge");
  });
});

describe("logos officiels des moyens de paiement", () => {
  it("chaque moyen affiché a son fichier de logo dans la boutique", () => {
    expect(PAY_LOGO_DIR).toBe("/shop/logos/payment");
    for (const brand of ALL_PAY_BRANDS) {
      expect(existsSync(`public/logos/payment/${brand.file}`), brand.file).toBe(true);
    }
    for (const mean of PAY_MEANS) {
      if (mean.logo !== "") {
        expect(existsSync(`public${mean.logo.replace(/^\/shop/u, "")}`), mean.logo).toBe(true);
      }
    }
  });

  it("ne propose aucune carte bancaire", () => {
    expect(ALL_PAY_BRANDS.map((b) => b.label).join(" ")).not.toMatch(/visa|mastercard|carte/iu);
  });
});
