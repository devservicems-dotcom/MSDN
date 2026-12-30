// Graphique style cours : courbe, variation et valeurs vides gérées ; échappement des libellés.
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
const a = app.indexOf("function walletChartSvg("), b = app.indexOf("function walletSummaryHtml(){");
assert.ok(a > 0 && b > a, "fonctions du graphique trouvées");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (v) => `${Number(v).toLocaleString("fr-FR")} FCFA`;
const { walletChartSvg, walletDeltaHtml } = new Function("esc", "fmt", app.slice(a, b) + "; return { walletChartSvg, walletDeltaHtml };")(esc, fmt);

const vals = [{ label: "S41", value: 0 }, { label: "S42", value: 100 }, { label: "S43", value: 300 }, { label: "S44", value: 200 }];
const svg = walletChartSvg(vals, 320, 160);
assert.match(svg, /class="ws-line"/, "courbe présente");
assert.match(svg, /linearGradient id="wsGrad"/, "dégradé présent");
assert.equal((svg.match(/class="ws-grid"/g) || []).length, 4, "quatre lignes de grille");
assert.match(svg, /class="ws-dot"/, "point de dernière valeur");
assert.equal((svg.match(/<circle [^>]*fill="transparent"/g) || []).length, 4, "une infobulle par période");
assert.equal(walletChartSvg([], 320, 160), "", "sans données : rien à dessiner");
assert.equal(walletChartSvg([{ label: "<b>x</b>", value: 5 }], 320, 160).includes("<b>x</b>"), false, "libellé échappé");

assert.match(walletDeltaHtml(vals), /▼ 33\.3 % vs période précédente/, "baisse de 300 à 200 : -33,3 %");
assert.match(walletDeltaHtml([{ label: "S1", value: 0 }, { label: "S2", value: 50 }]), /Nouveau ce cycle/, "premier mouvement");
assert.match(walletDeltaHtml([{ label: "S1", value: 0 }, { label: "S2", value: 0 }]), /Aucun mouvement/);
assert.equal(walletDeltaHtml([]), "", "sans période : rien");
console.log("test-wallet-chart: OK");
