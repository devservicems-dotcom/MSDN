import assert from "node:assert/strict";
import { test } from "node:test";
import { notify } from "../src/lib/store.js";

test("une notification répétée n'est pas recréée", async () => {
  let inserts = 0;
  const env = { DB: { prepare: (sql) => ({ bind: () => ({ first: async () => (inserts ? { id: "a" } : null), run: async () => { if (sql.startsWith("INSERT")) inserts++; } }) }) } };
  const n = { type: "quota_warning", title: "t", message: "m" };
  await notify(env, "u", n);
  await notify(env, "u", n);
  assert.equal(inserts, 1);
});
