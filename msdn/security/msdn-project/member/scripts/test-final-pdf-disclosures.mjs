import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, "../../../../");
const read = (relative) => fs.readFileSync(path.join(project, relative), "utf8");

const home = read("security/msdn-project/member/public/index.html");
const homeCss = read("security/msdn-project/member/public/home-optimized.css");
const memberUi = read("security/msdn-project/member/public/utilisateur/index.html");
const memberTheme = read("security/msdn-project/member/public/utilisateur/platform-redesign-2027.css");
const founderUi = read("security/msdn-project/founder/public/fondateur/index.html");
const founderTheme = read("security/msdn-project/founder/public/fondateur/assets/css/platform-redesign-2027.css");
const managerUi = read("security/msdn-project/msdn-ai-manager/public/index.html");
const managerTheme = read("security/msdn-project/msdn-ai-manager/public/msdn-manager-redesign-2027.css");
const shopTheme = read("shop/MS_DIGITAL_SHOP/src/styles.css");
const agentTheme = read("shop/MS_DIGITAL_SHOP/agent-studio/src/styles.css");
const growthTheme = read("security/msdn-project/growth-app/MSDN_AI_GROWTH/src/styles.css");
const memberWithdrawal = read("security/msdn-project/member/server/_withdrawal.js");
const sellerWithdrawal = read("shop/MS_DIGITAL_SHOP/src/routes/api/public/shop-requests.ts");
const escrow = read("shop/MS_DIGITAL_SHOP/src/lib/escrow-logic.ts");

assert.match(home, /id="conditions-retrait"/, "le tableau public des retraits possède une ancre de FAQ");
const jsonLdMatch = home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/u);
assert.ok(jsonLdMatch, "les données structurées SEO existent");
const jsonLd = JSON.parse(jsonLdMatch[1]);
const faqSchema = jsonLd["@graph"].find((item) => item["@type"] === "FAQPage");
assert.ok(faqSchema?.mainEntity?.some((item) => item.name === "Quels sont les seuils et délais de retrait ?"), "la FAQ de retrait est aussi synchronisée dans les données structurées");
assert.match(home, /Niger \(\+227\)/, "la zone Niger est explicitement affichée");
assert.match(home, /Zone UEMOA/, "la zone UEMOA est explicitement affichée");
assert.match(home, /Autres pays d’Afrique/, "les autres pays sont explicitement affichés");
assert.match(home, /<li>Niger \(\+227\)<\/li>[\s\S]*?<dd>2 000 FCFA<\/dd>[\s\S]*?<dd>1 000 FCFA<\/dd>[\s\S]*?<dd>10 %<\/dd>/, "Niger : minimum Membres 2 000 FCFA, minimum MS CHOP 1 000 FCFA, frais 10 %");
assert.match(home, /Minimum MS CHOP/, "le tableau distingue le seuil vendeur MS CHOP du portefeuille Membres");
assert.match(home, /le montant demandé, les frais de 10 % et le montant net sont affichés avant chaque confirmation/, "montant, frais et net annoncés");
assert.doesNotMatch(home, /minimum actuellement appliqué est de 3 000 FCFA|minimum serveur du flux vendeur est de 2 000 FCFA/, "plus aucune ancienne règle contradictoire");
assert.match(home, /délai dépend de la validation et de l’opérateur/i, "le délai de retrait n'est pas garanti sans confirmation de l'opérateur");
assert.match(home, /Authenticator \(2FA\) est obligatoire/i, "l'Authenticator obligatoire au retrait est indiqué");
assert.ok(home.includes("2 300 FCFA") && home.includes("5 750 FCFA"), "les prix publics Starter et VIP sont visibles");
assert.match(home, /renouvellement est de 4 000 FCFA/, "le tarif de renouvellement partenaire est visible");
assert.match(home, /3 jours pour les produits numériques/i, "la règle de séquestre numérique est expliquée");
assert.match(home, /7 jours après expédition/i, "la règle de séquestre physique est expliquée");
assert.match(home, /réclamation ouverte dans les 14 jours suspend la libération/i, "la protection par réclamation est expliquée");
assert.match(memberWithdrawal, /WD_MIN = 2000/);
assert.match(memberWithdrawal, /WD_FEE_PCT = 10/);
assert.match(sellerWithdrawal, /WITHDRAWAL_MIN = 1000/);
assert.match(escrow, /ESCROW_DIGITAL_DAYS = 3/);
assert.match(escrow, /ESCROW_PHYSICAL_DAYS = 7/);
assert.match(homeCss, /m27-withdrawals/);

for (const [label, html, css, cssPath] of [
  ["Membres", memberUi, memberTheme, "platform-redesign-2027.css"],
  ["Fondateur", founderUi, founderTheme, "platform-redesign-2027.css"],
  ["AI Manager", managerUi, managerTheme, "msdn-manager-redesign-2027.css"],
]) {
  assert.ok(html.includes(cssPath), `${label}: la feuille de style premium est chargée`);
  assert.ok(css.length > 1000, `${label}: la feuille de style existe et contient les règles`);
}
assert.match(shopTheme, /MSDN Shop|MS Digital Shop|Delivery portal/i);
assert.match(agentTheme, /MS Agent Studio/);
assert.match(growthTheme, /MSDN AI Growth/);

console.log("PDF disclosures + active rules + 7 workspaces visual assets: OK");
