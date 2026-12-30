// Budget restant du diffuseur, blocage « budget épuisé » et revues sans prompt()/confirm().
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ops = fs.readFileSync('server/founder/msdn-operations.mjs', 'utf8');
const app = fs.readFileSync('public/fondateur/assets/js/app.js', 'utf8');
const memberSubmit = fs.readFileSync('../member/server/diffuseur-submit.js', 'utf8');
const memberApp = fs.readFileSync('../member/public/utilisateur/app.js', 'utf8');

// 1) Fondateur : budget restant écrit sur les deux chemins de campagne après chaque crédit
assert.match(ops, /const budgetRemainingFcfa = manualBudget \? null : Math\.max\(0, budgetFcfa - spentHalfAfter \/ 2\)/);
assert.match(ops, /publicConfig\/campaigns\/\$\{campaignId\}`, `\$\{ROOT\}\/publicCampaigns\/\$\{campaignId\}/);

// 2) Serveur membre : preuve refusée si le budget restant est épuisé
assert.match(memberSubmit, /typeof campaign\.budgetRemainingFcfa === "number" && campaign\.budgetRemainingFcfa <= 0/);

// 3) Carte membre : état « budget épuisé » sans formulaire
assert.match(memberApp, /BUDGET ÉPUISÉ/);
assert.match(memberApp, /budgetRemainingFcfa'\s*===\s*'number'|budgetRemainingFcfa==='number'/);

// 4) Revues Fondateur sans prompt()/confirm()
for (const [name, start, end] of [
  ['diffuseur', "const diffButton=event.target.closest('[data-diff-review]');", "const taskReviewButton=event.target.closest('[data-task-review]');"],
  ['tâches', "const taskReviewButton=event.target.closest('[data-task-review]');", "const action=eve"],
]) {
  const i = app.indexOf(start); const j = app.indexOf(end, i + 1);
  assert.ok(i > 0 && j > i, `bloc ${name} trouvé`);
  assert.doesNotMatch(app.slice(i, j), /prompt\(|confirm\(/, `revue ${name} sans prompt()`);
}
assert.match(app, /function taskReviewModal\(/);
assert.match(app, /id="task-review-form"/);
assert.match(app, /form\.id === 'task-review-form'/);
assert.match(app, /\|\| \$\('#task-review-form'\)/);

// Retraits : revue sans prompt()/confirm(), composeur d'e-mail ouvert après fermeture de la modale
const wdStart = app.indexOf("const wdButton=event.target.closest('[data-wd-action]');");
assert.ok(wdStart > 0, 'bloc retrait trouvé');
assert.doesNotMatch(app.slice(wdStart, wdStart + 220), /prompt\(|confirm\(/, 'revue retrait sans prompt()');
assert.match(app, /function withdrawReviewModal\(/);
assert.match(app, /form\.id === 'withdrawal-review-form'/);
assert.match(app, /pendingAfterModal = \(\) => openWithdrawalEmailComposer/);
assert.match(app, /if \(pendingAfterModal\) \{ const after = pendingAfterModal;/);

console.log('test-budget-and-review-modals: OK');
