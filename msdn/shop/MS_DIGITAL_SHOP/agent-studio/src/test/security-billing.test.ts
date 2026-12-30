// @vitest-environment node
// Un membre ne doit pas pouvoir modifier sa formule ni effacer sa consommation depuis le client.
import { beforeEach, describe, expect, it } from "vitest";
import { createD1Client } from "@/lib/cloudflare/d1-client";
import { createTestD1, seedUser, type TestD1 } from "./helpers/d1-shim";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let d1: TestD1;
const as = (userId: string, isAdmin = false, trusted = false) =>
  createD1Client({ db: d1 as any, userId, isAdmin, trusted } as any);
beforeEach(() => {
  d1 = createTestD1();
  seedUser(d1, A, "a@test.io", { admin: true });
  seedUser(d1, B, "b@test.io");
});

describe("facturation protégée côté serveur", () => {
  it("refuse à un membre de changer sa propre formule", async () => {
    const r = await as(B)
      .from("subscriptions")
      .update({ plan_id: "pro" })
      .eq("user_id", B)
      .select("*");
    expect(r.error).not.toBeNull();
  });
  it("refuse à un membre de créer ou remplacer son abonnement", async () => {
    const r = await as(B)
      .from("subscriptions")
      .upsert({ plan_id: "pro" }, { onConflict: "user_id" })
      .select("*");
    expect(r.error).not.toBeNull();
  });
  it("refuse à un membre d'effacer ou modifier sa consommation", async () => {
    d1.prepare(
      "INSERT INTO usage_events (id,user_id,model,prompt_tokens,completion_tokens) VALUES ('u1',?,'m',10,10)",
    )
      .bind(B)
      .run();
    const del = await as(B).from("usage_events").delete().eq("user_id", B);
    const upd = await as(B).from("usage_events").update({ prompt_tokens: 0 }).eq("user_id", B);
    expect(del.error).not.toBeNull();
    expect(upd.error).not.toBeNull();
    const left = await as(B).from("usage_events").select("*");
    expect(left.data).toHaveLength(1);
  });
  it("laisse l'administrateur gérer les abonnements", async () => {
    const r = await as(A, true).from("subscriptions").update({ plan_id: "pro" }).eq("user_id", B);
    expect(r.error?.message).toBeUndefined();
  });
});
