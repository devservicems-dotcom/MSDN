// Référence et page OTP KomiPay : réponse documentée, variantes tolérées, vérification par référence externe.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transactionReference, cardRedirectFrom, komipayStatusRequestBodies, statusLookupMiss, initiationDecision, paymentStatusDecision } from '../server/_komipay-response.js';

// Réponse exacte communiquée par KomiPay (B2C carte bancaire, état ATTENTE).
const doc = { code: 200, statut: true, protocol3ds: 2, etat: 'ATTENTE', dataTransaction: { carte: 'MASTERCARD', reference_transaction: 'KP0001', reference_externe: 'MSDN-abc-1', montant_total: 10000, montant_transaction: 9500, commission_totale: 500 }, message: "La transaction est en attente de validation. Veuillez rediriger l'utilisateur sur le lien du portail", redirect_portail_auth: 'https://komipay.com/portail/xyz' };
assert.equal(transactionReference(doc, { exclude: ['MSDN-abc-1'] }), 'KP0001');
assert.equal(cardRedirectFrom(doc).url, 'https://komipay.com/portail/xyz');
assert.equal(initiationDecision(doc), 'pending', 'ATTENTE ne valide jamais un paiement');

// Référence courte ou numérique : conservée.
assert.equal(transactionReference({ dataTransaction: { reference_transaction: 57 } }), '57');
assert.equal(transactionReference({ dataTransaction: { reference_transaction: 'A1' } }), 'A1');
// Un état n'est jamais pris pour une référence.
assert.equal(transactionReference({ reference_transaction: 'ATTENTE' }), '');

// Lien échappé, sans protocole sûr, relatif, ou cité dans le message : la page OTP reste trouvée.
assert.equal(cardRedirectFrom({ redirect_portail_auth: 'https:\\/\\/komipay.com\\/p\\/1' }).url, 'https://komipay.com/p/1');
assert.equal(cardRedirectFrom({ redirect_portail_auth: ' http://www.komipay.com/p/2 ' }).url, 'https://www.komipay.com/p/2');
assert.equal(cardRedirectFrom({ data: { lien_portail: '/index.php/portail/9' } }).url, 'https://www.komipay.com/index.php/portail/9');
assert.equal(cardRedirectFrom({ message: 'Rediriger sur https://www.komipay.com/3ds/tok123.' }).url, 'https://www.komipay.com/3ds/tok123');
assert.equal(cardRedirectFrom({ redirect_portail_auth: 'https://acs.banque-exemple.com/otp?id=1' }).url, 'https://acs.banque-exemple.com/otp?id=1');
// Jamais de lien non chiffré hors KomiPay, ni de lien avec identifiants.
assert.equal(cardRedirectFrom({ redirect_portail_auth: 'http://autre-site.com/otp' }).url, '');
assert.equal(cardRedirectFrom({ redirect_portail_auth: 'https://user:pass@komipay.com/otp' }).url, '');
assert.equal(cardRedirectFrom({ callback_url: 'https://komipay.com/cb' }).url, '');

// Vérification : reference_transaction seule si connue ; sinon la référence MSDN sous les deux formes.
assert.deepEqual(komipayStatusRequestBodies('k', { referenceTransaction: 'KP0001', referenceExterne: 'MSDN-abc-1' }), [{ apikey: 'k', reference_transaction: 'KP0001' }, { apikey: 'k', reference_externe: 'MSDN-abc-1' }]);
assert.deepEqual(komipayStatusRequestBodies('k', { referenceExterne: 'MSDN-abc-1' }), [{ apikey: 'k', reference_externe: 'MSDN-abc-1' }, { apikey: 'k', reference_transaction: 'MSDN-abc-1' }]);
assert.equal(statusLookupMiss({ code: 404, statut: false, message: 'Transaction introuvable' }), true);
assert.equal(statusLookupMiss({ code: 200, statut: true, message: 'Référence non reconnue' }), true, 'statut=true sans état transactionnel doit déclencher le repli');
assert.equal(statusLookupMiss({ code: 400, statut: false, data: { transactionStatus: 'Echec' } }), false);
assert.equal(paymentStatusDecision({ code: 200, statut: true, data: { transactionStatus: 'Success' } }), 'success');
assert.equal(paymentStatusDecision({ code: 404, statut: false, message: 'Transaction introuvable' }), 'pending', 'une référence inconnue ne refuse pas le paiement');

const app = readFileSync(new URL('../public/utilisateur/app.js', import.meta.url), 'utf8');
const paymentPage = readFileSync(new URL('../public/utilisateur/paiement.js', import.meta.url), 'utf8');
assert.match(app, /setTimeout\(\(\)=>initController\.abort\(\),120000\)/, 'le téléphone attend la réponse KomiPay au lieu d’abandonner à 30 s');
assert.match(paymentPage, /fetch\('\/fn\/payment-recover'/, 'la commande est retrouvée via le nouvel endpoint authentifié si la connexion coupe');
const recovery = readFileSync(new URL('../server/payment-recover.js', import.meta.url), 'utf8');
assert.match(recovery, /paymentOrders\/\$\{user\.uid\}/, 'la recherche est limitée aux commandes du compte connecté');
assert.match(recovery, /bank_card.*visa.*mastercard/, 'les commandes carte historiques gardent leur récupération OTP');
const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
assert.match(worker, /ctx\.waitUntil\(Promise\.resolve\(pending\)/, 'le serveur termine l’appel KomiPay même si le client se déconnecte');
const init = readFileSync(new URL('../server/payment-initiate.js', import.meta.url), 'utf8');
assert.match(init, /resumed: true/, 'un paiement carte en cours rouvre sa page OTP');
const statusHandler = readFileSync(new URL('../server/payment-status.js', import.meta.url), 'utf8');
assert.match(statusHandler, /supportsTransactionStatus\(order\.methodCode\)\|\|\(order\.gateway===true&&Boolean\(komipayStatusReference\(order\)\)\)/, 'le guichet hébergé avec référence peut aussi être vérifié côté serveur');
console.log('test-komipay-otp-reference-20261211 OK');
