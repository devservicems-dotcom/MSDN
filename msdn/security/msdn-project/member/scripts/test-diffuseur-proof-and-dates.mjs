// Tests des règles ajoutées lors de la correction du 20 nov. 2026 :
// dates calendaires des campagnes, champs réseau/lien public des preuves Diffuseur, clé anti-doublon.
import assert from "node:assert/strict";
import { isRealIsoDate, sanitizeCampaign } from "../server/_campaign.js";
import { validateProofInput, publicationKey, proofIndexKey, validateRulesAccepted } from "../server/_diffuseur-rules.js";

// Dates réelles
for (const d of ["2026-02-28", "2028-02-29", "2026-12-31"]) assert.equal(isRealIsoDate(d), true, `date valide ${d}`);
for (const d of ["2026-99-99", "2026-02-30", "2027-02-29", "2026-13-01", "2026-00-10", "2026-01-00", "26-01-01", "", "2026-1-1"]) assert.equal(isRealIsoDate(d), false, `date refusée ${d}`);

// Campagnes achetées : une date impossible ne doit plus passer
const base = { packageId: "p100", title: "Campagne test", description: "Description", targetAudience: "Public", targetUrl: "https://example.com/offre" };
assert.match(sanitizeCampaign({ ...base, startDate: "2026-99-99", endDate: "2026-99-99" }).error, /invalides/);
assert.match(sanitizeCampaign({ ...base, startDate: "2026-02-30", endDate: "2026-03-01" }).error, /invalides/);
assert.match(sanitizeCampaign({ ...base, startDate: "2026-05-10", endDate: "2026-05-01" }).error, /invalides/);
assert.ok(!sanitizeCampaign({ ...base, startDate: "2026-05-01", endDate: "2026-05-10" }).error, "période valide acceptée");

// Preuves : WhatsApp uniquement (décision du 20 nov. 2026)
assert.equal(validateProofInput({ platform: "whatsapp" }).ok, true, "WhatsApp accepté");
assert.equal(validateProofInput({ platform: "WhatsApp" }).ok, true, "casse ignorée");
for (const p of ["tiktok", "facebook", "instagram", "telegram", "youtube", "website", "other", "", "constructor"]) {
  assert.equal(validateProofInput({ platform: p }).ok, false, `${p} refusé`);
}
assert.equal(validateProofInput({ platform: "whatsapp", publicationUrl: "https://tiktok.com/x" }).value.publicationUrl, "", "lien ignoré pour WhatsApp");

// Clé anti-doublon : suivi ignoré, identifiants conservés
assert.equal(publicationKey("https://www.tiktok.com/@a/video/1/?utm_campaign=z#x"), publicationKey("https://tiktok.com/@a/video/1"), "suivi et slash final ignorés");
assert.notEqual(publicationKey("https://www.youtube.com/watch?v=AbC"), publicationKey("https://www.youtube.com/watch?v=abc"), "identifiants YouTube sensibles à la casse");
assert.notEqual(publicationKey("https://www.youtube.com/watch?v=one"), publicationKey("https://www.youtube.com/watch?v=two"), "deux vidéos YouTube distinctes");
assert.equal(publicationKey("https://youtube.com/watch?v=one&utm_source=x"), publicationKey("https://www.youtube.com/watch?v=one"), "utm retiré, v conservé");
assert.equal(publicationKey("https://m.facebook.com/p/1"), "facebook.com/p/1", "préfixe m. retiré");

// Clé d'index RTDB : caractères interdits remplacés, clés longues hachées de façon stable
const k1 = await proofIndexKey("pub:tiktok.com/@a/video/1.5");
assert.ok(!/[.#$\[\]\/]/.test(k1), "pas de caractère interdit RTDB");
assert.equal(await proofIndexKey("pub:x"), "pub:x".replace(/[.#$\[\]\/]/g, "_"));
const long = "pub:" + "a".repeat(900);
const h1 = await proofIndexKey(long), h2 = await proofIndexKey(long);
assert.equal(h1, h2, "hash stable");
assert.ok(h1.length < 100, "clé longue réduite");

// Acceptation des règles obligatoire
assert.equal(validateRulesAccepted({}).ok, false, "règles non acceptées refusées");
assert.equal(validateRulesAccepted({ acceptedRules: "on" }).ok, false, "valeur non booléenne refusée");
assert.equal(validateRulesAccepted({ acceptedRules: true }).ok, true, "règles acceptées");

console.log("test-diffuseur-proof-and-dates: OK");

// Budget des campagnes achetées : 100 % du prix payé (règle validée le 20 nov. 2026)
import { campaignUpdates } from "../server/_campaign.js";
{
  const fakeDb = { ref: () => ({ push: () => ({ key: "n1" }) }) };
  const order = { id: "ord1", referenceExterne: "REF123", campaign: { ...base, packageId: "p500", mediaUrl: "", mediaType: "", category: "Visibilité", channel: "Visibilité", productId: "", audience: "users", startDate: "2026-12-01", endDate: "2026-12-31" }, createdAt: 1, method: "KomiPay" };
  const r = campaignUpdates(fakeDb, order, "uid1", 2, {});
  assert.equal(r.campaign.budgetFcfa, 4500, "budgetFcfa = prix payé");
  assert.equal(r.campaign.budget, 4500, "budget = prix payé");
  console.log("budget campagne payée : OK");
}
