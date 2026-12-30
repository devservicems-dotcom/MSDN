import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../public/index.html');
const theme = read('../public/msdn-manager-bundle-20261211.css');
const worker = read('../worker.js');
const config = read('../wrangler.toml');
const inlineModules = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
assert.equal(inlineModules.length, 1, 'Le Manager doit conserver un seul module JavaScript inline.');
const syntaxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msdn-manager-ui-'));
try {
  const syntaxFile = path.join(syntaxDir, 'manager-inline.mjs');
  fs.writeFileSync(syntaxFile, inlineModules[0][1], 'utf8');
  const syntax = spawnSync(process.execPath, ['--check', syntaxFile], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, 'Le JavaScript de l’interface doit être syntaxiquement valide : ' + syntax.stderr);
} finally {
  fs.rmSync(syntaxDir, { recursive: true, force: true });
}

const sectionIds = [...html.matchAll(/data-section="([^"]+)"/g)].map(match => match[1]);
assert.equal(sectionIds.length, 22, 'Le regroupement ne doit supprimer aucune rubrique.');
assert.equal(new Set(sectionIds).size, sectionIds.length, 'Une rubrique ne doit apparaître qu’une fois.');
for (const label of ['Gestion', 'Développement', 'Communication', 'Pilotage & IA']) assert.ok(html.includes('<summary>' + label + '</summary>'));
assert.match(html, /@keyframes msdnManagerOrbitV62/);
assert.match(html, /prefers-reduced-motion/);
assert.match(html, /aria-label="Navigation du Manager"/);
assert.match(html, /id="sectionVisual"/);
assert.match(html, /Afficher les données JSON techniques/);
assert.match(html, /function renderSectionVisual\(value\)/);
assert.match(html, /AbortSignal\.timeout\(15000\)/, 'Les appels API du Manager doivent avoir un délai maximal.');
assert.match(html, /Connexion au service MSDN impossible/, 'Les erreurs réseau doivent être compréhensibles.');
assert.match(html, /réponse illisible/, 'Les réponses non JSON doivent être signalées clairement.');
assert.match(html, /renderSectionVisual\(payload\)/);
assert.match(html, /document\.createElement\(tag\)/);
assert.match(theme, /\.data-visual/);
assert.match(theme, /\.data-table-wrap/);
assert.match(theme, /\.raw-data/);
assert.match(html, /data-value-list/);
assert.match(html, /data-status/);
assert.match(theme, /\.data-status/);
assert.match(html, /msdn-manager-bundle-20261211\.css/);
assert.doesNotMatch(html, /msdn-manager-v6[2-5]\.css/);
assert.match(html, /id="managerThemeToggle"/);
assert.match(html, /localStorage\.getItem\("msdn-theme"\)/);
assert.match(html, /function setManagerTheme\(mode\)/);
assert.match(html, /data-ai-sticker="🚀"/);
assert.match(worker, /function cleanAiText\(value\)/);
assert.match(worker, /cleanAiText\(result\.data\.answer\)/, 'La réponse déléguée du Founder Center est nettoyée avant affichage.');
assert.match(worker, /sans astérisques ni décorations Markdown/);
for (const mode of ['light', 'dark']) assert.ok(theme.includes(`:root[data-theme="${mode}"]`), `Thème Manager ${mode} manquant.`);
assert.match(theme, /#managerThemeToggle/);
assert.match(theme, /@media\(max-width:500px\)/);
assert.match(theme, /color-scheme:light/);
assert.match(theme, /\.panel,\.nav\.panel,\.content>\.panel/);
assert.match(config, /binding = "ASSETS"/);
assert.match(worker, /env\.ASSETS\.fetch\(request\)/);
assert.match(worker, /url\.pathname === \"\/ia\"/);
assert.match(worker, /url\.pathname\.startsWith\(\"\/ia\/\"\)/);
assert.match(html, /fetch\(\"\/ia\" \+ path/);
assert.match(html, /register\(\"\/ia\/sw\.js\"/);
assert.doesNotMatch(worker, /const (?:FALLBACK_HTML|EMBEDDED_HTML)\s*=/);
assert.match(worker, /binding Cloudflare ASSETS manquant/);

console.log('MS NEXUS AI Manager UI: 21 routes, navigation groupée, source Assets unique et animations accessibles : OK.');
