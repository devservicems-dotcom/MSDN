import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync('public/utilisateur/app.js', 'utf8');
const withdrawal = fs.readFileSync('server/withdrawal-action.js', 'utf8');
const totpServer = fs.readFileSync('server/totp.js', 'utf8');

// 1. Accueil : bouton hero-withdraw supprimé ; Portefeuille : bouton Retrait conservé.
assert.equal(app.includes('hero-withdraw" type="button" data-page="Retrait"'), false, 'bouton accueil encore présent');
assert.equal(app.includes('data-wtab="retrait"')&&app.includes('Retirer mon argent'), true, 'bouton Portefeuille absent');
assert.equal(app.includes("if(page==='Portefeuille'||page==='Retrait')return walletPage();"), true, 'page Retrait supprimée');

// 2. Authenticator : uniquement à l'action de retrait, jamais à la connexion.
const signInIdx = app.indexOf('signInWithEmailAndPassword(auth,email,password)');
assert.ok(signInIdx > 0, 'connexion introuvable');
const loginBlock = app.slice(signInIdx - 200, signInIdx + 600);
assert.doesNotMatch(loginBlock, /totp|TOTP|Authenticator/i, 'Authenticator référencé dans le bloc de connexion');
assert.match(withdrawal, /enforceTotp\(db, user\.uid\)/, 'retrait sans contrôle Authenticator');
assert.match(withdrawal, /verifyMemberWithdrawalTotp\(db, user\.uid, body\.totpCode\)/, 'code de retrait non vérifié côté serveur');
const CALL = /(?<!function )\b(enforceTotp|verifyMemberWithdrawalTotp)\(/;
const callers = fs.readdirSync('server').filter(f => f.endsWith('.js') && CALL.test(fs.readFileSync('server/' + f, 'utf8')));
assert.deepEqual(callers.sort(), ['totp.js', 'withdrawal-action.js'], 'appels Authenticator inattendus : ' + callers.join(', '));
// totp.js ne sert à la vérification de retrait que via l'action dédiée « verifyWithdrawal », jamais à la connexion.
assert.match(totpServer, /body\.action==='verifyWithdrawal'\)result=await verifyMemberWithdrawalTotp/, 'branche verifyWithdrawal modifiée');
assert.equal(app.includes("action:'verifyWithdrawal'"), false, "l'interface ne doit pas appeler verifyWithdrawal hors retrait");
assert.match(totpServer, /verifyWithdrawal/, 'action verifyWithdrawal absente du endpoint /fn/totp');

console.log('Accueil sans Retrait, Portefeuille avec Retrait, Authenticator limité au retrait : OK');
