import assert from 'node:assert/strict';
import fs from 'node:fs';
const root = new URL('../', import.meta.url).pathname;
const app = fs.readFileSync(root + 'public/utilisateur/app.js', 'utf8');
const photo = fs.readFileSync(root + 'server/photo.js', 'utf8');
assert.match(app, /async function uploadProfilePhoto\(file\)[\s\S]*purpose:'profile'/,
  'la photo de profil utilise une route séparée');
assert.match(app, /async function avatarFromFile\(file\)[\s\S]*uploadProfilePhoto\(file\)/,
  'le formulaire de profil appelle le téléversement profil');
assert.match(app, /function freeMemberRestrictedPage\(name\)\{return !hasPaidAccess\(\)&&!\['Accueil','Abonnement','Mon profil'/,
  'Mon profil reste accessible même sans Pass');
assert.match(app, /f\.id==='memberProfileForm'/,
  'le garde global de formulaire n’exige pas de Pass pour modifier son profil');
assert.match(photo, /const isProfile=purpose==="profile"/);
assert.match(photo, /if\(!isProfile&&String\(prof\.planStatus/,
  'le contrôle Pass ne concerne que les preuves');
assert.match(photo, /if\(!isProfile\)\{[\s\S]*photoHashes/,
  'le hachage anti-doublon est réservé aux preuves');
assert.match(photo, /purpose:isProfile\?"profile":"taskProof"/,
  'les photos de profil sont identifiées séparément dans la base');
assert.match(photo, /if\(reservationId\)await settle/,
  'les preuves conservent le système de quota');
console.log('test-profile-photo-reuse: OK');
