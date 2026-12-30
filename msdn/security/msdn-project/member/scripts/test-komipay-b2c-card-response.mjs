import assert from 'node:assert/strict';
import {
  transactionReference, redirectFrom, threeDsProtocolFrom,
  transactionState, cardAuthenticationFlow, safeKomiPayRedirect,
  paymentStatusDecision,
} from '../server/_komipay-response.js';

// Exemple exact documenté par KomiPay pour B2C Carte Bancaire.
const response = {
  code: 200,
  statut: true,
  protocol3ds: 2,
  etat: 'ATTENTE',
  dataTransaction: {
    carte: 'MASTERCARD',
    reference_transaction: 'xxxxxxxxxxxxxxx',
    reference_externe: 'xxxxxxxxxxxxxxx',
    montant_total: 10000,
    montant_transaction: 9500,
    commission_totale: 500,
  },
  message: "La transaction est en attente de validation. Veuillez rediriger l'utilisateur sur le lien du portail",
  redirect_portail_auth: 'https://komipay.com/xxxxxxxxxxxxxxxxxxxxxx',
};

assert.equal(transactionReference(response), 'xxxxxxxxxxxxxxx');
assert.equal(redirectFrom(response), response.redirect_portail_auth);
assert.equal(threeDsProtocolFrom(response), '2');
assert.equal(transactionState(response), 'ATTENTE');
assert.deepEqual(cardAuthenticationFlow(response), { kind: '3ds', protocol: '2', redirect: true });
assert.equal(safeKomiPayRedirect(redirectFrom(response)), response.redirect_portail_auth);
assert.equal(paymentStatusDecision(response), 'pending');
console.log('OK — réponse KomiPay B2C Carte Bancaire exacte reconnue, redirection 3DS conservée et ATTENTE non crédité.');
