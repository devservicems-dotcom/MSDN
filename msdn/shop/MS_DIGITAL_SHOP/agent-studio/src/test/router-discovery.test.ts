// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildCandidates,
  estimateCost,
  spendGate,
  type RouterConnection,
  type RouterModel,
} from "@/lib/core/router";
import { discoverModels, DiscoveryError, modelsRequest, parseModels } from "@/lib/core/discovery";

const model = (o: Partial<RouterModel> & { id: string }): RouterModel => ({
  model_id: o.id,
  connection_id: "c1",
  capabilities: ["text", "tools"],
  capabilities_source: "api",
  is_free: null,
  pricing: null,
  available: true,
  ...o,
});
const conn = (o: Partial<RouterConnection> = {}): RouterConnection => ({
  id: "c1",
  provider: "openrouter",
  name: "Perso",
  enabled: true,
  billing_mode: "unknown",
  ...o,
});
const freeOnly = { freeOnly: true, spendCapUsd: 0, monthSpendUsd: 0 };

describe("contrôle des dépenses", () => {
  it("par défaut (gratuit uniquement, plafond 0) bloque tout modèle payant ou de tarif inconnu", () => {
    expect(spendGate(model({ id: "paid", is_free: false }), conn(), freeOnly).allowed).toBe(false);
    expect(spendGate(model({ id: "unknown", is_free: null }), conn(), freeOnly).allowed).toBe(
      false,
    );
  });
  it("autorise un modèle dont la gratuité est confirmée par l'API", () => {
    expect(spendGate(model({ id: "free", is_free: true }), conn(), freeOnly).allowed).toBe(true);
  });
  it("autorise une connexion déclarée « offre gratuite », sauf si l'API dit que le modèle est payant", () => {
    expect(
      spendGate(model({ id: "x", is_free: null }), conn({ billing_mode: "free_tier" }), freeOnly)
        .allowed,
    ).toBe(true);
    expect(
      spendGate(model({ id: "x", is_free: false }), conn({ billing_mode: "free_tier" }), freeOnly)
        .allowed,
    ).toBe(false);
  });
  it("hors mode gratuit, respecte le plafond mensuel", () => {
    const paid = model({ id: "p", is_free: false });
    expect(
      spendGate(paid, conn(), { freeOnly: false, spendCapUsd: 0, monthSpendUsd: 0 }).allowed,
    ).toBe(false);
    expect(
      spendGate(paid, conn(), { freeOnly: false, spendCapUsd: 5, monthSpendUsd: 4.99 }).allowed,
    ).toBe(true);
    expect(
      spendGate(paid, conn(), { freeOnly: false, spendCapUsd: 5, monthSpendUsd: 5 }).allowed,
    ).toBe(false);
  });
  it("n'estime un coût que si le tarif vient du fournisseur", () => {
    expect(
      estimateCost(model({ id: "a", pricing: { prompt: 2, completion: 10 } }), 1_000_000, 500_000),
    ).toBe(7);
    expect(estimateCost(model({ id: "b" }), 1000, 1000)).toBeNull();
    expect(estimateCost(model({ id: "c", is_free: true }), 1000, 1000)).toBe(0);
  });
});

describe("routeur de modèles", () => {
  const models = [
    model({ id: "primary", is_free: true }),
    model({ id: "fb-paid", is_free: false }),
    model({ id: "fb-free", is_free: true, connection_id: "c2" }),
    model({ id: "embed", is_free: true, capabilities: ["embeddings"] }),
    model({ id: "no-tools", is_free: true, capabilities: ["text"] }),
    model({ id: "other-free", is_free: true }),
  ];
  const connections = [conn(), conn({ id: "c2", name: "Secours" })];
  it("manuel : modèle principal puis secours, dans l'ordre, en écartant ce qui est interdit", () => {
    const r = buildCandidates({
      primaryId: "primary",
      fallbackIds: ["fb-paid", "embed", "no-tools", "fb-free"],
      strategy: "manual",
      models,
      connections,
      policy: freeOnly,
      needs: ["tools"],
    });
    expect(r.candidates.map((c) => c.model.id)).toEqual(["primary", "fb-free"]);
    expect(r.rejected.map((x) => x.reason).join(" ")).toMatch(/gratuit uniquement/);
    expect(r.rejected).toHaveLength(3);
  });
  it("n'utilise jamais les modèles d'une connexion désactivée", () => {
    const r = buildCandidates({
      primaryId: "primary",
      fallbackIds: ["fb-free"],
      strategy: "manual",
      models,
      connections: [conn({ enabled: false }), conn({ id: "c2" })],
      policy: freeOnly,
      needs: [],
    });
    expect(r.candidates.map((c) => c.model.id)).toEqual(["fb-free"]);
  });
  it("automatique : complète avec les autres modèles autorisés de l'utilisateur", () => {
    const r = buildCandidates({
      primaryId: "primary",
      fallbackIds: [],
      strategy: "auto",
      models,
      connections,
      policy: freeOnly,
      needs: ["tools"],
    });
    expect(r.candidates.map((c) => c.model.id)).toEqual(["primary", "fb-free", "other-free"]);
  });
  it("mode mixte : place le gratuit avant le payant et autorise le payant avec un plafond", () => {
    const free = model({ id: "free-first", is_free: true, connection_id: "c1" });
    const paid = model({
      id: "paid-fallback",
      is_free: false,
      pricing: { prompt: 0.2, completion: 0.8 },
      connection_id: "c2",
    });
    const mixed = buildCandidates({
      primaryId: null,
      fallbackIds: [],
      strategy: "auto",
      models: [paid, free],
      connections,
      policy: { freeOnly: false, spendCapUsd: 10, monthSpendUsd: 0 },
      needs: ["tools"],
    });
    expect(mixed.candidates.map((c) => c.model.id)).toEqual(["free-first", "paid-fallback"]);
    const noBudget = buildCandidates({
      primaryId: null,
      fallbackIds: [],
      strategy: "auto",
      models: [paid, free],
      connections,
      policy: { freeOnly: false, spendCapUsd: 0, monthSpendUsd: 0 },
      needs: ["tools"],
    });
    expect(noBudget.candidates.map((c) => c.model.id)).toEqual(["free-first"]);
  });

  it("ne limite pas le catalogue à 20, 100 ou 400 modèles", () => {
    const many = Array.from({ length: 400 }, (_, i) =>
      model({
        id: `catalog-${i}`,
        is_free: i % 2 === 0,
        pricing: i % 2 === 0 ? null : { prompt: 0.01, completion: 0.02 },
        connection_id: i % 2 === 0 ? "c1" : "c2",
      }),
    );
    const result = buildCandidates({
      primaryId: null,
      fallbackIds: [],
      strategy: "auto",
      models: many,
      connections: [
        conn(),
        conn({ id: "c2", name: "Second", provider: "groq", billing_mode: "paid" }),
      ],
      policy: { freeOnly: false, spendCapUsd: 20, monthSpendUsd: 0 },
      needs: ["tools"],
    });
    expect(result.candidates).toHaveLength(400);
    expect(result.candidates.slice(0, 200).every((c) => c.model.is_free === true)).toBe(true);
  });

  it("garde un modèle dont les capacités sont inconnues (le fournisseur ne les publie pas)", () => {
    const m = [
      model({ id: "u", is_free: true, capabilities: ["text"], capabilities_source: "inferred" }),
    ];
    expect(
      buildCandidates({
        primaryId: "u",
        fallbackIds: [],
        strategy: "manual",
        models: m,
        connections,
        policy: freeOnly,
        needs: ["tools"],
      }).candidates,
    ).toHaveLength(1);
  });
  it("sans modèle autorisé, ne renvoie aucun candidat", () => {
    expect(
      buildCandidates({
        primaryId: "fb-paid",
        fallbackIds: [],
        strategy: "manual",
        models,
        connections,
        policy: freeOnly,
        needs: [],
      }).candidates,
    ).toHaveLength(0);
  });
});

describe("découverte des modèles", () => {
  it("lit capacités, contexte et gratuité depuis OpenRouter", () => {
    const [free, paid] = parseModels("openrouter", {
      data: [
        {
          id: "meta/llama:free",
          name: "Llama (free)",
          context_length: 131072,
          architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
          supported_parameters: ["tools", "temperature"],
          pricing: { prompt: "0", completion: "0" },
          top_provider: { max_completion_tokens: 4096 },
        },
        {
          id: "x/pro",
          architecture: { input_modalities: ["text"], output_modalities: ["text"] },
          supported_parameters: [],
          pricing: { prompt: "0.000003", completion: "0.000015" },
        },
      ],
    });
    expect(free).toMatchObject({
      model_id: "meta/llama:free",
      is_free: true,
      context_length: 131072,
      max_output: 4096,
      capabilities_source: "api",
    });
    expect(free?.capabilities).toEqual(expect.arrayContaining(["text", "tools", "vision"]));
    expect(paid?.is_free).toBe(false);
    expect(paid?.pricing).toEqual({ prompt: 3, completion: 15 });
    expect(paid?.capabilities).not.toContain("tools");
  });
  it("n'invente pas de tarif quand le fournisseur n'en donne pas", () => {
    const [m] = parseModels("groq", {
      data: [
        { id: "llama-3.3-70b-versatile", context_window: 131072, active: true },
        { id: "old", active: false },
      ],
    });
    expect(m).toMatchObject({
      is_free: null,
      pricing: null,
      capabilities_source: "inferred",
      context_length: 131072,
    });
    expect(parseModels("groq", { data: [{ id: "old", active: false }] })).toHaveLength(0);
  });
  it("lit les formats Gemini, Mistral et Cloudflare", () => {
    expect(
      parseModels("gemini", {
        models: [
          {
            name: "models/gemini-x",
            displayName: "Gemini X",
            inputTokenLimit: 1000,
            supportedGenerationMethods: ["generateContent"],
          },
        ],
      })[0],
    ).toMatchObject({ model_id: "gemini-x", capabilities: ["text"], context_length: 1000 });
    expect(
      parseModels("mistral", {
        data: [
          {
            id: "m",
            capabilities: { completion_chat: true, function_calling: true, vision: false },
            max_context_length: 32000,
          },
        ],
      })[0]?.capabilities,
    ).toEqual(["text", "tools"]);
    expect(
      parseModels("cloudflare", {
        result: [
          {
            name: "@cf/x",
            task: { name: "Text Generation" },
            properties: [
              { property_id: "function_calling", value: "true" },
              { property_id: "context_window", value: "8000" },
            ],
          },
        ],
      })[0],
    ).toMatchObject({ capabilities: ["text", "tools"], context_length: 8000 });
  });
  it("classe embeddings, transcription et images d'après le nom, à défaut d'information", () => {
    const ids = parseModels("openai", {
      data: [
        { id: "text-embedding-3-small" },
        { id: "whisper-1" },
        { id: "gpt-image-1" },
        { id: "gpt-x" },
      ],
    }).map((m) => m.capabilities[0]);
    expect(ids).toEqual(["embeddings", "audio_in", "image_gen", "text"]);
  });
  it("construit la requête propre à chaque fournisseur sans mettre la clé dans l'URL", () => {
    expect(
      modelsRequest({ provider: "anthropic", baseUrl: null, extra: {} }, "k").headers["x-api-key"],
    ).toBe("k");
    const g = modelsRequest({ provider: "gemini", baseUrl: null, extra: {} }, "secretkey");
    expect(g.url).not.toContain("secretkey");
    expect(() => modelsRequest({ provider: "cloudflare", baseUrl: null, extra: {} }, "k")).toThrow(
      DiscoveryError,
    );
    expect(() => modelsRequest({ provider: "custom", baseUrl: null, extra: {} }, "k")).toThrow(
      DiscoveryError,
    );
  });
  it("parcourt les pages Gemini jusqu'au dernier nextPageToken", async () => {
    const called: string[] = [];
    const fetcher = async (url: string) => {
      if (url.includes("dns-query")) return Response.json({});
      called.push(url);
      const u = new URL(url);
      if (!u.searchParams.has("pageToken")) {
        return Response.json({
          models: [{ name: "models/gemini-page-1", supportedGenerationMethods: ["generateContent"] }],
          nextPageToken: "cursor-2",
        });
      }
      return Response.json({
        models: [{ name: "models/gemini-page-2", supportedGenerationMethods: ["generateContent"] }],
      });
    };
    const models = await discoverModels(
      { provider: "gemini", baseUrl: null, extra: {} },
      "key",
      fetcher,
    );
    expect(models.map((m) => m.model_id)).toEqual(["gemini-page-1", "gemini-page-2"]);
    expect(called).toHaveLength(2);
  });

  it("signale une clé refusée et dédoublonne", async () => {
    const deny = async () => new Response("no", { status: 401 });
    await expect(
      discoverModels({ provider: "openai", baseUrl: null, extra: {} }, "bad", deny),
    ).rejects.toMatchObject({ status: 401 });
    const dup = async (url: string) =>
      url.includes("dns-query")
        ? Response.json({})
        : Response.json({ data: [{ id: "a" }, { id: "a" }, { id: "b" }] });
    expect(
      await discoverModels({ provider: "openai", baseUrl: null, extra: {} }, "k", dup),
    ).toHaveLength(2);
  });
  it("refuse un fournisseur personnalisé pointant vers une adresse interne", async () => {
    await expect(
      discoverModels(
        { provider: "custom", baseUrl: "https://192.168.0.10/v1", extra: {} },
        "k",
        async () => Response.json({ data: [] }),
      ),
    ).rejects.toThrow(/interne/);
  });
});
