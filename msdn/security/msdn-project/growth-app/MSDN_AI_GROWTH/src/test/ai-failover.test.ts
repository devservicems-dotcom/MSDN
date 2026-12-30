import { afterEach, describe, expect, it, vi } from "vitest";
import { aiProvider, aiModel, groqChat } from "@/lib/growth/ai.server";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("bascule Groq vers Gemini 2.5 Flash", () => {
  it("choisit Groq comme fournisseur principal et Gemini 2.5 comme secours", () => {
    vi.stubEnv("AI_PROVIDER", "groq");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    vi.stubEnv("GROQ_MODEL", "openai/gpt-oss-20b");
    vi.stubEnv("GEMINI_API_KEY", "gemini-test-key");
    vi.stubEnv("GEMINI_FALLBACK_MODEL", "");
    expect(aiProvider()).toBe("groq");
    expect(aiModel()).toBe("openai/gpt-oss-20b");
  });

  it("passe sur Gemini 2.5 Flash dès que Groq renvoie 429", async () => {
    vi.stubEnv("AI_PROVIDER", "groq");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    vi.stubEnv("GROQ_MODEL", "openai/gpt-oss-20b");
    vi.stubEnv("GEMINI_API_KEY", "gemini-test-key");
    vi.stubEnv("GEMINI_FALLBACK_MODEL", "");

    const calls: Array<{ url: string; key: string | null; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      calls.push({ url, key: headers.get("x-goog-api-key") ?? headers.get("authorization"), body });
      if (url.includes("api.groq.com")) {
        return new Response(JSON.stringify({ error: { message: "rate limit exceeded" } }), { status: 429 });
      }
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "Formation générée" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 34 },
      }), { status: 200 });
    }));

    const reply = await groqChat({ messages: [{ role: "user", content: "Créer une formation" }], maxTokens: 500 });
    expect(reply.content).toBe("Formation générée");
    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toContain("api.groq.com");
    expect(calls[1]?.url).toContain("models/gemini-2.5-flash:generateContent");
    expect(calls[1]?.key).toBe("gemini-test-key");
  });

  it("convertit les outils de l’assistant en appels de fonction Gemini", async () => {
    vi.stubEnv("AI_PROVIDER", "groq");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-test-key");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("api.groq.com")) return new Response("quota", { status: 429 });
      const payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      expect(payload.tools).toBeDefined();
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ functionCall: { name: "list_courses", args: { limit: 5 } } }] }, finishReason: "STOP" }],
      }), { status: 200 });
    }));

    const reply = await groqChat({
      messages: [{ role: "user", content: "Liste les formations" }],
      maxTokens: 500,
      tools: [{ type: "function", function: { name: "list_courses", description: "Liste les formations", parameters: { type: "object", properties: { limit: { type: "integer" } }, required: ["limit"] } } }],
    });
    expect(reply.toolCalls[0]?.function.name).toBe("list_courses");
    expect(reply.toolCalls[0]?.function.arguments).toBe('{"limit":5}');
  });
  it("passe au fournisseur suivant lorsqu'un modèle renvoie un JSON invalide", async () => {
    vi.stubEnv("AI_PROVIDER", "groq");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-test-key");
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("api.groq.com")) {
        return new Response(JSON.stringify({ choices: [{ message: { content: "Voici le résultat : {json cassé}" }, finish_reason: "stop" }] }), { status: 200 });
      }
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"modules":[]}' }] }, finishReason: "STOP" }],
      }), { status: 200 });
    }));
    const reply = await groqChat({ messages: [{ role: "user", content: "Créer une formation en JSON" }], maxTokens: 500, json: true });
    expect(reply.content).toBe('{"modules":[]}');
    expect(calls.some((url) => url.includes("api.groq.com"))).toBe(true);
    expect(calls.some((url) => url.includes("generativelanguage.googleapis.com"))).toBe(true);
  });

});
