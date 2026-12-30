import { strToU8, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import { scheduleDates } from "@/lib/growth/actions.server";
import { automationInterval } from "@/lib/growth/automation.server";
import { cleanAiText, cleanAiValue } from "@/lib/growth/ai.server";
import { aiModel, fitPrompt, parseJson } from "@/lib/growth/ai.server";
import { resourceTypeFor, signParams } from "@/lib/growth/cloudinary.server";
import { decodeDoc, encodeDoc } from "@/lib/growth/fire.server";
import { extractFile } from "@/lib/growth/extract.server";
import { normalizeTelegramText, splitText, toTelegramHtml } from "@/lib/growth/telegram.server";

describe("programmation de la diffusion", () => {
  it("espace les publications selon la fréquence choisie", () => {
    const start = Date.UTC(2027, 0, 4, 8, 0);
    const hour = 3600 * 1000;
    expect(scheduleDates(start, 3, "daily")).toEqual([start, start + 24 * hour, start + 48 * hour]);
    expect(scheduleDates(start, 3, "twice_daily")).toEqual([
      start,
      start + 12 * hour,
      start + 24 * hour,
    ]);
    expect(scheduleDates(start, 2, "weekly")).toEqual([start, start + 168 * hour]);
  });
});


describe("planificateur IA en arrière-plan", () => {
  it("applique des fréquences de publication raisonnables", () => {
    expect(automationInterval("daily")).toBe(24 * 60 * 60 * 1000);
    expect(automationInterval("twice_weekly")).toBe(84 * 60 * 60 * 1000);
    expect(automationInterval("weekly")).toBe(7 * 24 * 60 * 60 * 1000);
  });
  it("retire les astérisques et le Markdown sans supprimer les émojis", () => {
    expect(cleanAiText("**Bonjour**\n\n- Étape 1\n🚀 Avance !")).toBe("Bonjour\n\n• Étape 1\n🚀 Avance !");
  });
  it("nettoie aussi les textes imbriqués dans les réponses JSON des assistants", () => {
    expect(cleanAiValue({ title: "**Guide**", sections: [{ body: "*Étape 1*\n💡 Exemple" }] })).toEqual({
      title: "Guide",
      sections: [{ body: "Étape 1\n💡 Exemple" }],
    });
  });
});

describe("texte envoyé à Telegram", () => {
  it("ne dépasse jamais la limite d'un message", () => {
    const text = Array.from(
      { length: 400 },
      (_, i) => `Paragraphe ${i} avec un peu de texte.`,
    ).join("\n\n");
    const parts = splitText(text);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(3900);
    expect(parts.join(" ").replaceAll(/\s+/g, " ")).toBe(text.replaceAll(/\s+/g, " "));
  });
  it("protège les caractères spéciaux et garde le gras", () => {
    expect(toTelegramHtml("**Prix** < 5 000 & plus")).toBe("<b>Prix</b> &lt; 5 000 &amp; plus");
  });
  it("retire les décorations inutiles mais conserve les émojis", () => {
    expect(normalizeTelegramText("*** Offre spéciale ***\n\n---\n🚀 Lance-toi !")).toBe(
      "*** Offre spéciale ***\n🚀 Lance-toi !",
    );
    expect(toTelegramHtml("*** Offre spéciale ***\n🚀 Lance-toi !")).not.toContain("*");
  });
});

describe("réponse de l'IA", () => {
  it("lit un JSON entouré de texte ou d'un bloc de code", () => {
    expect(parseJson<{ a: number }>('Voici :\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(parseJson("pas de json")).toBeNull();
  });
});

describe("lecture d'une archive ZIP", () => {
  it("lit les documents pris en charge et ignore les fichiers dangereux", async () => {
    const zip = zipSync({
      "cours/chapitre1.txt": strToU8("Chapitre 1 : la cible."),
      "virus.exe": strToU8("MZ"),
      "script.sh": strToU8("rm -rf /"),
      "../evasion.txt": strToU8("hors dossier"),
    });
    const result = await extractFile("ressources.zip", "application/zip", zip);
    expect(result.category).toBe("zip");
    expect(result.entries).toEqual(["cours/chapitre1.txt"]);
    expect(result.text).toContain("Chapitre 1 : la cible.");
    expect(result.ignored).toEqual(
      expect.arrayContaining(["virus.exe", "script.sh", "../evasion.txt"]),
    );
    expect(result.text).not.toContain("rm -rf");
  });
});

describe("modèle IA", () => {
  it("déclare Claude Opus 5.5 comme modèle Lovable et garde Groq comme repli", async () => {
    const { DEFAULT_GROQ_MODEL, DEFAULT_LOVABLE_MODEL } = await import("@/lib/growth/types");
    expect(DEFAULT_LOVABLE_MODEL).toBe("claude-opus-5-5");
    expect(DEFAULT_GROQ_MODEL).toBe("openai/gpt-oss-20b");
    // Le test ne doit pas dépendre des clés présentes sur la machine qui l'exécute.
    vi.stubEnv("AI_PROVIDER", "");
    vi.stubEnv("LOVABLE_API_KEY", "");
    vi.stubEnv("LOVABLE_MODEL", "");
    vi.stubEnv("GROQ_MODEL", "");
    vi.stubEnv("GROQ_API_KEY", "test");
    expect(aiModel()).toBe("openai/gpt-oss-20b");
    vi.stubEnv("LOVABLE_API_KEY", "test");
    expect(aiModel()).toBe("claude-opus-5-5");
    vi.unstubAllEnvs();
  });
  it("raccourcit un long texte en gardant le début et les consignes de la fin", () => {
    const text = `DEBUT${"x".repeat(20_000)}CONSIGNES-FINALES`;
    const short = fitPrompt(text, 4000);
    expect(short.length).toBeLessThan(4200);
    expect(short.startsWith("DEBUT")).toBe(true);
    expect(short.endsWith("CONSIGNES-FINALES")).toBe(true);
    expect(fitPrompt("court", 4000)).toBe("court");
  });
});

describe("Realtime Database : écriture et relecture des champs", () => {
  it("conserve tableaux, objets vides, null et nombres à l'identique", () => {
    const doc = {
      title: "Formation",
      count: 3,
      paused: false,
      scheduledAt: null,
      tags: [],
      lessons: ["a", "b"],
      nested: { empty: [], list: [1, 2] },
      id: "ignoré",
    };
    const stored = encodeDoc(doc);
    expect(stored["id"]).toBeUndefined();
    expect(stored["title"]).toBe("Formation");
    expect(stored["count"]).toBe(3);
    expect(typeof stored["tags"]).toBe("string");
    const back = decodeDoc(JSON.parse(JSON.stringify(stored)), "abc");
    expect(back).toEqual({
      title: "Formation",
      count: 3,
      paused: false,
      scheduledAt: null,
      tags: [],
      lessons: ["a", "b"],
      nested: { empty: [], list: [1, 2] },
      id: "abc",
    });
  });
});

describe("Cloudinary", () => {
  it("signe les paramètres triés suivis du secret (SHA-1)", async () => {
    const { createHash } = await import("node:crypto");
    const expected = createHash("sha1")
      .update("public_id=sample_image&timestamp=1315060510abcd")
      .digest("hex");
    expect(await signParams({ timestamp: "1315060510", public_id: "sample_image" }, "abcd")).toBe(
      expected,
    );
  });
  it("range les fichiers selon leur type", () => {
    expect(resourceTypeFor("cours.pdf", "application/pdf")).toBe("raw");
    expect(resourceTypeFor("logo.png", "image/png")).toBe("image");
    expect(resourceTypeFor("clip.mp4", "video/mp4")).toBe("video");
  });
});
