// Tests : signalements Diffuseur (validation, route, règles de lecture), affichage « Mes participations » et absence de prompt() dans la revue.
import assert from "node:assert/strict";
import fs from "node:fs";
import { validateReportInput, REPORT_KINDS } from "../server/_diffuseur-rules.js";

// 1) Validation des signalements
assert.equal(validateReportInput({ kind: "nope", campaignId: "c1", message: "Message assez long" }).ok, false, "type inconnu refusé");
assert.equal(validateReportInput({ kind: "campaign", message: "Message assez long" }).ok, false, "référence obligatoire");
assert.equal(validateReportInput({ kind: "campaign", campaignId: "c1", message: "court" }).ok, false, "message trop court");
assert.equal(validateReportInput({ kind: "campaign", campaignId: "c1", message: "x".repeat(1001) }).ok, false, "message trop long");
assert.equal(validateReportInput({ kind: "verification", campaignId: "c1", message: "Message assez long" }).ok, false, "contestation exige la preuve");
assert.equal(validateReportInput({ kind: "campaign", campaignId: "../x", message: "Message assez long" }).ok, false, "identifiant invalide");
const ok = validateReportInput({ kind: "verification", submissionId: "dif_1_ab", message: "  Les vues sont fausses  " });
assert.equal(ok.ok, true); assert.equal(ok.value.message, "Les vues sont fausses");
assert.ok(Object.keys(REPORT_KINDS).length === 4);

// 2) Règles : lecture du seul propriétaire, aucune écriture client
const rules = JSON.parse(fs.readFileSync("database.rules.json", "utf8")).rules.msdn.v3;
for (const path of ["diffuseurSubmissions", "diffuseurReports"]) {
  assert.equal(rules[path]["$uid"][".read"], "auth != null && auth.uid === $uid", `${path} : lecture propriétaire`);
  assert.equal(rules[path][".write"], undefined, `${path} : pas d'écriture au niveau du chemin`);
  assert.equal(rules[path]["$uid"][".write"], undefined, `${path} : pas d'écriture client`);
}

// 3) Route Worker
const worker = fs.readFileSync("src/worker.js", "utf8");
assert.match(worker, /import h_diffuseur_report from '\.\.\/server\/diffuseur-report\.js'/);
assert.match(worker, /'diffuseur-report': h_diffuseur_report/);

// 4) Revue Diffuseur sans prompt()/confirm()
const app = fs.readFileSync("../founder/public/fondateur/assets/js/app.js", "utf8");
const block = app.slice(app.indexOf("const diffButton=event.target.closest('[data-diff-review]')"), app.indexOf("const taskReviewButton"));
assert.ok(block.length > 0, "bloc de revue trouvé");
assert.doesNotMatch(block, /prompt\(|confirm\(/, "revue Diffuseur sans prompt()/confirm()");
assert.match(app, /diffuseur-review-form/);

// 5) Rendu « Mes participations » et formulaire, exécutés sur des données de test
const member = fs.readFileSync("public/utilisateur/app.js", "utf8");
const start = member.indexOf("const DIFF_STATUS=");
const end = member.indexOf("function diffuseurPage(){");
assert.ok(start > 0 && end > start, "fonctions d'affichage trouvées");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cache = {
  diffuseurSubmissions: [
    { id: "s1", campaignTitle: '<img src=x onerror=alert(1)>', status: "rejected", platform: "tiktok", publicationUrl: "https://www.tiktok.com/@a/video/1", declaredViews: 100, createdAt: Date.now(), rejectionReason: "Vidéo non visible" },
    { id: "s2", campaignTitle: "Campagne B", status: "approved", platform: "youtube", declaredViews: 1000, verifiedViews: 800, rateHalfFcfa: 3, createdAt: Date.now() - 1000 },
  ],
  diffuseurReports: [{ id: "r1", kind: "link", status: "open", createdAt: Date.now() }],
};
const safeUrl = (u) => (/^https:\/\//i.test(String(u)) ? String(u) : "#");
const harness = new Function("esc", "cache", "safeUrl", member.slice(start, member.indexOf("function diffuseurPage(){")) + "; return { diffuseurParticipationsHtml, diffuseurReportHtml, diffuseurCardHtml };");
const { diffuseurParticipationsHtml, diffuseurReportHtml, diffuseurCardHtml } = harness(esc, cache, safeUrl);
const html = diffuseurParticipationsHtml();
assert.match(html, /Vidéo non visible/, "motif de refus affiché");
assert.match(html, /1\D?200 FCFA/, "gain calculé : 800 vues x 3 demi-FCFA / 2 = 1200 FCFA");
assert.doesNotMatch(html, /<img src=x/, "titre de campagne échappé (pas de XSS)");
assert.match(html, /&lt;img src=x/, "titre affiché en texte");
assert.match(html, /Ma publication/, "lien public affiché");
assert.match(html, /Mes signalements/, "signalements affichés");
const form = diffuseurReportHtml([{ id: "c1", title: "Campagne A" }]);
assert.match(form, /id="diffuseurReportForm"/);
assert.match(form, /name="submissionId"/);

// Fiche campagne : informations utiles, échappement, case de règles obligatoire
const card = diffuseurCardHtml({ id: "c1", title: '<b onclick=x>T</b>', channel: "TikTok", category: "Vues", targetAudience: "Afrique", startDate: "2026-12-01", endDate: "2026-12-31", goal: 1000, description: "Publie la vidéo", targetUrl: "https://example.com/offre", mediaUrl: "", cycle: "daily" }, "1,5 FCFA");
assert.doesNotMatch(card, /<b onclick/, "titre de campagne échappé");
assert.match(card, /Canal/); assert.match(card, /Public ciblé/); assert.match(card, /1\D?000 actions/);
assert.match(card, /01\/12\/2026/); assert.match(card, /Une preuve par jour/);
assert.match(card, /name="rulesAccepted" required/, "case de règles obligatoire");
assert.doesNotMatch(card, /name="publicationUrl"/, "plus de lien public demandé"); assert.match(card, /name="platform" value="whatsapp"/, "WhatsApp seul");
assert.doesNotMatch(card, /30 secondes/, "fausse promesse de durée retirée");

// Envoi de preuve : aucun redessin complet de l'application pendant que l'utilisateur est sur la page Diffuseur
const appJs = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.doesNotMatch(appJs, /cache\.diffuseurSubmissions=Object\.values\(v\|\|\{\}\);dashboard\(\)/, "écouteur preuves sans dashboard()");
assert.doesNotMatch(appJs, /cache\.diffuseurReports=Object\.values\(v\|\|\{\}\);dashboard\(\)/, "écouteur signalements sans dashboard()");
assert.match(appJs, /function softRefreshDiffuseur\(\)/);
assert.match(appJs, /id="diffuseurParticipationsBox"/);
// WhatsApp seul : aucun champ de lien ni choix de réseau
assert.doesNotMatch(appJs, /publicationLinkField/);
assert.doesNotMatch(appJs, /<option value="tiktok">/);

// Budget nul interdit dès la soumission d'une campagne (cahier 3.3)
const bcs = fs.readFileSync("server/business-campaign-submit.js", "utf8");
assert.match(bcs, /budget <= 0 \|\| budget > 1000000000/, "budget nul refusé à la soumission");

console.log("test-diffuseur-participations-report: OK");
