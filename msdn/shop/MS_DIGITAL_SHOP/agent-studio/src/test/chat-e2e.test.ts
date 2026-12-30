// @vitest-environment node
// Le chemin complet « message -> routage -> modèle -> réponse enregistrée », sur une vraie base SQLite (seul le réseau IA est simulé).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/vault.server", () => ({
  getSecret: async () => "sk-test-secret-123456",
  putSecret: async () => undefined,
  deleteSecret: async () => undefined,
}));
import {
  addAgent,
  addConnection,
  addConversation,
  addModel,
  chat,
  chatReply,
  installFakeFetch,
  makeEnv,
  restoreFetch,
  setFreeOnly,
  type Env,
} from "./helpers/chat-harness";

let env: Env;
beforeEach(() => {
  env = makeEnv();
});
afterEach(() => restoreFetch());

describe("chat : réponse simple", () => {
  it("répond, enregistre les deux messages, la tâche, l'usage et le modèle utilisé", async () => {
    await setFreeOnly(env, false);
    const conn = await addConnection(env, { provider: "openai", billing_mode: "paid" });
    await addModel(env, conn, { model_id: "gpt-test" });
    const { calls } = installFakeFetch(() => chatReply("Bonjour, je suis prêt !"));
    const agent = await addAgent(env);
    const conversationId = await addConversation(env, agent);
    const r = await chat(env, { conversationId, text: "Salut" });
    expect(r.error).toBeNull();
    expect(r.status).toBe("success");
    expect(r.text).toBe("Bonjour, je suis prêt !");
    expect(calls[0]?.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer sk-test-secret-123456");
    const msgs = (
      await env.db
        .from("messages")
        .select("role,content,meta")
        .eq("conversation_id", conversationId)
        .order("created_at")
    ).data;
    expect(msgs.map((m: any) => m.role)).toEqual(["user", "assistant"]);
    expect(msgs[1].meta.model).toContain("gpt-test");
    const task = (
      await env.db
        .from("tasks")
        .select("status,model_used")
        .eq("conversation_id", conversationId)
        .maybeSingle()
    ).data;
    expect(task.status).toBe("success");
    expect((await env.db.from("usage_events").select("model,prompt_tokens")).data).toHaveLength(1);
    expect(
      (await env.db.from("conversations").select("title").eq("id", conversationId).maybeSingle())
        .data.title,
    ).toBe("Salut");
  });
});

describe("chat : mode « gratuit uniquement » (réglage par défaut)", () => {
  it("utilise un modèle gratuit confirmé par l'API", async () => {
    const conn = await addConnection(env, { provider: "openrouter", billing_mode: "unknown" });
    await addModel(env, conn, {
      model_id: "vendor/free-model:free",
      is_free: true,
      pricing: { prompt: 0, completion: 0 },
    });
    installFakeFetch(() => chatReply("ok gratuit"));
    const conversationId = await addConversation(env, await addAgent(env));
    const r = await chat(env, { conversationId, text: "test" });
    expect(r.error).toBeNull();
    expect(r.text).toBe("ok gratuit");
  });
  it("utilise une connexion déclarée « offre gratuite »", async () => {
    const conn = await addConnection(env, { provider: "groq", billing_mode: "free_tier" });
    await addModel(env, conn, { model_id: "llama-test" });
    installFakeFetch(() => chatReply("ok offre gratuite"));
    const conversationId = await addConversation(env, await addAgent(env));
    expect((await chat(env, { conversationId, text: "test" })).text).toBe("ok offre gratuite");
  });
  it("bloque avec une explication claire quand aucun modèle n'est gratuit", async () => {
    const conn = await addConnection(env, { provider: "openai", billing_mode: "paid" });
    await addModel(env, conn, { model_id: "gpt-payant" });
    installFakeFetch(() => chatReply("ne doit pas arriver"));
    const conversationId = await addConversation(env, await addAgent(env));
    const r = await chat(env, { conversationId, text: "test" });
    expect(r.status).toBe("blocked");
    expect(r.error).toMatch(/gratuit|Aucun modèle/i);
  });
});

describe("chat : secours automatique entre fournisseurs", () => {
  it("bascule sur le fournisseur suivant quand le premier est limité (429)", async () => {
    await setFreeOnly(env, false);
    const c1 = await addConnection(env, {
      provider: "openai",
      name: "OpenAI",
      billing_mode: "paid",
    });
    const c2 = await addConnection(env, { provider: "groq", name: "Groq", billing_mode: "paid" });
    await addModel(env, c1, { model_id: "gpt-a" });
    await addModel(env, c2, { model_id: "llama-b" });
    let openaiCalls = 0;
    installFakeFetch((req) => {
      if (req.url.includes("openai.com")) {
        openaiCalls++;
        return Response.json({ error: { message: "Rate limit reached" } }, { status: 429 });
      }
      return chatReply("réponse du secours");
    });
    const conversationId = await addConversation(env, await addAgent(env));
    const r = await chat(env, { conversationId, text: "test" });
    expect(r.error).toBeNull();
    expect(r.text).toBe("réponse du secours");
    expect(r.events.some((e) => e.type === "model_switch")).toBe(openaiCalls > 0);
  });
  it("explique l'échec de tous les modèles et conserve la mission", async () => {
    await setFreeOnly(env, false);
    const c1 = await addConnection(env, { provider: "openai", billing_mode: "paid" });
    await addModel(env, c1, { model_id: "gpt-a" });
    installFakeFetch(() =>
      Response.json({ error: { message: "Incorrect API key provided" } }, { status: 401 }),
    );
    const conversationId = await addConversation(env, await addAgent(env));
    const r = await chat(env, { conversationId, text: "test" });
    expect(r.status).toBe("blocked");
    expect(r.error).toMatch(/aucun des modèles/i);
    expect(r.error).not.toMatch(/openai|gpt-a/i);
    const conn = (
      await env.db
        .from("provider_connections")
        .select("last_test_status,last_error")
        .eq("id", c1)
        .maybeSingle()
    ).data;
    expect(conn.last_test_status).toBe("error");
  });
});

describe("chat : parcours de tous les modèles", () => {
  it("essaie un par un jusqu'à 15 modèles avant d'abandonner", async () => {
    await setFreeOnly(env, false);
    const c1 = await addConnection(env, { provider: "openai", billing_mode: "paid" });
    for (let i = 0; i < 15; i++) await addModel(env, c1, { model_id: `m-${i}` });
    let calls = 0;
    installFakeFetch(() => {
      calls++;
      return calls < 15
        ? Response.json({ error: { message: "model not found" } }, { status: 404 })
        : chatReply("enfin");
    });
    const conversationId = await addConversation(env, await addAgent(env));
    const r = await chat(env, { conversationId, text: "test" });
    expect(r.text).toBe("enfin");
  });
});

describe("chat : modèle choisi pour l'agent", () => {
  it("essaie d'abord le modèle principal choisi", async () => {
    await setFreeOnly(env, false);
    const conn = await addConnection(env, { provider: "openai", billing_mode: "paid" });
    await addModel(env, conn, { model_id: "gpt-un" });
    const two = await addModel(env, conn, { model_id: "gpt-deux" });
    const { calls } = installFakeFetch(() => chatReply("ok"));
    const conversationId = await addConversation(
      env,
      await addAgent(env, { primary_model_id: two }),
    );
    await chat(env, { conversationId, text: "test" });
    expect(calls[0]?.body.model).toBe("gpt-deux");
  });
  it("mode manuel sans modèle : explique quoi faire", async () => {
    await setFreeOnly(env, false);
    const conn = await addConnection(env, { provider: "openai", billing_mode: "paid" });
    await addModel(env, conn, { model_id: "gpt-un" });
    installFakeFetch(() => chatReply("non"));
    const conversationId = await addConversation(
      env,
      await addAgent(env, { routing_strategy: "manual" }),
    );
    const r = await chat(env, { conversationId, text: "test" });
    expect(r.error).toMatch(/routage automatique est désactivé/);
  });
});
