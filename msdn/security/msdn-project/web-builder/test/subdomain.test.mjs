// Adresse automatique des sites : projet.<suffixe> quand SITES_HOST_SUFFIX est réglé, sinon l'adresse historique.
import assert from "node:assert/strict";
import { test } from "node:test";
import { siteUrl, sitesHostSuffix } from "../src/lib/projects.js";
import sites from "../src/sites.js";

test("sans suffixe, l'adresse historique est conservée", () => {
  assert.equal(siteUrl({ SITES_BASE_URL: "https://msdn-sites.example.workers.dev/" }, "boutique"), "https://msdn-sites.example.workers.dev/boutique/");
});

test("avec suffixe, chaque projet reçoit son sous-domaine en HTTPS", () => {
  assert.equal(siteUrl({ SITES_HOST_SUFFIX: "msdigitalnetwork.site" }, "boutique"), "https://boutique.msdigitalnetwork.site/");
  assert.equal(sitesHostSuffix({ SITES_HOST_SUFFIX: " .Sites.Example.com. " }), "sites.example.com");
  assert.equal(sitesHostSuffix({ SITES_HOST_SUFFIX: "https://x/y" }), "", "une valeur invalide est ignorée");
});

test("un sous-domaine sans projet répond « Site introuvable », sans lire un autre projet", async () => {
  const asked = [];
  const env = {
    SITES_BASE_URL: "https://msdn-sites.example.workers.dev", SITES_HOST_SUFFIX: "msdigitalnetwork.site",
    DB: { prepare: (sql) => ({ bind: (...a) => ({ first: async () => { asked.push([sql, a]); return null; } }) }) },
  };
  const res = await sites.fetch(new Request("https://inconnu.msdigitalnetwork.site/"), env);
  assert.equal(res.status, 404);
  assert.deepEqual(asked[0], ["SELECT * FROM projects WHERE slug=?", ["inconnu"]]);
});
