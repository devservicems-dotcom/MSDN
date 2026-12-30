import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { completeWithFallback, configuredProviders } from "@/lib/ai-providers.server";

const KEYS = [
  "GROQ_API_KEY",
  "GEMINI_API_KEY",
  "GEMINI_API_KEYS",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_AI_API_TOKEN",
  "AI_PROVIDER_ORDER",
];
const messages = [{ role: "user" as const, content: "Bonjour" }];

describe("couche IA avec secours", () => {
  beforeEach(() => {
    for (const key of KEYS) {
      delete process.env[key];
    }
  });
  afterEach(() => {
    for (const key of KEYS) {
      delete process.env[key];
    }
  });

  it("n'annonce que les fournisseurs dont les clés sont présentes", () => {
    expect(configuredProviders()).toEqual([]);
    process.env["GEMINI_API_KEY"] = "g";
    expect(configuredProviders()).toEqual(["gemini"]);
    process.env["CLOUDFLARE_ACCOUNT_ID"] = "acc";
    expect(configuredProviders()).toEqual(["gemini"]);
    process.env["CLOUDFLARE_AI_API_TOKEN"] = "tok";
    expect(configuredProviders()).toEqual(["gemini", "cloudflare"]);
  });

  it("refuse clairement quand aucun fournisseur n'est configuré", async () => {
    await expect(completeWithFallback(messages, 100)).rejects.toThrow(/aucune clé/iu);
  });

  it("bascule sur le fournisseur suivant quand le premier échoue", async () => {
    process.env["GROQ_API_KEY"] = "a";
    process.env["GEMINI_API_KEY"] = "b";
    const tried: Array<string> = [];
    const result = await completeWithFallback(messages, 100, false, async (name) => {
      tried.push(name);
      if (name === "groq") {
        throw new Error("réseau");
      }
      return "Réponse";
    });
    expect(tried).toEqual(["groq", "gemini"]);
    expect(result).toEqual({ text: "Réponse", provider: "gemini" });
  });

  it("essaie chaque fournisseur une seule fois", async () => {
    process.env["GROQ_API_KEY"] = "a";
    process.env["GEMINI_API_KEY"] = "b";
    let calls = 0;
    await expect(
      completeWithFallback(messages, 100, false, async () => {
        calls += 1;
        throw new Error("panne");
      }),
    ).rejects.toThrow(/indisponible/u);
    expect(calls).toBe(2);
  });

  it("respecte l'ordre demandé par AI_PROVIDER_ORDER", () => {
    process.env["GROQ_API_KEY"] = "a";
    process.env["GEMINI_API_KEY"] = "b";
    process.env["AI_PROVIDER_ORDER"] = "gemini,groq";
    expect(configuredProviders()).toEqual(["gemini", "groq"]);
  });
});
