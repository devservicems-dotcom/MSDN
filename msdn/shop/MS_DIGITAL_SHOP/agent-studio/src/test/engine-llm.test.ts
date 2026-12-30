// @vitest-environment node
import { describe, expect, it } from "vitest";
import { runLoop, unansweredCalls, type AgentEvent, type EngineDeps } from "@/lib/core/engine";
import {
  callModel,
  fromOpenAI,
  LlmError,
  toAnthropic,
  fromAnthropic,
  type ChatMessage,
  type LlmResult,
  type ToolCall,
} from "@/lib/core/llm";
import { buildSystemPrompt } from "@/lib/core/prompt";

const call = (id: string, name: string, args: object): ToolCall => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const reply = (content: string, toolCalls: ToolCall[] = []): LlmResult => ({
  content,
  toolCalls,
  usage: { prompt: 1, completion: 1 },
});

function harness(
  script: LlmResult[],
  opts: { sensitive?: string[]; abortAfter?: number; max?: number } = {},
) {
  const events: AgentEvent[] = [];
  const executed: string[] = [];
  let calls = 0;
  const deps: EngineDeps = {
    taskId: "t1",
    maxIterations: opts.max ?? 10,
    callModel: async () => script[calls++] ?? reply("fin"),
    execTool: async (c) => {
      executed.push(c.function.name);
      if (c.function.name === "boom") throw new Error("panne");
      return { ok: true, output: `résultat de ${c.function.name}` };
    },
    needsConfirmation: (c) =>
      (opts.sensitive ?? []).includes(c.function.name) ? "action sensible" : null,
    toolLabel: (n) => n,
    emit: (e) => events.push(e),
    saveState: async () => undefined,
    isAborted: () => opts.abortAfter !== undefined && executed.length >= opts.abortAfter,
  };
  return { deps, events, executed, modelCalls: () => calls };
}

describe("boucle de travail de l'agent", () => {
  it("enchaîne les outils puis conclut, en renvoyant chaque résultat au modèle", async () => {
    const h = harness([
      reply("", [call("1", "list_files", {}), call("2", "read_file", { path: "a" })]),
      reply("", [call("3", "write_file", { path: "b", content: "x" })]),
      reply("Terminé."),
    ]);
    const messages: ChatMessage[] = [
      { role: "system", content: "s" },
      { role: "user", content: "fais" },
    ];
    const r = await runLoop(messages, [], h.deps);
    expect(r).toMatchObject({ status: "success", finalText: "Terminé." });
    expect(h.executed).toEqual(["list_files", "read_file", "write_file"]);
    expect(messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id)).toEqual([
      "1",
      "2",
      "3",
    ]);
    expect(unansweredCalls(messages)).toHaveLength(0);
  });
  it("s'arrête avant toute action sensible et n'exécute rien du lot tant que l'utilisateur n'a pas répondu", async () => {
    const h = harness(
      [reply("", [call("1", "read_file", {}), call("2", "delete_file", { path: "x" })])],
      { sensitive: ["delete_file"] },
    );
    const messages: ChatMessage[] = [{ role: "user", content: "supprime" }];
    const r = await runLoop(messages, [], h.deps);
    expect(r.status).toBe("waiting");
    expect(h.executed).toEqual([]);
    expect(h.events.find((e) => e.type === "confirm")).toMatchObject({
      items: [{ id: "2", reason: "action sensible" }],
    });
    expect(unansweredCalls(messages).map((c) => c.id)).toEqual(["1", "2"]);
  });
  it("après accord, exécute l'action en attente puis continue", async () => {
    const h = harness([reply("", [call("2", "delete_file", { path: "x" })]), reply("Supprimé.")], {
      sensitive: ["delete_file"],
    });
    const messages: ChatMessage[] = [{ role: "user", content: "supprime" }];
    await runLoop(messages, [], h.deps);
    const r = await runLoop(messages, [], h.deps, "approve");
    expect(h.executed).toEqual(["delete_file"]);
    expect(r).toMatchObject({ status: "success", finalText: "Supprimé." });
  });
  it("après refus, n'exécute pas l'action sensible et en informe le modèle", async () => {
    const h = harness(
      [
        reply("", [call("1", "read_file", {}), call("2", "delete_file", {})]),
        reply("D'accord, je ne supprime rien."),
      ],
      { sensitive: ["delete_file"] },
    );
    const messages: ChatMessage[] = [{ role: "user", content: "supprime" }];
    await runLoop(messages, [], h.deps);
    const r = await runLoop(messages, [], h.deps, "reject");
    expect(h.executed).toEqual(["read_file"]);
    expect(messages.find((m) => m.tool_call_id === "2")?.content).toMatch(/refusée/);
    expect(r.status).toBe("success");
  });
  it("rapporte l'échec d'un outil au modèle au lieu de le masquer", async () => {
    const h = harness([reply("", [call("1", "boom", {})]), reply("L'outil a échoué.")]);
    const messages: ChatMessage[] = [{ role: "user", content: "x" }];
    await runLoop(messages, [], h.deps);
    expect(messages.find((m) => m.role === "tool")?.content).toMatch(/Erreur de l'outil : panne/);
    expect(h.events.find((e) => e.type === "tool_end")).toMatchObject({ ok: false });
  });
  it("s'arrête proprement sur annulation et sur la limite d'étapes", async () => {
    const many = Array.from({ length: 20 }, (_, i) => reply("", [call(`c${i}`, "read_file", {})]));
    expect(
      (await runLoop([{ role: "user", content: "x" }], [], harness(many, { abortAfter: 2 }).deps))
        .status,
    ).toBe("cancelled");
    const h = harness(many, { max: 3 });
    const r = await runLoop([{ role: "user", content: "x" }], [], h.deps);
    expect(r.status).toBe("blocked");
    expect(h.modelCalls()).toBe(3);
  });
});

describe("adaptateurs de fournisseurs", () => {
  const msgs: ChatMessage[] = [
    { role: "system", content: "sys" },
    { role: "user", content: "bonjour" },
    { role: "assistant", content: "je lis", tool_calls: [call("t1", "read_file", { path: "a" })] },
    { role: "tool", tool_call_id: "t1", content: "contenu" },
  ];
  it("convertit une conversation avec outils au format Anthropic", () => {
    const body = toAnthropic(
      msgs,
      [
        {
          type: "function",
          function: { name: "read_file", description: "d", parameters: { type: "object" } },
        },
      ],
      "claude-x",
    ) as {
      system: string;
      messages: { role: string; content: { type: string }[] }[];
      tools: { name: string; input_schema: object }[];
    };
    expect(body.system).toBe("sys");
    expect(body.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(body.messages[1]?.content.map((c) => c.type)).toEqual(["text", "tool_use"]);
    expect(body.messages[2]?.content[0]).toMatchObject({ type: "tool_result", tool_use_id: "t1" });
    expect(body.tools[0]).toMatchObject({ name: "read_file", input_schema: { type: "object" } });
  });
  it("lit les réponses Anthropic et OpenAI, appels d'outils compris", () => {
    expect(
      fromAnthropic({
        content: [
          { type: "text", text: "ok" },
          { type: "tool_use", id: "u1", name: "x", input: { a: 1 } },
        ],
        usage: { input_tokens: 5, output_tokens: 7 },
      }),
    ).toEqual({
      content: "ok",
      toolCalls: [call("u1", "x", { a: 1 })],
      usage: { prompt: 5, completion: 7 },
    });
    const o = fromOpenAI({
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              { id: "c1", type: "function", function: { name: "y", arguments: '{"b":2}' } },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 3, completion_tokens: 4 },
    });
    expect(o.toolCalls[0]?.function).toEqual({ name: "y", arguments: '{"b":2}' });
    expect(o.usage).toEqual({ prompt: 3, completion: 4 });
  });
  it("classe les erreurs : quota et panne permettent un secours, une requête invalide non", async () => {
    const target = { provider: "openrouter", baseUrl: null, extra: {}, key: "k", modelId: "m" };
    const mk = (status: number) => async (url: string) =>
      url.includes("dns-query") ? Response.json({}) : new Response("err", { status });
    for (const s of [429, 402, 401, 503])
      await expect(callModel(target, msgs, [], { fetchImpl: mk(s) })).rejects.toMatchObject({
        status: s,
        fallbackable: true,
      });
    await expect(callModel(target, msgs, [], { fetchImpl: mk(400) })).rejects.toMatchObject({
      fallbackable: false,
    });
    expect(new LlmError(0, "réseau").fallbackable).toBe(true);
  });
  it("envoie la clé en en-tête, jamais dans l'URL ni le corps", async () => {
    let seen: { url: string; auth: string | null; body: string } | null = null;
    const f = async (url: string, init?: RequestInit) => {
      if (url.includes("dns-query")) return Response.json({});
      seen = {
        url,
        auth: new Headers(init?.headers).get("authorization"),
        body: String(init?.body),
      };
      return Response.json({ choices: [{ message: { content: "salut" } }] });
    };
    const r = await callModel(
      { provider: "groq", baseUrl: null, extra: {}, key: "gsk_secret", modelId: "m" },
      msgs,
      [],
      { fetchImpl: f },
    );
    expect(r.content).toBe("salut");
    expect(seen).toMatchObject({
      url: "https://api.groq.com/openai/v1/chat/completions",
      auth: "Bearer gsk_secret",
    });
    expect(seen!.body).not.toContain("gsk_secret");
  });
});

describe("consigne de l'agent", () => {
  it("annonce les capacités manquantes pour interdire toute simulation", () => {
    const p = buildSystemPrompt({
      agent: {
        name: "Studio",
        role: "",
        description: "",
        instructions: "Sois bref.",
        language: "fr",
        style: "",
        memory: "",
        memory_enabled: false,
      },
      skills: [{ name: "Montage", content: "Utilise ffprobe." }],
      available: ["Fichiers"],
      missing: ["Terminal : aucun environnement connecté."],
      projectName: "Démo",
      fileCount: 3,
    });
    expect(p).toContain("Capacités non disponibles");
    expect(p).toContain("Terminal : aucun environnement connecté.");
    expect(p).toContain("Ne simule jamais");
    expect(p).toContain("Sois bref.");
    expect(p).toContain("Utilise ffprobe.");
  });
});
