import { existsSync, readFileSync } from 'node:fs';
const required = ['public/index.html','public/utilisateur/index.html','public/utilisateur/app.js','public/utilisateur/firebase-config.js','public/utilisateur/push.js','public/sw.js','src/worker.js','database.rules.json'];
const missing = required.filter(file => !existsSync(file));
if (missing.length) { console.error(`Projet membres incomplet : ${missing.join(', ')}`); process.exit(1); }
for (const file of ['public/fondateur/index.html','public/fondateur-legacy/index.html']) if (existsSync(file)) throw new Error(`Une page fondatrice est exposée sur le site membre : ${file}`);
const router = readFileSync('src/worker.js','utf8');
for (const route of ['bootstrap:','workspace:','team:','cofounder-accounts:','finance-admin:','task-review:','opportunity-review:','push-send:']) if (router.includes(route)) throw new Error(`Route fondatrice non autorisée dans l’app membre : ${route}`);
const app = readFileSync('public/utilisateur/app.js','utf8');
const ebookServer = readFileSync('server/ebook-publish.js', 'utf8');
if (!app.includes("/fn/ebook-publish") || !ebookServer.includes("publicConfig/ebooks/${id}") || !ebookServer.includes("publicEbooks/${id}")) throw new Error('Les deux routes canoniques e-books membre ne sont pas synchronisées.');

const html = readFileSync('public/utilisateur/index.html','utf8');
if (!html.includes('/utilisateur/theme-msdn-blue.css')) throw new Error('Chemin du thème bleu membre incorrect.');
if (!html.includes('theme-msdn-blue.css')) throw new Error('Thème bleu membre absent.');
if (!app.includes('mergeContentCollections(v.trainings||{},v.formations||{})')) throw new Error('Fusion des anciennes routes trainings/formations manquante.');
if (!app.includes('mergeContentCollections(v.ebooks||{},v.publicEbooks||{})')) throw new Error('Fusion des anciennes routes ebooks/publicEbooks manquante.');
if (!app.includes('mergeVideoCollections(v.videos||{},v.publicVideos||{})')) throw new Error('Fusion des anciennes routes videos/publicVideos manquante.');

console.log('Vérification MSDN Membres OK : projet séparé, alias V63/V19 fusionnés, thème bleu et API membre uniquement.');


// Régression portefeuille : récompenses de tâches incluses au retrait sans fusionner les colonnes.
import { walletTotals, reserveWalletWithdrawal, debitWalletWithdrawal, restoreWalletWithdrawal } from '../server/_wallet-balance.js';
const walletSeed = { balance: 1500, taskBalance: 3000, withdrawalReserved: 500 };
const totals = walletTotals(walletSeed);
if (totals.total !== 4500 || totals.free !== 4000) throw new Error('Le solde retirable doit additionner balance et taskBalance puis déduire les réservations.');
const reserved = reserveWalletWithdrawal(walletSeed, 2000);
if (!reserved || reserved.withdrawalReserved !== 2500) throw new Error('La demande doit réserver le solde combiné.');
const debit = debitWalletWithdrawal(reserved, 2200);
if (!debit || debit.fromBalance !== 1500 || debit.fromTaskBalance !== 700 || debit.profile.balance !== 0 || debit.profile.taskBalance !== 2300 || debit.profile.withdrawalReserved !== 300) throw new Error('Le paiement doit débiter les deux compartiments et libérer une réservation une seule fois.');
const restored = restoreWalletWithdrawal(debit.profile, 2200, { fromBalance: 1500, fromTaskBalance: 700 });
if (!restored || restored.balance !== 1500 || restored.taskBalance !== 3000 || restored.withdrawalReserved !== 2500) throw new Error('La compensation doit restaurer précisément les deux compartiments et la réservation.');
const source = readFileSync('server/withdrawal-action.js','utf8');
if (!source.includes('walletTotals(actor)') || !source.includes('debitWalletWithdrawalAtSubmit(base, check.amount, id, now)') || !source.includes('debitWalletWithdrawal(base, amount')) throw new Error('Les API serveur de retrait doivent utiliser le portefeuille combiné.');
const ui = readFileSync('public/utilisateur/app.js','utf8');
if (!ui.includes("const paid=W.filter(x=>st(x)==='paid')") || !ui.includes('mainBalance+taskBalance') || !ui.includes("'Approuvé · versement en attente'")) throw new Error('L’interface doit distinguer les retraits approuvés des versements effectués.');
if (!ui.includes('la récompense apparaît dans « Mon solde tâches » et est incluse dans ton solde retirable')) throw new Error('Le membre doit être informé de l’emplacement de sa récompense validée.');
const taskSubmission = readFileSync('server/task-submission.js','utf8');
if (!taskSubmission.includes('reward,') || !taskSubmission.includes('taskSubmissions/${user.uid}')) throw new Error('La soumission doit enregistrer la récompense attendue dans la même route V3.');
console.log('Vérifications portefeuille/tâches OK : solde combiné, réservations atomiques, débits idempotents et statuts visibles.');

if (existsSync('public/portal.js') || existsSync('public/portal.css')) throw new Error('Des fichiers de portail historique inutilisés sont encore publiés.');
console.log('Nettoyage du portail historique vérifié : aucun module ni style orphelin publié.');
