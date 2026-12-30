import { existsSync } from 'node:fs';
const required = ['public/index.html','public/firebase-config.js','public/fondateur/index.html','public/fondateur/assets/js/app.js','public/fondateur-legacy/index.html','public/fondateur-legacy/app.js','public/utilisateur/firebase-config.js','server/founder/_shared.mjs','server/founder/msdn-operations.mjs','src/worker.js','src/worker.js','database.rules.json'];
const missing = required.filter(file => !existsSync(file));
if (missing.length) { console.error(`Projet Fondateurs incomplet : ${missing.join(', ')}`); process.exit(1); }
console.log('Vérification MSDN Fondateurs OK : Founder Center, ancien accès cofondateurs et API sécurisée présents.');
