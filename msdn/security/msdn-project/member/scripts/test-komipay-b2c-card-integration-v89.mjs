import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  transactionReference, redirectFrom, threeDsProtocolFrom, transactionState,
  cardAuthenticationFlow, paymentStatusDecision, deepFindExternalReference,
  komipayStatusRequestBody,
} from '../server/_komipay-response.js';
const response={code:200,statut:true,protocol3ds:2,etat:'ATTENTE',dataTransaction:{carte:'MASTERCARD',reference_transaction:'KP-REF-123456',reference_externe:'MSDN-EXT-123456',montant_total:10000,montant_transaction:9500,commission_totale:500},message:'En attente',redirect_portail_auth:'https://komipay.com/auth/test'};
assert.equal(transactionReference(response),'KP-REF-123456');
assert.equal(deepFindExternalReference(response),'MSDN-EXT-123456');
assert.equal(redirectFrom(response),response.redirect_portail_auth);
assert.equal(threeDsProtocolFrom(response),'2');
assert.equal(transactionState(response),'ATTENTE');
assert.deepEqual(cardAuthenticationFlow(response),{kind:'3ds',protocol:'2',redirect:true});
assert.equal(paymentStatusDecision(response),'pending');
assert.deepEqual(komipayStatusRequestBody('test-api-key',{referenceTransaction:'KP-REF-123456',referenceExterne:'MSDN-EXT-123456'}),{apikey:'test-api-key',reference_transaction:'KP-REF-123456'});
assert.deepEqual(komipayStatusRequestBody('test-api-key',{referenceTransaction:'',referenceExterne:'MSDN-EXT-123456'}),{apikey:'test-api-key',reference_externe:'MSDN-EXT-123456'});
assert.equal(paymentStatusDecision({code:200,statut:true,etat:'ATTENTE'}),'pending','ATTENTE ne confirme jamais le paiement');
const initiate=fs.readFileSync('server/payment-initiate.js','utf8');
const status=fs.readFileSync('server/payment-status.js','utf8');
const app=fs.readFileSync('public/utilisateur/app.js','utf8');
const css=fs.readFileSync('public/utilisateur/styles.css','utf8');
assert.match(initiate,/fetch\(`\$\{apiBase\}\/b2c_standard`/,'carte envoyée à l’API B2C KomiPay');
assert.match(initiate,/mobile_money:\s*"bank_card"/,'code méthode carte B2C');
assert.match(initiate,/numero_carte_bancaire:\s*cardNumber/,'numéro carte transmis uniquement à KomiPay');
assert.match(initiate,/redirectFrom\(pd\)/,'redirect_portail_auth analysé');
assert.match(initiate,/providerReferenceExterne\s*=\s*deepFindExternalReference\(pd\)/,'référence externe KomiPay conservée');
assert.match(status,/komipayStatusReference\(order\)/,'vérification choisit une référence KomiPay valide');
assert.match(status,/komipayStatusRequestBodies\(apiKey,order\)/,'requête de statut n’envoie qu’une référence exploitable');
assert.match(status,/cardAmountMismatch/,'montant de carte incohérent mis en revue');
assert.match(app,/id="msdnCardPortalFrame"/,'iframe 3-D Secure disponible');
assert.match(app,/querySelector\('iframe'\)\.src=url/,'redirect_portail_auth affiché dans l’iframe 3-D Secure');
assert.match(app,/if\(provider==='komipay'\)msdnOpenCardPortal\(portal\)/,'le parcours carte garde MSDN ouvert pendant le 3-D Secure');
assert.match(app,/if\(activeMethod!=='bank_card'\)followTab=window\.open/,'le suivi mobile se pré-ouvre, mais pas le parcours carte/3-D Secure');
assert.match(app,/msdnCardPortalFallback/,'lien de secours si KomiPay interdit l’iframe');
assert.match(css,/\.msdn-card-portal iframe/,'iframe responsive et stylée');
console.log('OK — B2C carte, 3-D Secure intégré, références transaction/externe, ATTENTE et contrôle de montant validés.');
