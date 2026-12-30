// Aperçu local avec données de démonstration : node test/dev-preview.mjs [port]
import { writeFileSync } from "node:fs";
import { createHarness } from "./harness.mjs";

const port = Number(process.argv[2] || 8799);
const h = await createHarness({ port });
h.profiles.demo = { planStatus: "active", planId: "vip", name: "Aïcha Moussa" };
h.profiles["8hq8VLvE3VXVPNANM6kyuWmw4k43"] = { name: "Fondateur" };
const user = await h.token("demo", { name: "Aïcha Moussa" });
const founder = await h.token("8hq8VLvE3VXVPNANM6kyuWmw4k43", { name: "Fondateur" });
const p = (await h.call("/api/projects", { method: "POST", auth: user, body: { name: "Boutique Aïcha" } })).data;
await h.call(`/api/projects/${p.id}/deploy`, { method: "POST", auth: user });
await h.call("/api/projects", { method: "POST", auth: user, body: { name: "Portfolio photo", kind: "app" } });
await h.call("/api/me", { auth: founder });
if (process.env.TOKENS_FILE) writeFileSync(process.env.TOKENS_FILE, JSON.stringify({ user, founder, project: p.id }));
console.log(`Aperçu prêt sur http://localhost:${port}/builder/`);
