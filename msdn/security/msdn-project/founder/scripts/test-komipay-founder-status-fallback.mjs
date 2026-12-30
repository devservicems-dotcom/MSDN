import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { komipayStatusReference, komipayStatusRequestBodies, statusLookupMiss, paymentStatusDecision, safePaymentStatusSummary } from '../server/_komipay-response.js';

const order = { referenceTransaction: 'KP-REF-123', referenceExterne: 'MSDN-1234567890', methodCode: 'bank_card' };
assert.deepEqual(komipayStatusReference(order), { field: 'reference_transaction', value: 'KP-REF-123' });
assert.deepEqual(komipayStatusRequestBodies('api-key', order), [
  { apikey: 'api-key', reference_transaction: 'KP-REF-123' },
  { apikey: 'api-key', reference_externe: 'MSDN-1234567890' },
]);
assert.equal(statusLookupMiss({ code: 200, statut: true, message: 'Référence non reconnue' }), true);
assert.equal(statusLookupMiss({ code: 200, statut: true, data: { transactionStatus: 'SUCCESS' } }), false);
assert.equal(paymentStatusDecision({ code: 200, statut: true, data: { transactionStatus: 'SUCCESS' } }, { httpOk: true }), 'success');
assert.equal(paymentStatusDecision({ code: 200, statut: true, data: { transactionStatus: 'SUCCESS' } }, { httpOk: false }), 'pending');
assert.equal(paymentStatusDecision({ code: 200, statut: true, data: { transactionStatus: 'ATTENTE' } }, { httpOk: true }), 'pending');
assert.equal(paymentStatusDecision({ code: 200, statut: true, data: { transactionStatus: 'FAILED' } }, { httpOk: false }), 'failed');
const summary = safePaymentStatusSummary({ code: 200, statut: true, data: { transactionStatus: 'SUCCESS' }, message: 'Paiement confirmé numéro 1234567890123456' }, 10);
assert.equal(summary.transactionStatus, 'SUCCESS');
assert.equal(summary.checkedAt, 10);
assert.equal(JSON.stringify(summary).includes('1234567890123456'), false, 'la réponse stockée doit masquer les données sensibles');
const source = readFileSync(new URL('../server/payment-status.js', import.meta.url), 'utf8');
assert.match(source, /komipayStatusRequestBodies\(apiKey,order\)/, 'Fondateur doit essayer la référence transaction puis la référence externe');
assert.match(source, /paymentStatusDecision\(sd,\{httpOk:Boolean\(sr\?\.ok\)\}\)/, 'Fondateur ne doit pas faire confiance à une réponse non HTTP-OK');
assert.match(source, /supportsTransactionStatus\(order\.methodCode\)\|\|\(order\.gateway===true&&Boolean\(komipayStatusReference\(order\)\)\)/, 'les méthodes documentées et le guichet KomiPay avec référence doivent être vérifiés');
assert.match(source, /cardAmountMismatch:true[\s\S]*manualReviewRequired:true/, 'un montant carte incohérent doit être mis en revue');
assert.doesNotMatch(source, /statusResponse=sd|statusResponse:sd/, 'ne pas conserver la réponse brute KomiPay');
console.log('test-komipay-founder-status-fallback: OK');
