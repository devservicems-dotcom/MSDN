import { existsSync } from 'node:fs';
const required = ['public/index.html','public/utilisateur/index.html','public/utilisateur/app.js','public/utilisateur/firebase-config.js','public/utilisateur/push.js','public/sw.js','src/worker.js','src/worker.js','database.rules.json'];
const missing = required.filter(file => !existsSync(file));
if (missing.length) { console.error(`Projet membres incomplet : ${missing.join(', ')}`); process.exit(1); }
console.log('Vérification MSDN Membres OK : interface membre, push Chrome et API présents.');
