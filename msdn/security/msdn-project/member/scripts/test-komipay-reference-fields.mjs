import assert from 'node:assert/strict';
import { transactionReference, verifiableReference, komipayStatusReference, komipayStatusRequestBody } from '../server/_komipay-response.js';

// Champ documenté à chaque niveau de réponse.
assert.equal(transactionReference({ reference_transaction: 'KP-ROOT1' }), 'KP-ROOT1');
assert.equal(transactionReference({ data: { reference_transaction: 'KP-DATA1' } }), 'KP-DATA1');
assert.equal(transactionReference({ dataTransaction: { reference_transaction: 'KP-DT001' } }), 'KP-DT001');
assert.equal(transactionReference({ data: { dataTransaction: { reference_transaction: 'KP-NEST1' } } }), 'KP-NEST1');
// Référence numérique et casse différente.
assert.equal(transactionReference({ data: { Reference_Transaction: 987654321 } }), '987654321');
// Le niveau documenté l'emporte sur un champ profond.
assert.equal(transactionReference({ extra: { deep: { transaction_id: 'OTHER99' } }, dataTransaction: { reference_transaction: 'KP-MAIN1' } }), 'KP-MAIN1');
// Aucune référence vérifiable : vide, donc commande en attente.
for (const bad of [{}, { reference_transaction: '' }, { reference_transaction: null }, { reference_transaction: 'null' }, { reference_transaction: 'ATTENTE' }, { reference_transaction: 0 }, { reference_transaction: 'a b<script>' }, { reference_transaction: { id: 'x' } }]) {
  assert.equal(transactionReference(bad), '', JSON.stringify(bad));
}
// Notre propre référence externe renvoyée en écho n'est pas une preuve KomiPay.
assert.equal(transactionReference({ reference_transaction: 'MSDN-123' }, { exclude: ['MSDN-123'] }), '');
assert.equal(verifiableReference('MSDN-123', { exclude: ['MSDN-123'] }), '');
// La requête de statut n’envoie qu’une référence valide. Si le fournisseur ne renvoie
// pas de référence_transaction, la référence externe envoyée par MSDN est acceptée.
const bothReferences = { referenceTransaction: 'KP-REF-123456', referenceExterne: 'MSDN-EXT-123456' };
assert.deepEqual(komipayStatusReference(bothReferences), { field: 'reference_transaction', value: 'KP-REF-123456' });
assert.deepEqual(komipayStatusRequestBody('test-api-key', bothReferences), { apikey: 'test-api-key', reference_transaction: 'KP-REF-123456' });
assert.deepEqual(komipayStatusReference({ referenceTransaction: '', referenceExterne: 'MSDN-EXT-123456' }), { field: 'reference_externe', value: 'MSDN-EXT-123456' });
assert.deepEqual(komipayStatusRequestBody('test-api-key', { referenceTransaction: '', referenceExterne: 'MSDN-EXT-123456' }), { apikey: 'test-api-key', reference_externe: 'MSDN-EXT-123456' });
assert.deepEqual(komipayStatusReference({ referenceTransaction: 'MSDN-EXT-123456', referenceExterne: 'MSDN-EXT-123456' }), { field: 'reference_externe', value: 'MSDN-EXT-123456' });
assert.equal(komipayStatusReference({ referenceTransaction: '', referenceExterne: '' }), null);
console.log('KomiPay reference fields tests: OK');
