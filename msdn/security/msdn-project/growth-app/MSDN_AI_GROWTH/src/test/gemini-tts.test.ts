import { afterEach, describe, expect, it, vi } from "vitest";
import { getSharedAiProviderEntries } from "@/lib/growth/fire.server";
import { generateGeminiSpeech } from "@/lib/growth/gemini-tts.server";

vi.mock("@/lib/growth/fire.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/growth/fire.server")>();
  return { ...actual, getSharedAiProviderEntries: vi.fn() };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.mocked(getSharedAiProviderEntries).mockReset();
});

function audioResponse() {
  const pcm = new Uint8Array(256).fill(7);
  let binary = "";
  for (const byte of pcm) binary += String.fromCharCode(byte);
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ inlineData: { data: btoa(binary), mimeType: "audio/L16;rate=24000" } }] } }],
  }), { status: 200 });
}

describe("Growth Gemini TTS provider pool", () => {
  it("uses the shared Gemini keys in order and skips a forbidden key", async () => {
    vi.mocked(getSharedAiProviderEntries).mockResolvedValue([
      { id: "gemini-a", provider: "gemini", name: "Gemini A", key: "gemini-key-a", model: "gemini-2.5-flash" },
      { id: "gemini-b", provider: "gemini", name: "Gemini B", key: "gemini-key-b", model: "gemini-2.5-flash" },
    ]);
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const key = headers.get("x-goog-api-key") ?? "";
      calls.push(key);
      if (key === "gemini-key-a") return new Response(JSON.stringify({ error: { message: "PERMISSION_DENIED" } }), { status: 403 });
      return audioResponse();
    }));
    const audio = await generateGeminiSpeech("Texte suffisamment long pour produire une voix pédagogique.", "Kore");
    expect(calls).toEqual(["gemini-key-a", "gemini-key-b"]);
    expect(String.fromCharCode(...audio.slice(0, 4))).toBe("RIFF");
  });

  it("keeps legacy GEMINI_API_KEYS as a fallback when the shared vault is empty", async () => {
    vi.mocked(getSharedAiProviderEntries).mockResolvedValue([]);
    vi.stubEnv("GEMINI_API_KEYS", "[\"legacy-gemini-a\",\"legacy-gemini-b\"]");
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(new Headers(init?.headers).get("x-goog-api-key") ?? "");
      if (calls.length === 1) return new Response("quota", { status: 429 });
      return audioResponse();
    }));
    await generateGeminiSpeech("Texte suffisamment long pour produire une voix pédagogique.");
    expect(calls).toEqual(["legacy-gemini-a", "legacy-gemini-b"]);
  });
});
