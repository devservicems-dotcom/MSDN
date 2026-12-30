// @vitest-environment node
import { describe, expect, it } from "vitest";
import { classifyFailure } from "@/lib/core/failover";
import {
  AllModelsFailedError,
  buildCandidates,
  InvalidRequestError,
  labelOf,
  RoutingSession,
  spendGate,
  summarizeRejections,
  type Candidate,
  type RouterConnection,
  type RouterModel,
} from "@/lib/core/router";
import { callModel, LlmError, type ChatMessage, type ToolDef } from "@/lib/core/llm";

const model = (o: Partial<RouterModel> & { id: string }): RouterModel => ({
  model_id: o.id,
  connection_id: "c1",
  capabilities: ["text", "tools"],
  capabilities_source: "api",
  is_free: true,
  pricing: null,
  available: true,
  context_length: 8000,
  ...o,
});
const conn = (o: Partial<RouterConnection> = {}): RouterConnection => ({
  id: "c1",
  provider: "openrouter",
  name: "OpenRouter",
  enabled: true,
  billing_mode: "unknown",
  ...o,
});
const freeOnly = { freeOnly: true, spendCapUsd: 0, monthSpendUsd: 0 };
const conns = [
  conn(),
  conn({ id: "c2", provider: "groq", name: "Groq", billing_mode: "free_tier" }),
  conn({ id: "c3", provider: "gemini", name: "Gemini", billing_mode: "free_tier" }),
];
const auto = (models: RouterModel[], extra: Partial<Parameters<typeof buildCandidates>[0]> = {}) =>
  buildCandidates({
    primaryId: null,
    fallbackIds: [],
    strategy: "auto",
    models,
    connections: conns,
    policy: freeOnly,
    needs: ["tools"],
    ...extra,
  });
const ids = (r: { candidates: Candidate[] }) => r.candidates.map((c) => c.model.id);
const noSleep = { sleep: async () => undefined };

describe("classement des échecs", () => {
  it("429, quota, crédit, panne et réseau : erreurs qui autorisent une bascule", () => {
    expect(classifyFailure(429, "Rate limit exceeded")).toMatchObject({
      kind: "rate_limit",
      category: "temporary",
      scope: "connection",
      retrySame: false,
    });
    expect(
      classifyFailure(429, "Quota exceeded for metric generate_content_free_tier_requests"),
    ).toMatchObject({ kind: "quota", scope: "connection" });
    expect(
      classifyFailure(429, "vendor/model-x is temporarily rate-limited upstream"),
    ).toMatchObject({ kind: "rate_limit", scope: "model" });
    expect(
      classifyFailure(
        429,
        "You exceeded your current quota, please check your plan and billing details. insufficient_quota",
      ),
    ).toMatchObject({ kind: "credits", scope: "connection" });
    expect(classifyFailure(402, "Insufficient credits")).toMatchObject({
      kind: "credits",
      category: "configuration",
      scope: "connection",
    });
    expect(
      classifyFailure(
        402,
        "This request requires more credits, or fewer max_tokens. You can only afford 100",
      ),
    ).toMatchObject({ kind: "credits", scope: "model" });
    expect(classifyFailure(503, "overloaded")).toMatchObject({
      kind: "outage",
      category: "temporary",
      retrySame: true,
    });
    expect(classifyFailure(0, "fetch failed")).toMatchObject({
      kind: "network",
      category: "temporary",
      retrySame: true,
    });
  });
  it("continue automatiquement sur le lot suivant après six échecs", async () => {
    const candidates: Candidate[] = Array.from({ length: 8 }, (_, i) => {
      const connection = conns[i % conns.length]!;
      return {
        model: model({ id: `batch-${i}`, connection_id: connection.id }),
        connection,
        origin: "auto",
      };
    });
    const calls: string[] = [];
    const batches: Array<[number, number]> = [];
    const session = new RoutingSession(candidates, {
      ...noSleep,
      onBatch: (batch, count) => {
        batches.push([batch, count]);
      },
    });
    const result = await session.run(async (candidate) => {
      calls.push(candidate.model.id);
      if (candidate.model.id !== "batch-7")
        throw new LlmError(429, "endpoint temporarily rate-limited upstream");
      return "OK";
    });
    expect(calls).toHaveLength(8);
    expect(result.value).toBe("OK");
    expect(batches).toEqual([[2, 6]]);
  });

  it("clé refusée : toute la connexion est écartée ; modèle introuvable : seulement ce modèle", () => {
    expect(classifyFailure(401, "Invalid API key")).toMatchObject({
      kind: "auth",
      category: "configuration",
      scope: "connection",
    });
    expect(classifyFailure(403, "Forbidden")).toMatchObject({ kind: "auth", scope: "connection" });
    expect(classifyFailure(403, "Permission denied on the service. PERMISSION_DENIED")).toMatchObject({
      kind: "auth",
      category: "configuration",
      scope: "connection",
    });
    expect(classifyFailure(403, "SERVICE_DISABLED: API has not been used in this project")).toMatchObject({
      kind: "auth",
      category: "configuration",
      scope: "connection",
    });
    expect(classifyFailure(403, "The model is not available in your region")).toMatchObject({
      kind: "model_unavailable",
      scope: "model",
    });
    expect(classifyFailure(404, "No endpoints found")).toMatchObject({
      kind: "model_unavailable",
      scope: "model",
    });
    expect(classifyFailure(400, "API key not valid. Please pass a valid API key.")).toMatchObject({
      kind: "auth",
      scope: "connection",
    });
    expect(classifyFailure(400, "The model `llama-old` has been decommissioned")).toMatchObject({
      kind: "model_unavailable",
      scope: "model",
    });
  });
  it("erreur 400 : lit le message au lieu de basculer à l'aveugle", () => {
    expect(
      classifyFailure(400, "This model's maximum context length is 8192 tokens"),
    ).toMatchObject({ kind: "context_length", scope: "model" });
    expect(classifyFailure(400, "`tool_choice` is not supported by this model")).toMatchObject({
      kind: "unsupported",
      scope: "model",
    });
    expect(classifyFailure(400, "This model does not support image input")).toMatchObject({
      kind: "unsupported",
      scope: "model",
    });
    expect(
      classifyFailure(400, "Function id '948fe171-ce7a-4332-8bc0-5e14e90259f9': DEGRADED"),
    ).toMatchObject({ kind: "unsupported", category: "configuration", scope: "model" });
    expect(classifyFailure(400, "messages.2.content: field required")).toMatchObject({
      kind: "invalid_request",
      category: "request",
      scope: "request",
    });
    expect(classifyFailure(422, "Unprocessable entity")).toMatchObject({
      kind: "invalid_request",
      scope: "request",
    });
    expect(new LlmError(400, "HTTP 400 bad json").fallbackable).toBe(false);
    expect(new LlmError(400, "HTTP 400 maximum context length exceeded").fallbackable).toBe(true);
  });
});

describe("réparation des connexions obsolètes", () => {
  it("explique clairement quand un modèle pointe vers une connexion supprimée", () => {
    const r = auto([model({ id: "ancien-modele", connection_id: "connexion-supprimee" })]);
    expect(r.candidates).toHaveLength(0);
    expect(r.rejected[0]?.reason).toContain("connexion API de ce modèle a été supprimée");
  });
});

describe("catalogue de secours automatique", () => {
  it("sans aucun choix du membre, tous ses modèles compatibles deviennent des secours, sur toutes ses connexions", () => {
    const r = auto([
      model({ id: "or-a" }),
      model({ id: "or-b" }),
      model({ id: "gq-a", connection_id: "c2", is_free: null }),
      model({ id: "gm-a", connection_id: "c3", is_free: null }),
    ]);
    expect(ids(r).sort()).toEqual(["gm-a", "gq-a", "or-a", "or-b"]);
    // Les modèles gratuits confirmés passent d'abord, puis les autres connexions.
    expect(ids(r).slice(0, 2).sort()).toEqual(["or-a", "or-b"]);
    expect(new Set(r.candidates.map((c) => c.connection.id)).size).toBe(3);
    expect(r.candidates.every((c) => c.origin === "auto")).toBe(true);
  });
  it("le modèle préféré passe en premier, puis une autre connexion avant le même fournisseur", () => {
    const r = auto(
      [model({ id: "or-a" }), model({ id: "or-b" }), model({ id: "gq-a", connection_id: "c2" })],
      { primaryId: "or-b" },
    );
    expect(ids(r)).toEqual(["or-b", "gq-a", "or-a"]);
    expect(r.candidates[0]?.origin).toBe("primary");
  });
  it("après Groq, Gemini 2.5 Flash est le premier secours automatique quand il est autorisé", () => {
    const r = auto(
      [
        model({ id: "groq-main", model_id: "llama-3.3-70b-versatile", connection_id: "c2" }),
        model({ id: "openrouter-next", model_id: "openrouter/other-model" }),
        model({ id: "gemini25", model_id: "gemini-2.5-flash", connection_id: "c3" }),
      ],
      { primaryId: "groq-main" },
    );
    expect(ids(r).slice(0, 2)).toEqual(["groq-main", "gemini25"]);
    expect(r.candidates[1]?.origin).toBe("auto");
  });
  it("ne force pas Gemini 2.5 Flash si le mode manuel est sélectionné", () => {
    const r = buildCandidates({
      primaryId: "groq-main",
      fallbackIds: ["openrouter-next"],
      strategy: "manual",
      models: [
        model({ id: "groq-main", connection_id: "c2" }),
        model({ id: "openrouter-next" }),
        model({ id: "gemini25", model_id: "gemini-2.5-flash", connection_id: "c3" }),
      ],
      connections: conns,
      policy: freeOnly,
      needs: ["tools"],
    });
    expect(ids(r)).toEqual(["groq-main", "openrouter-next"]);
  });
  it("écarte les modèles incompatibles : sans texte, sans outils, sans vision quand elle est requise", () => {
    const models = [
      model({ id: "embed", capabilities: ["embeddings"] }),
      model({ id: "whisper-1", capabilities: ["audio_in"], capabilities_source: "inferred" }),
      model({ id: "no-tools", capabilities: ["text"] }),
      model({ id: "ok" }),
      model({ id: "seer", capabilities: ["text", "tools", "vision"] }),
    ];
    expect(ids(auto(models)).sort()).toEqual(["ok", "seer"]);
    expect(ids(auto(models, { needs: ["tools", "vision"] }))).toEqual(["seer"]);
  });
  it("gratuit uniquement : aucun modèle payant ni de tarif inconnu n'entre dans le catalogue", () => {
    const models = [
      model({ id: "paid", is_free: false, pricing: { prompt: 1, completion: 2 } }),
      model({ id: "unknown", is_free: null }),
      model({ id: "free" }),
      model({ id: "declared", connection_id: "c2", is_free: null }),
      model({ id: "declared-paid", connection_id: "c2", is_free: false }),
    ];
    const r = auto(models);
    expect(ids(r).sort()).toEqual(["declared", "free"]);
    expect(summarizeRejections(r.rejected).join(" ")).toMatch(
      /3 modèle\(s\) de votre catalogue — Mode « gratuit uniquement »/,
    );
  });
  it("dépenses autorisées : gratuit d'abord, puis le moins cher ; un tarif inconnu n'est jamais ajouté d'office", () => {
    const policy = { freeOnly: false, spendCapUsd: 5, monthSpendUsd: 1 };
    const models = [
      model({ id: "pricey", is_free: false, pricing: { prompt: 10, completion: 30 } }),
      model({ id: "cheap", is_free: false, pricing: { prompt: 1, completion: 2 } }),
      model({ id: "free" }),
      model({ id: "mystery", is_free: null }),
    ];
    const r = auto(models, { policy });
    expect(ids(r)).toEqual(["free", "cheap", "pricey"]);
    expect(r.rejected.find((x) => x.label.startsWith("mystery"))?.reason).toMatch(/Tarif inconnu/);
    expect(ids(auto(models, { policy, primaryId: "mystery" }))[0]).toBe("mystery");
    expect(ids(auto(models, { policy: { ...policy, monthSpendUsd: 5 } }))).toEqual(["free"]);
  });
  it("la limite de coût propre à l'agent bloque les modèles payants, pas les gratuits", () => {
    const paid = model({ id: "p", is_free: false, pricing: { prompt: 1, completion: 1 } });
    const policy = {
      freeOnly: false,
      spendCapUsd: 50,
      monthSpendUsd: 3,
      agentCapUsd: 2,
      agentSpendUsd: 2,
    };
    expect(spendGate(paid, conn(), policy)).toMatchObject({
      allowed: false,
      reason: expect.stringMatching(/cet agent/),
    });
    expect(spendGate(paid, conn(), { ...policy, agentSpendUsd: 1.99 }).allowed).toBe(true);
    expect(spendGate(model({ id: "f" }), conn(), policy).allowed).toBe(true);
  });
  it("borne la liste : aucune limite (tous les modèles)", () => {
    const many = [...Array(30).keys()].flatMap((i) => [
      model({ id: `a${i}` }),
      model({ id: `b${i}`, connection_id: "c2" }),
    ]);
    const r = auto(many);
    expect(r.candidates).toHaveLength(60);
    expect(
      auto([
        ...many,
        ...[...Array(30).keys()].map((i) => model({ id: `c${i}`, connection_id: "c3" })),
      ]).candidates,
    ).toHaveLength(90);
  });
  it("routage automatique désactivé : uniquement les modèles choisis", () => {
    const models = [
      model({ id: "a" }),
      model({ id: "b" }),
      model({ id: "c", connection_id: "c2" }),
    ];
    expect(
      ids(
        buildCandidates({
          primaryId: "a",
          fallbackIds: ["c"],
          strategy: "manual",
          models,
          connections: conns,
          policy: freeOnly,
          needs: [],
        }),
      ),
    ).toEqual(["a", "c"]);
    expect(
      buildCandidates({
        primaryId: null,
        fallbackIds: [],
        strategy: "manual",
        models,
        connections: conns,
        policy: freeOnly,
        needs: [],
      }).candidates,
    ).toHaveLength(0);
  });
  it("pool global activé : conserve le modèle principal et les secours manuels, puis ajoute les autres connexions", () => {
    const models = [
      model({ id: "chosen", connection_id: "c2" }),
      model({ id: "manual-fallback", connection_id: "c1" }),
      model({ id: "other-provider", connection_id: "c3" }),
    ];
    const result = buildCandidates({
      primaryId: "chosen",
      fallbackIds: ["manual-fallback"],
      strategy: "pool",
      models,
      connections: conns,
      policy: freeOnly,
      needs: [],
    });
    expect(ids(result).slice(0, 2)).toEqual(["chosen", "manual-fallback"]);
    expect(ids(result)).toContain("other-provider");
  });
  it("pool global : tente chaque clé du fournisseur principal avant de passer à Gemini puis au fournisseur suivant", async () => {
    const poolConnections = [
      conn({ id: "groq-key-1", provider: "groq", name: "Groq clé 1", billing_mode: "free_tier" }),
      conn({ id: "groq-key-2", provider: "groq", name: "Groq clé 2", billing_mode: "free_tier" }),
      conn({ id: "gemini-key-1", provider: "gemini", name: "Gemini clé 1", billing_mode: "free_tier" }),
    ];
    const models = [
      model({ id: "groq-main", connection_id: "groq-key-1" }),
      model({ id: "groq-backup", connection_id: "groq-key-2" }),
      model({ id: "gemini-2.5-flash", connection_id: "gemini-key-1" }),
    ];
    const routed = buildCandidates({
      primaryId: "groq-main",
      fallbackIds: [],
      strategy: "pool",
      models,
      connections: poolConnections,
      policy: freeOnly,
      needs: ["tools"],
    });
    expect(ids(routed)).toEqual(["groq-main", "groq-backup", "gemini-2.5-flash"]);

    const calls: string[] = [];
    const session = new RoutingSession(routed.candidates, noSleep);
    const result = await session.run(async (candidate) => {
      calls.push(candidate.model.id);
      if (candidate.connection.provider === "groq")
        throw new LlmError(429, "Quota exceeded for this API key");
      return "Gemini a répondu";
    });
    expect(calls).toEqual(["groq-main", "groq-backup", "gemini-2.5-flash"]);
    expect(result.value).toBe("Gemini a répondu");
  });
  it("pool global désactivé : le mode manuel reste strictement limité aux choix de l'agent", () => {
    const models = [
      model({ id: "chosen", connection_id: "c2" }),
      model({ id: "other-provider", connection_id: "c3" }),
    ];
    const result = buildCandidates({
      primaryId: "chosen",
      fallbackIds: [],
      strategy: "manual",
      models,
      connections: conns,
      policy: freeOnly,
      needs: [],
    });
    expect(ids(result)).toEqual(["chosen"]);
    expect(ids(result)).not.toContain("other-provider");
  });
});

describe("bascule automatique pendant une mission", () => {
  const cands = (): Candidate[] =>
    auto(
      [
        model({ id: "or-a" }),
        model({ id: "or-b" }),
        model({ id: "gq-a", connection_id: "c2", context_length: 32000 }),
        model({ id: "gm-a", connection_id: "c3", context_length: 1000000 }),
      ],
      { primaryId: "or-a" },
    ).candidates;
  const failing =
    (plan: Record<string, LlmError | undefined>, calls: string[]) => async (c: Candidate) => {
      calls.push(c.model.id);
      const err = plan[c.model.id];
      if (err) throw err;
      return `réponse de ${c.model.id}`;
    };

  it("429 : passe au modèle suivant d'une autre connexion, le signale, puis y reste", async () => {
    const calls: string[] = [];
    const seen: string[] = [];
    const s = new RoutingSession(cands(), {
      ...noSleep,
      onSwitch: (from, to, f) => void seen.push(`${labelOf(from)} → ${labelOf(to)} : ${f.reason}`),
    });
    const attempt = failing({ "or-a": new LlmError(429, "HTTP 429 rate limit") }, calls);
    const r = await s.run(attempt);
    expect(r.candidate.connection.id).not.toBe("c1");
    expect(seen).toEqual([
      `or-a · OpenRouter → ${labelOf(r.candidate)} : limite de débit de la connexion fournisseur atteinte (HTTP 429)`,
    ]);
    expect(s.switches[0]).toMatchObject({ from: "or-a · OpenRouter", category: "temporary" });
    await s.run(attempt);
    expect(calls).toEqual(["or-a", r.candidate.model.id, r.candidate.model.id]);
  });
  it("clé refusée : n'essaie plus aucun modèle de cette connexion", async () => {
    const calls: string[] = [];
    const s = new RoutingSession(cands(), noSleep);
    await s.run(
      failing(
        {
          "or-a": new LlmError(401, "HTTP 401 invalid key"),
          "or-b": new LlmError(401, "HTTP 401 invalid key"),
        },
        calls,
      ),
    );
    expect(calls).not.toContain("or-b");
    expect(calls[0]).toBe("or-a");
  });
  it("panne brève : un seul nouvel essai sur le même modèle, puis bascule", async () => {
    const calls: string[] = [];
    const s = new RoutingSession(cands(), noSleep);
    const r = await s.run(failing({ "or-a": new LlmError(503, "HTTP 503") }, calls));
    expect(calls.slice(0, 3)).toEqual(["or-a", "or-a", r.candidate.model.id]);
  });
  it("requête invalide : un seul essai chez un autre fournisseur, puis arrêt sans parcourir le catalogue", async () => {
    const calls: string[] = [];
    const bad = new LlmError(400, "HTTP 400 messages: invalid format");
    const s = new RoutingSession(cands(), noSleep);
    await expect(
      s.run(failing({ "or-a": bad, "or-b": bad, "gq-a": bad, "gm-a": bad }, calls)),
    ).rejects.toBeInstanceOf(InvalidRequestError);
    expect(calls).toHaveLength(2);
    expect(new Set(calls.map((id) => id.slice(0, 2))).size).toBe(2);
  });
  it("requête invalide sans autre connexion : arrêt immédiat, jamais de boucle", async () => {
    const calls: string[] = [];
    const only = auto([model({ id: "or-a" }), model({ id: "or-b" })]).candidates;
    await expect(
      new RoutingSession(only, noSleep).run(
        failing({ "or-a": new LlmError(400, "bad"), "or-b": new LlmError(400, "bad") }, calls),
      ),
    ).rejects.toBeInstanceOf(InvalidRequestError);
    expect(calls).toHaveLength(1);
  });
  it("conversation trop longue : choisit un modèle au contexte plus grand", async () => {
    const calls: string[] = [];
    const s = new RoutingSession(cands(), noSleep);
    const r = await s.run(
      failing({ "or-a": new LlmError(400, "maximum context length is 8000 tokens") }, calls),
    );
    expect(r.candidate.model.context_length).toBeGreaterThan(8000);
    expect(calls).not.toContain("or-b");
  });
  it("le plafond de dépense est revérifié avant chaque appel", async () => {
    const paid = model({ id: "paid", is_free: false, pricing: { prompt: 1, completion: 1 } });
    const policy = { freeOnly: false, spendCapUsd: 1, monthSpendUsd: 0 };
    const list = buildCandidates({
      primaryId: "paid",
      fallbackIds: [],
      strategy: "auto",
      models: [paid, model({ id: "free", connection_id: "c2" })],
      connections: conns,
      policy,
      needs: [],
    }).candidates;
    let spent = 0;
    const calls: string[] = [];
    const s = new RoutingSession(list, {
      ...noSleep,
      gate: (c) => spendGate(c.model, c.connection, { ...policy, monthSpendUsd: spent }),
    });
    const attempt = async (c: Candidate) => {
      calls.push(c.model.id);
      if (c.model.id === "paid") spent += 1;
      return "ok";
    };
    await s.run(attempt);
    await s.run(attempt);
    expect(calls).toEqual(["paid", "free"]);
  });
  it("tous les modèles échouent : erreur claire listant chaque essai, sans appel payant de repli", async () => {
    const calls: string[] = [];
    const s = new RoutingSession(cands(), {
      ...noSleep,
      gate: (c) =>
        c.model.id === "gm-a"
          ? { allowed: false, reason: "Plafond de dépense mensuel atteint (5 USD)." }
          : { allowed: true },
    });
    const e = await s
      .run(
        failing(
          {
            "or-a": new LlmError(429, "rate"),
            "or-b": new LlmError(429, "rate"),
            "gq-a": new LlmError(402, "no credits"),
          },
          calls,
        ),
      )
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AllModelsFailedError);
    const err = e as AllModelsFailedError;
    // Une limite de débit touche toute la connexion : son second modèle n'est pas essayé inutilement.
    expect(err.attempts.map((a) => a.label).sort()).toEqual(["gq-a · Groq", "or-a · OpenRouter"]);
    expect(calls).not.toContain("or-b");
    expect(err.skipped).toEqual([
      { label: "gm-a · Gemini", reason: "Plafond de dépense mensuel atteint (5 USD)." },
    ]);
    expect(calls).not.toContain("gm-a");
  });
  it("une erreur qui ne vient pas du fournisseur n'est pas avalée", async () => {
    await expect(
      new RoutingSession(cands(), noSleep).run(async () => {
        throw new TypeError("bug");
      }),
    ).rejects.toBeInstanceOf(TypeError);
  });

  it("le contexte, les consignes et les outils sont envoyés à l'identique au modèle de secours ; chaque clé reste chez son fournisseur", async () => {
    const msgs: ChatMessage[] = [
      { role: "system", content: "Consignes de l'agent + Skill Débogage" },
      { role: "user", content: "Corrige le bug" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "t1",
            type: "function",
            function: { name: "read_file", arguments: '{"path":"a.js"}' },
          },
        ],
      },
      { role: "tool", tool_call_id: "t1", content: "contenu du fichier" },
    ];
    const tools: ToolDef[] = [
      {
        type: "function",
        function: {
          name: "read_file",
          description: "Lire",
          parameters: { type: "object", properties: { path: { type: "string" } } },
        },
      },
    ];
    const sent: {
      host: string;
      auth: string | null;
      body: { model: string; messages: unknown; tools: unknown };
    }[] = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      if (url.includes("dns-query")) return Response.json({});
      const host = new URL(url).host;
      sent.push({
        host,
        auth: new Headers(init?.headers).get("authorization"),
        body: JSON.parse(String(init?.body)) as {
          model: string;
          messages: unknown;
          tools: unknown;
        },
      });
      return host === "openrouter.ai"
        ? new Response('{"error":{"message":"Rate limit exceeded"}}', { status: 429 })
        : Response.json({
            choices: [{ message: { content: "corrigé" } }],
            usage: { prompt_tokens: 9, completion_tokens: 2 },
          });
    };
    const keys: Record<string, string> = { c1: "sk-or-cle-openrouter", c2: "gsk_cle_groq" };
    const list = auto([model({ id: "or-a" }), model({ id: "gq-a", connection_id: "c2" })], {
      primaryId: "or-a",
    }).candidates;
    const s = new RoutingSession(list, noSleep);
    const { value, candidate } = await s.run((c) =>
      callModel(
        {
          provider: c.connection.provider,
          baseUrl: null,
          extra: {},
          key: keys[c.connection.id] ?? "",
          modelId: c.model.model_id,
        },
        msgs,
        tools,
        { fetchImpl },
      ),
    );
    expect(value.content).toBe("corrigé");
    expect(candidate.connection.provider).toBe("groq");
    expect(sent.map((x) => x.host)).toEqual(["openrouter.ai", "api.groq.com"]);
    expect(sent[1]?.body.messages).toEqual(sent[0]?.body.messages);
    expect(sent[1]?.body.messages).toEqual(msgs);
    expect(sent[1]?.body.tools).toEqual(tools);
    expect(sent[0]?.auth).toBe("Bearer sk-or-cle-openrouter");
    expect(sent[1]?.auth).toBe("Bearer gsk_cle_groq");
    expect(JSON.stringify(sent[1]?.body)).not.toContain("sk-or-cle-openrouter");
  });
  it("une réponse vide du modèle est traitée comme une panne et déclenche le secours", async () => {
    const f = async (url: string) =>
      url.includes("dns-query")
        ? Response.json({})
        : Response.json({ choices: [{ message: { content: "" } }] });
    await expect(
      callModel(
        { provider: "groq", baseUrl: null, extra: {}, key: "k", modelId: "m" },
        [{ role: "user", content: "x" }],
        [],
        { fetchImpl: f },
      ),
    ).rejects.toMatchObject({ status: 502, fallbackable: true });
  });
});
