// @vitest-environment node
// La couche d'accès aux données, testée sur une vraie base SQLite avec les vraies migrations.
import { beforeEach, describe, expect, it } from "vitest";
import { createD1Client } from "@/lib/cloudflare/d1-client";
import { createTestD1, seedUser, type TestD1 } from "./helpers/d1-shim";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let d1: TestD1;
const as = (userId: string, isAdmin = false) => createD1Client({ db: d1 as any, userId, isAdmin });
beforeEach(() => {
  d1 = createTestD1();
  seedUser(d1, A, "a@test.io", { admin: true });
  seedUser(d1, B, "b@test.io");
});

describe("types renvoyés", () => {
  it("rend de vrais booléens (pas 0/1) pour les colonnes booléennes", async () => {
    const { data } = await as(A).from("user_settings").select("*").maybeSingle();
    expect(data.free_only).toBe(true);
    expect(data.reduce_motion).toBe(false);
    const c = await as(A)
      .from("provider_connections")
      .insert({ provider: "openai", name: "OA", billing_mode: "paid" })
      .select("*")
      .single();
    expect(c.data.enabled).toBe(true);
    expect(c.data.is_default).toBe(false);
    const m = await as(A)
      .from("provider_models")
      .insert({ connection_id: c.data.id, model_id: "x", capabilities: ["text"], is_free: true })
      .select("*")
      .single();
    expect(m.data.available).toBe(true);
    expect(m.data.is_free).toBe(true);
    const m2 = await as(A)
      .from("provider_models")
      .insert({ connection_id: c.data.id, model_id: "y", capabilities: [] })
      .select("*")
      .single();
    expect(m2.data.is_free).toBeNull();
  });
  it("décode les colonnes JSON et tableaux", async () => {
    const { data } = await as(A)
      .from("agents")
      .insert({
        name: "Ag",
        tools: ["files", "terminal"],
        permissions: { confirm_sensitive: true },
        fallback_model_ids: [],
      })
      .select("*")
      .single();
    expect(data.tools).toEqual(["files", "terminal"]);
    expect(data.permissions).toEqual({ confirm_sensitive: true });
    expect(data.archived).toBe(false);
  });
  it("renvoie les dates par défaut en ISO UTC", async () => {
    const { data } = await as(A).from("projects").insert({ name: "P" }).select("*").single();
    expect(data.created_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    expect(Math.abs(Date.now() - new Date(data.created_at).getTime())).toBeLessThan(5000);
  });
});

describe("filtres et tri", () => {
  it("filtre les booléens et compte", async () => {
    const c = await as(A)
      .from("provider_connections")
      .insert({ provider: "openai", name: "OA" })
      .select("id")
      .single();
    await as(A)
      .from("provider_models")
      .insert([
        { connection_id: c.data.id, model_id: "m1", capabilities: ["text"], available: true },
        { connection_id: c.data.id, model_id: "m2", capabilities: ["text"], available: false },
      ]);
    const r = await as(A)
      .from("provider_models")
      .select("id", { count: "exact", head: true })
      .eq("connection_id", c.data.id)
      .eq("available", true);
    expect(r.count).toBe(1);
    const t = await as(A)
      .from("provider_models")
      .select("model_id")
      .contains("capabilities", ["text"])
      .order("model_id");
    expect(t.data.map((x: any) => x.model_id)).toEqual(["m1", "m2"]);
  });
  it("compare les dates de formats mélangés (défaut SQLite et ISO) correctement", async () => {
    const p = await as(A).from("projects").insert({ name: "P" }).select("id").single();
    const old = new Date(Date.now() - 3600_000).toISOString();
    const future = new Date(Date.now() + 3600_000).toISOString();
    expect((await as(A).from("projects").select("id").gte("created_at", old)).data).toHaveLength(1);
    expect((await as(A).from("projects").select("id").gte("created_at", future)).data).toHaveLength(
      0,
    );
    expect(p.data.id).toBeTruthy();
  });
  it("trie par date puis par ordre d'insertion (stable)", async () => {
    const ag = await as(A).from("agents").insert({ name: "Ag" }).select("id").single();
    const cv = await as(A)
      .from("conversations")
      .insert({ agent_id: ag.data.id })
      .select("id")
      .single();
    for (const [i, role] of ["user", "assistant", "user", "assistant"].entries())
      await as(A)
        .from("messages")
        .insert({ conversation_id: cv.data.id, role, content: String(i) });
    const asc = await as(A)
      .from("messages")
      .select("content")
      .eq("conversation_id", cv.data.id)
      .order("created_at");
    expect(asc.data.map((m: any) => m.content)).toEqual(["0", "1", "2", "3"]);
    const desc = await as(A)
      .from("messages")
      .select("content")
      .eq("conversation_id", cv.data.id)
      .order("created_at", { ascending: false })
      .limit(2);
    expect(desc.data.map((m: any) => m.content)).toEqual(["3", "2"]);
  });
});

describe("écriture", () => {
  it("upsert par clé composite met à jour sans dupliquer", async () => {
    const p = await as(A).from("projects").insert({ name: "P" }).select("id").single();
    for (const content of ["v1", "v2"])
      await as(A)
        .from("project_files")
        .upsert(
          { project_id: p.data.id, path: "a.txt", content, size: 2, mime: "text/plain" },
          { onConflict: "project_id,path" },
        );
    const r = await as(A).from("project_files").select("content").eq("project_id", p.data.id);
    expect(r.data).toEqual([{ content: "v2" }]);
  });
  it("une modification sans filtre ne touche que les lignes du propriétaire ; une référence d'un autre compte est refusée", async () => {
    await as(A).from("projects").insert({ name: "PA" });
    await as(B).from("projects").insert({ name: "PB0" });
    await as(A).from("projects").update({ name: "x" });
    expect((await as(B).from("projects").select("name")).data).toEqual([{ name: "PB0" }]);
    const pb = await as(B).from("projects").insert({ name: "PB" }).select("id").single();
    const r = await as(A).from("agents").insert({ name: "X", project_id: pb.data.id });
    expect(r.error?.message).toMatch(/Référence project_id/);
  });
  it("relations : abonnement + formule, agent + Skills intégrés", async () => {
    const sub = await as(A).from("subscriptions").select("plan_id, plans(limits)").maybeSingle();
    expect(sub.data.plans.limits.agents).toBe(2);
    const sk = await as(A)
      .from("skills")
      .select("id,slug,name")
      .eq("slug", "debugging")
      .maybeSingle();
    expect(sk.data.id).toBeTruthy();
    const ag = await as(A).from("agents").insert({ name: "Ag" }).select("id").single();
    const link = await as(A)
      .from("agent_skills")
      .insert({ agent_id: ag.data.id, skill_id: sk.data.id });
    expect(link.error).toBeNull();
    const rel = await as(A)
      .from("agent_skills")
      .select("skills(name,content,enabled)")
      .eq("agent_id", ag.data.id);
    expect(rel.data[0].skills.enabled).toBe(true);
  });
});

describe("isolation entre comptes", () => {
  it("un membre ne voit ni ne modifie les données d'un autre", async () => {
    await as(B).from("agents").insert({ name: "Secret B" });
    expect((await as(A).from("agents").select("name")).data.map((x: any) => x.name)).not.toContain(
      "Secret B",
    );
    const up = await as(A)
      .from("agents")
      .update({ name: "pirate" })
      .eq("name", "Secret B")
      .select("id");
    expect(up.data).toHaveLength(0);
  });
  it("les 18 Skills intégrés ont tous un identifiant et sont visibles par tous", async () => {
    const r = await as(B).from("skills").select("id,is_builtin");
    expect(r.data).toHaveLength(18);
    expect(r.data.every((s: any) => !!s.id && s.is_builtin === true)).toBe(true);
  });
  it("réserve les réglages de plateforme à l'administrateur", async () => {
    expect(
      (await as(B).from("platform_settings").update({ value: "{}" }).eq("key", "billing")).error
        ?.message,
    ).toMatch(/administrateur/);
    expect(
      (
        await as(A, true)
          .from("platform_settings")
          .update({ value: '{"enabled":false}' })
          .eq("key", "billing")
      ).error,
    ).toBeNull();
  });
});
