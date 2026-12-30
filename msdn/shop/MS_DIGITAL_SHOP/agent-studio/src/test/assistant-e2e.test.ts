// @vitest-environment node
// L'Assistant MS : une vraie discussion où le « modèle » appelle les outils du studio, sur une vraie base SQLite.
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
import { ASSISTANT_INSTRUCTIONS } from "@/lib/core/agent-templates";

let env: Env;
let conversationId: string;
beforeEach(async () => {
  env = makeEnv();
  await setFreeOnly(env, false);
  const conn = await addConnection(env, {
    provider: "openai",
    name: "OpenAI",
    billing_mode: "paid",
  });
  await addModel(env, conn, { model_id: "gpt-test" });
  const assistant = await addAgent(env, {
    name: "Assistant MS",
    avatar: "IA",
    instructions: ASSISTANT_INSTRUCTIONS,
    tools: ["studio", "web_fetch"],
    memory_enabled: true,
  });
  conversationId = await addConversation(env, assistant);
});
afterEach(() => restoreFetch());

/** Simule un modèle qui enchaîne les appels d'outils puis conclut. */
function script(steps: ({ name: string; args: unknown }[] | string)[]) {
  let i = 0;
  const seen: any[] = [];
  const { calls } = installFakeFetch((req) => {
    seen.push(req.body);
    const s = steps[Math.min(i++, steps.length - 1)]!;
    return typeof s === "string" ? chatReply(s) : chatReply("", s);
  });
  return { calls, seen };
}
const toolOutputs = (body: any): string[] =>
  (body.messages as any[]).filter((m) => m.role === "tool").map((m) => String(m.content));

describe("Assistant MS : créer et configurer des agents par la discussion", () => {
  it("expose les outils du studio et le guide dans sa consigne", async () => {
    const { seen } = script(["Bonjour !"]);
    await chat(env, { conversationId, text: "Crée-moi un agent pour rédiger mes annonces" });
    const names = seen[0].tools.map((t: any) => t.function.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "create_agent",
        "update_agent",
        "list_models",
        "studio_overview",
        "update_settings",
      ]),
    );
    expect(seen[0].messages[0].content).toContain("Guide du studio");
  });

  it("crée un agent Motion Design depuis un modèle, avec ses Skills, puis le décrit", async () => {
    const { seen } = script([
      [{ name: "studio_overview", args: {} }],
      [{ name: "create_agent", args: { template: "motion-design", project: "new" } }],
      "Agent créé !",
    ]);
    const r = await chat(env, { conversationId, text: "Crée-moi un agent motion design" });
    expect(r.error).toBeNull();
    expect(r.text).toBe("Agent créé !");
    const ag = (
      await env.db.from("agents").select("*").eq("name", "Motion Design Pro").maybeSingle()
    ).data;
    expect(ag).toBeTruthy();
    expect(ag.tools).toEqual(["files", "web_fetch", "media", "terminal", "browser"]);
    expect(ag.routing_strategy).toBe("auto");
    expect(ag.project_id).toBeTruthy();
    const skills = (
      await env.db.from("agent_skills").select("skills(slug)").eq("agent_id", ag.id)
    ).data
      .map((x: any) => x.skills.slug)
      .sort();
    expect(skills).toContain("motion-design-code");
    expect(skills).toHaveLength(10);
    const out = toolOutputs(seen[2]).join("\n");
    expect(out).toContain("Agent créé");
    expect(out).toContain("environnement d'exécution"); // avertit : terminal sans runner
  });

  it("modifie un agent : modèle préféré, outils ajoutés, Skill retiré, instructions", async () => {
    const dev = await addAgent(env, { name: "Dev", tools: ["files"] });
    const conn = (await env.db.from("provider_connections").select("id").limit(1).maybeSingle())
      .data.id;
    await addModel(env, conn, { model_id: "gpt-prefere" });
    const { seen } = script([
      [
        {
          name: "update_agent",
          args: {
            agent: "dev",
            add_tools: ["terminal"],
            add_skills: ["debugging", "fullstack-developer"],
            primary_model: "gpt-prefere",
            instructions: "Sois précis.",
          },
        },
      ],
      [
        {
          name: "update_agent",
          args: { agent: "Dev", remove_skills: ["debugging"], memory_enabled: true },
        },
      ],
      "Fait.",
    ]);
    await chat(env, { conversationId, text: "Configure Dev" });
    const ag = (await env.db.from("agents").select("*").eq("id", dev).maybeSingle()).data;
    expect(ag.tools).toEqual(["files", "terminal"]);
    expect(ag.instructions).toBe("Sois précis.");
    expect(ag.memory_enabled).toBe(true);
    expect(ag.primary_model_id).toBeTruthy();
    const skills = (
      await env.db.from("agent_skills").select("skills(slug)").eq("agent_id", dev)
    ).data.map((x: any) => x.skills.slug);
    expect(skills).toEqual(["fullstack-developer"]);
    expect(toolOutputs(seen[1]).join("")).toContain("Agent mis à jour");
  });

  it("refuse proprement une référence inconnue et le droit « studio » donné à un autre agent", async () => {
    const { seen } = script([
      [{ name: "create_agent", args: { name: "X", skills: ["n-existe-pas"], tools: ["studio"] } }],
      "Je corrige.",
    ]);
    await chat(env, { conversationId, text: "test" });
    const out = toolOutputs(seen[1]).join("\n");
    expect(out).toMatch(/introuvable/);
    expect(out).toMatch(/réservés/);
    expect((await env.db.from("agents").select("id").eq("name", "X")).data).toHaveLength(0);
  });

  it("la suppression d'un agent demande l'accord de l'utilisateur et ne s'exécute pas avant", async () => {
    const victim = await addAgent(env, { name: "À supprimer" });
    script([[{ name: "delete_agent", args: { agent: "À supprimer" } }], "ok"]);
    const r = await chat(env, { conversationId, text: "Supprime l'agent À supprimer" });
    expect(r.events.some((e) => e.type === "confirm")).toBe(true);
    expect(r.status).toBe("waiting");
    expect((await env.db.from("agents").select("id").eq("id", victim)).data).toHaveLength(1);
  });

  it("autoriser les dépenses est un réglage sensible soumis à confirmation ; lire les réglages ne l'est pas", async () => {
    script([[{ name: "update_settings", args: { free_only: false, spend_cap_usd: 20 } }], "ok"]);
    const r = await chat(env, { conversationId, text: "Autorise les modèles payants" });
    expect(r.events.some((e) => e.type === "confirm")).toBe(true);
    await setFreeOnly(env, true);
    expect(
      (await env.db.from("user_settings").select("free_only").maybeSingle()).data.free_only,
    ).toBe(true);
  });

  it("liste modèles, connexions, Skills et ouvre une discussion avec un lien", async () => {
    const dev = await addAgent(env, { name: "Dev" });
    const { seen } = script([
      [
        { name: "list_models", args: { query: "gpt" } },
        { name: "list_connections", args: {} },
        { name: "list_skills", args: { query: "vidéo" } },
        { name: "start_conversation", args: { agent: "Dev" } },
      ],
      "Voilà.",
    ]);
    await chat(env, { conversationId, text: "Montre-moi" });
    const out = toolOutputs(seen[1]).join("\n");
    expect(out).toContain("gpt-test");
    expect(out).toContain("OpenAI");
    expect(out).toContain("video-editing");
    expect(out).toMatch(/\[Ouvrir la discussion\]\(\/chat\/[0-9a-f-]{36}\)/);
    expect((await env.db.from("conversations").select("id").eq("agent_id", dev)).data).toHaveLength(
      1,
    );
  });

  it("crée un Skill personnel et un projet, puis copie et archive un agent", async () => {
    await addAgent(env, { name: "Source", tools: ["files"] });
    const { seen } = script([
      [
        {
          name: "create_skill",
          args: { name: "Style maison", description: "Quand écrire", content: "Toujours tutoyer." },
        },
        { name: "create_project", args: { name: "Mon site" } },
        { name: "duplicate_agent", args: { agent: "Source", new_name: "Source 2" } },
        { name: "archive_agent", args: { agent: "Source" } },
      ],
      "ok",
    ]);
    await chat(env, { conversationId, text: "Fais tout ça" });
    expect(toolOutputs(seen[1]).join("\n")).not.toMatch(/introuvable|impossible/i);
    expect(
      (
        await env.db
          .from("skills")
          .select("slug,is_builtin")
          .eq("name", "Style maison")
          .maybeSingle()
      ).data,
    ).toMatchObject({ slug: "style-maison", is_builtin: false });
    expect((await env.db.from("projects").select("id").eq("name", "Mon site")).data).toHaveLength(
      1,
    );
    expect(
      (await env.db.from("agents").select("archived").eq("name", "Source 2").maybeSingle()).data
        .archived,
    ).toBe(false);
    expect(
      (await env.db.from("agents").select("archived").eq("name", "Source").maybeSingle()).data
        .archived,
    ).toBe(true);
  });
});
