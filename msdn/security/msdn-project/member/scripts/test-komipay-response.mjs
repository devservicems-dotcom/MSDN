import assert from 'node:assert/strict';
import {
  transactionState, transactionReference, explicitSuccess, redirectFrom, safeKomiPayRedirect,
  threeDsProtocolFrom, cardAuthenticationFlow, paymentStatusDecision,
} from '../server/_komipay-response.js';

const v1 = { code: 200, statut: true, protocol3ds: 1, etat: 'ATTENTE', dataTransaction: { reference_transaction: 'KP-V1', redirect_portail_auth: 'https://www.komipay.com/auth/v1' } };
assert.equal(transactionReference(v1), 'KP-V1');
assert.equal(threeDsProtocolFrom(v1), '1');
assert.deepEqual(cardAuthenticationFlow(v1), { kind: '3ds', protocol: '1', redirect: true });
assert.equal(safeKomiPayRedirect(redirectFrom(v1)), 'https://www.komipay.com/auth/v1');

const v2 = { code: 200, statut: true, data: { protocol3ds: 2, etat: 'ATTENTE', redirect_portail_auth: 'https://secure.komipay.com/auth/v2' } };
assert.equal(threeDsProtocolFrom(v2), '2');
assert.deepEqual(cardAuthenticationFlow(v2), { kind: '3ds', protocol: '2', redirect: true });

const no3ds = { code: 200, statut: true, message: 'Paiement effectué avec succès', dataTransaction: { etat: 'Success', reference_transaction: 'KP-DIRECT' } };
assert.equal(transactionReference(no3ds), 'KP-DIRECT');
assert.equal(threeDsProtocolFrom(no3ds), '');
assert.equal(transactionState(no3ds), 'SUCCESS');
assert.equal(explicitSuccess(no3ds), true);
assert.deepEqual(cardAuthenticationFlow(no3ds), { kind: 'direct_success', protocol: 'none', redirect: false });
assert.equal(paymentStatusDecision({ code: 200, statut: true, data: { transactionStatus: 'Success' } }), 'success');

const pending = { code: 200, statut: true, etat: 'ATTENTE' };
assert.equal(cardAuthenticationFlow(pending).kind, 'pending');
assert.equal(paymentStatusDecision(pending), 'pending');
assert.equal(safeKomiPayRedirect('https://evil.example/auth'), '');
// Un lien KomiPay en http est repassé en https ; un autre domaine en http reste refusé.
assert.equal(safeKomiPayRedirect('http://www.komipay.com/auth'), 'https://www.komipay.com/auth');
assert.equal(safeKomiPayRedirect('http://autre.example/auth'), '');
console.log('KomiPay response tests: OK (3DS v1, 3DS v2, no-3DS success, pending, redirect safety)');

// Le portail 3-D Secure de la banque (hors komipay.com) doit être accepté s'il vient d'un champ de redirection connu.
{
  const { safeCardAuthRedirect } = await import('../server/_komipay-response.js');
  assert.equal(safeCardAuthRedirect('https://acs.banque-exemple.com/3ds?id=1'), 'https://acs.banque-exemple.com/3ds?id=1');
  assert.equal(safeCardAuthRedirect('http://acs.banque-exemple.com/3ds'), '');
  assert.equal(safeCardAuthRedirect('https://user:pw@acs.banque-exemple.com/'), '');
}
