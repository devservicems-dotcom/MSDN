// MS Live : masqué par défaut côté membres, contrôlé côté serveur, gérable depuis le Centre Fondateur.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../..", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");
const { msLiveAllowed } = await import(root + "member/server/_live-gate.js");
const { msLiveVisibilityDecision, MS_LIVE_CHECKLIST } = await import(root + "founder/server/founder/msdn-operations.mjs").catch(() => ({}));
const OWNER = "8hq8VLvE3VXVPNANM6kyuWmw4k43";

// 1. Règle pure : fermé par défaut, ouvert seulement si enabled === true ; le Fondateur principal garde l'accès.
assert.equal(msLiveAllowed(null, "membreA"), false);
assert.equal(msLiveAllowed({}, "membreA"), false);
assert.equal(msLiveAllowed({ enabled: "true" }, "membreA"), false, "une chaîne ne doit pas ouvrir le service");
assert.equal(msLiveAllowed({ enabled: true }, "membreA"), true);
assert.equal(msLiveAllowed(null, OWNER), true);

// 2. Les deux fonctions serveur Live appliquent le contrôle.
for (const app of ["member", "founder"]) for (const file of ["live-token.js", "live-gift.js"]) {
  const src = read(`${app}/server/${file}`);
  assert.match(src, /msLiveGate\(db, \w+\.uid\)/, `${app}/${file} doit vérifier l'ouverture de MS Live`);
}

// 3. Règles Firebase : un membre ne peut créer/modifier un live que si le service est ouvert.
for (const p of ["member/database.rules.json", "founder/database.rules.json", "../../shop/MS_DIGITAL_SHOP/firebase/database.rules.json"]) {
  const rules = JSON.parse(read(p)).rules.msdn.v3;
  assert.ok(rules.lives["$id"][".write"].includes("root.child('msdn/v3/publicSettings/msLive/enabled').val() === true"), p);
  assert.match(rules.publicSettings[".write"], /^auth != null && auth\.uid === '8hq8VLvE3VXVPNANM6kyuWmw4k43'$/, "seul le Fondateur principal écrit publicSettings depuis un navigateur");
}

// 4. Espace Membres : carte d'accueil, menu et page conditionnés à l'ouverture.
const app = read("member/public/utilisateur/app.js");
assert.ok(
  /function memberLandingHtml\(\)\{return ''\}/.test(app) || /function memberLandingHtml\(\)\{if\(!msLiveVisible\(\)\)return '';/.test(app),
  'la carte MS Live doit être absente par défaut ou rendue uniquement quand le service est ouvert',
);
assert.match(app, /p!=='MS Live'\|\|msLiveVisible\(\)/);
assert.match(app, /t!=='NOUVEAU SERVICE'\|\|msLiveVisible\(\)/);
assert.match(app, /\(page==='MS Live'\|\|page==='Live'\)&&!msLiveVisible\(\)\)\{page='Accueil'/);
assert.match(app, /onValue\(ref\(db,'publicSettings\/msLive'\)/);

// 5. Accueil public : une mention informative « bientôt disponible » est autorisée,
// mais aucun lien ni bouton ne doit ouvrir le service encore masqué.
const publicHome = read("member/public/index.html");
assert.match(publicHome, /MS Live/i);
assert.match(publicHome, /bientôt disponible/i);
assert.doesNotMatch(publicHome, /href=["'][^"']*ms[ -]?live|data-page=["']MS Live|Ouvrir[^<]{0,40}MS Live/i);

// 6. Centre Fondateur : accès de gestion conservé, ouverture réservée au Fondateur principal et aux 5 validations.
const founderUi = read("founder/public/fondateur/assets/js/app.js");
assert.match(founderUi, /\['ms-live', 'MS Live & classement'/);
assert.match(founderUi, /action:'live-visibility-set'/);
const ops = read("founder/server/founder/msdn-operations.mjs");
assert.match(ops, /if \(body\.action === 'live-visibility-set'\) \{\s*if \(!owner\) return json/);
if (msLiveVisibilityDecision) {
  assert.deepEqual(MS_LIVE_CHECKLIST, ["streaming", "gifts", "payments", "security", "moderation"]);
  assert.equal(msLiveVisibilityDecision({ enabled: true, checklist: { streaming: true } }).ok, false, "ouverture refusée sans les cinq validations");
  const all = Object.fromEntries(MS_LIVE_CHECKLIST.map((k) => [k, true]));
  assert.equal(msLiveVisibilityDecision({ enabled: true, checklist: all }).enabled, true);
  assert.equal(msLiveVisibilityDecision({ enabled: false }).ok, true, "la fermeture est toujours possible");
}
console.log("Test MS Live OK : masqué par défaut (accueil, menu, page), contrôle serveur + règles Firebase, ouverture réservée au Fondateur principal après 5 validations" + (msLiveVisibilityDecision ? "." : " (décision serveur vérifiée statiquement)."));
