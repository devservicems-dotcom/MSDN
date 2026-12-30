// Le portail bancaire 3-D Secure reste dans MSDN avec un lien de secours ; aucune navigation carte forcée.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync('public/utilisateur/app.js', 'utf8');
const pageJs = fs.readFileSync('public/utilisateur/paiement.js', 'utf8');
assert.match(app, /function msdnOpenCardPortal\(portal\)[\s\S]{0,1800}querySelector\('iframe'\)\.src=url/, 'le portail 3-D Secure est affiché dans l’iframe');
assert.match(app, /if\(activeMethod==='bank_card'\)\{resultMessage\.textContent='La page sécurisée de ta banque est ouverte[^']*';msdnPortalButton\(resultMessage,portalUrl\.href,'komipay'\)/, 'le parcours carte affiche le portail bancaire et le lien de secours');
assert.match(app, /msdnPortalButton\(resultMessage,portalUrl\.href,'komipay'\)/, 'un lien OTP explicite est affiché pour la carte');
assert.doesNotMatch(app, /if\(activeMethod==='bank_card'\)[\s\S]{0,700}window\.location\.assign\(portalUrl\.href\)/, 'aucune redirection forcée ne remplace le lien OTP');
assert.match(app, /followTab\.location\.replace\(portalUrl\.href\)/, 'le guichet MoneyFusion conserve son onglet de suivi');
assert.match(app, /followTab=window\.open\(followUrl,'_blank'\)/, 'un onglet de suivi est créé avant l’envoi pour récupérer toute réponse interrompue, y compris KomiPay');
assert.match(app, /payin\.moneyfusion\.net','pay\.moneyfusion\.net','www\.pay\.moneyfusion\.net'/, 'les domaines MoneyFusion autorisés sont contrôlés');
assert.match(app, /o\.querySelector\('\.otp-open'\)\.href=url/, 'un lien manuel reste disponible si le navigateur bloque la fenêtre');
assert.match(app, /startPaymentPolling\(\);return;/, 'le suivi MSDN continue pendant le paiement');
assert.match(pageJs, /payin\.moneyfusion\.net', 'pay\.moneyfusion\.net', 'www\.pay\.moneyfusion\.net'/, 'la page de suivi accepte les domaines MoneyFusion autorisés');
assert.match(pageJs, /moneyFusionPath/, 'le chemin du portail MoneyFusion est contrôlé');
assert.match(app, /safeMsdnPaymentRedirect\(d\.redirectUrl,provider\)/, 'le fournisseur choisi détermine les domaines autorisés');
console.log('test-payment-redirect-no-navigation: OK (lien OTP explicite, suivi conservé, MoneyFusion contrôlé)');
