import { describe, expect, it } from "vitest";
import { callModel, type ChatMessage, type ToolDef } from "@/lib/core/llm";
import { classifyFailure } from "@/lib/core/failover";

const target = { provider: "groq", baseUrl: null, extra: {}, key: "k", modelId: "m" };
const msgs: ChatMessage[] = [{ role: "user", content: "bonjour" }];
const tools: ToolDef[] = [
  {
    type: "function",
    function: { name: "write_file", description: "d", parameters: { type: "object" } },
  },
];
const sse = (lines: unknown[], delayMs = 0) => {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      async start(c) {
        for (const l of lines) {
          if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
          c.enqueue(enc.encode(`data: ${typeof l === "string" ? l : JSON.stringify(l)}\n\n`));
        }
        c.close();
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );
};
const dns = (url: string) => url.includes("dns-query");

describe("réponse diffusée en direct", () => {
  it("transmet le texte morceau par morceau et assemble les appels d'outils et la consommation", async () => {
    const seen: string[] = [];
    let body = "";
    const f = async (url: string, init?: RequestInit) => {
      if (dns(url)) return Response.json({});
      body = String(init?.body);
      return sse([
        { choices: [{ delta: { content: "Bon" } }] },
        { choices: [{ delta: { content: "jour" } }] },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: "c1", function: { name: "write_file", arguments: '{"pa' } },
                ],
              },
            },
          ],
        },
        {
          choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'th":"a"}' } }] } }],
        },
        { choices: [], usage: { prompt_tokens: 11, completion_tokens: 7 } },
        "[DONE]",
      ]);
    };
    const r = await callModel(target, msgs, tools, { fetchImpl: f, onDelta: (t) => seen.push(t) });
    expect(JSON.parse(body)).toMatchObject({ stream: true });
    expect(seen).toEqual(["Bon", "jour"]);
    expect(r.content).toBe("Bonjour");
    expect(r.toolCalls).toEqual([
      { id: "c1", type: "function", function: { name: "write_file", arguments: '{"path":"a"}' } },
    ]);
    expect(r.usage).toEqual({ prompt: 11, completion: 7 });
  });
  it("estime la consommation quand le fournisseur ne la renvoie pas, pour que le plafond reste compté", async () => {
    const f = async (url: string) =>
      dns(url)
        ? Response.json({})
        : sse([{ choices: [{ delta: { content: "réponse sans décompte" } }] }, "[DONE]"]);
    const r = await callModel(target, msgs, [], { fetchImpl: f, onDelta: () => undefined });
    expect(r.usage.prompt).toBeGreaterThan(0);
    expect(r.usage.completion).toBeGreaterThan(0);
  });
  it("abandonne un modèle qui ne commence pas à répondre, sans le réessayer", async () => {
    const f = async (url: string) =>
      dns(url) ? Response.json({}) : sse([{ choices: [{ delta: { content: "trop tard" } }] }], 400);
    const err = await callModel(target, msgs, [], {
      fetchImpl: f,
      onDelta: () => undefined,
      firstTokenMs: 60,
    }).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 408, fallbackable: true });
    expect(classifyFailure(408, (err as Error).message)).toMatchObject({
      kind: "slow",
      category: "temporary",
      scope: "model",
      retrySame: false,
    });
  });
  it("abandonne un modèle qui s'arrête en cours de réponse", async () => {
    const f = async (url: string) => {
      if (dns(url)) return Response.json({});
      const enc = new TextEncoder();
      return new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(
              enc.encode(
                `data: ${JSON.stringify({ choices: [{ delta: { content: "début" } }] })}\n\n`,
              ),
            );
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    };
    await expect(
      callModel(target, msgs, [], { fetchImpl: f, onDelta: () => undefined, idleMs: 60 }),
    ).rejects.toMatchObject({ status: 408 });
  });
  it("refait l'appel sans diffusion si le fournisseur la refuse, et signale une erreur reçue en cours de flux", async () => {
    const bodies: boolean[] = [];
    const f = async (url: string, init?: RequestInit) => {
      if (dns(url)) return Response.json({});
      const streamed = (JSON.parse(String(init?.body)) as { stream?: boolean }).stream === true;
      bodies.push(streamed);
      return streamed
        ? new Response("stream_options not supported", { status: 400 })
        : Response.json({
            choices: [{ message: { content: "ok" } }],
            usage: { prompt_tokens: 1, completion_tokens: 1 },
          });
    };
    expect(
      (await callModel(target, msgs, [], { fetchImpl: f, onDelta: () => undefined })).content,
    ).toBe("ok");
    expect(bodies).toEqual([true, false]);
    const g = async (url: string) =>
      dns(url)
        ? Response.json({})
        : sse([{ error: { code: 429, message: "Rate limit exceeded" } }]);
    await expect(
      callModel(target, msgs, [], { fetchImpl: g, onDelta: () => undefined }),
    ).rejects.toMatchObject({ status: 429 });
  });
  it("garde le délai d'attente classique comme panne passagère, mais pas un modèle trop lent", () => {
    expect(classifyFailure(408, "Request Timeout")).toMatchObject({
      kind: "outage",
      retrySame: true,
    });
    expect(classifyFailure(504, "gateway timeout")).toMatchObject({ retrySame: true });
  });
});
