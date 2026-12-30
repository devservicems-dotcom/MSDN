import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
const actions = fs.readFileSync(root + 'src/lib/growth/actions.server.ts', 'utf8');
const detail = fs.readFileSync(root + 'src/routes/app.formations.$id.tsx', 'utf8');
const list = fs.readFileSync(root + 'src/routes/app.formations.index.tsx', 'utf8');

assert.match(actions, /async function deleteMatching[\s\S]*?if \(matches\(row\)\) await deleteDoc\(collection, row\.id\)/,
  'le nettoyage doit supprimer uniquement les documents correspondants');
assert.doesNotMatch(actions, /deleteWhere|if \(!keep\(row\)\)/,
  'la logique de suppression inversée ne doit plus exister');
assert.match(actions, /async function generateOutline\([\s\S]*?replaceExisting = false/,
  'une relance ordinaire conserve le programme existant');
assert.match(actions, /const remaining = Math\.max\(0, targetCount - existing\.length\)/,
  'seuls les modules manquants sont générés');
assert.match(actions, /if \(module\.generated && savedLessons\.length > 0\)/,
  'un module déjà terminé est ignoré à la reprise');
assert.match(actions, /generationDraft: lessons[\s\S]*?generationStatus: "saving"/,
  'le résultat IA est sauvegardé avant la création des leçons');
assert.match(actions, /row\.moduleId === moduleId && row\.kind === "lesson"/,
  'une relance de module ne nettoie que ses propres leçons');
assert.match(actions, /generationStatus: "paused"/,
  'une erreur conserve un état reprenable');
assert.match(detail, /courses\.outline", \{ id \}\)/,
  'le bouton Continuer n’envoie pas de demande de remplacement');
assert.match(detail, /replaceExisting: true/,
  'le remplacement complet exige un paramètre explicite');
assert.match(detail, /window\.confirm\("Recréer entièrement le programme \?/,
  'le remplacement complet demande confirmation');
assert.match(list, /if \(createdId\)[\s\S]*navigate\(\{ to: "\/app\/formations\/\$id"/,
  'une formation créée reste accessible même si la génération est interrompue');

console.log('test-course-generation-resume: OK');
