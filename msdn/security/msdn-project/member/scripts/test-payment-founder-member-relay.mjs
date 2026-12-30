import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transactionReference, cardRedirectFrom, initiationDecision, paymentStatusDecision } from '../server/_komipay-response.js';

const member = readFileSync(new URL('../server/payment-initiate.js', import.meta.url), 'utf8');
const founder = readFileSync(new URL('../../founder/server/payment-initiate.js', import.meta.url), 'utf8');
const memberStatus = readFileSync(new URL('../server/payment-status.js', import.meta.url), 'utf8');
const founderStatus = readFileSync(new URL('../../founder/server/payment-status.js', import.meta.url), 'utf8');
const memberUi = readFileSync(new URL('../public/utilisateur/app.js', import.meta.url), 'utf8');

const providerReply = {
  code: 200, statut: true, etat: 'ATTENTE', protocol3ds: 2,
  dataTransaction: { reference_transaction: 'KP-relay-42', reference_externe: 'MSDN-user-42' },
  redirect_portail_auth: 'https://acs.bank.example/otp?id=opaque'
};
assert.equal(transactionReference(providerReply, { exclude: ['MSDN-user-42'] }), 'KP-relay-42');
assert.equal(cardRedirectFrom(providerReply).url, providerReply.redirect_portail_auth);
assert.equal(initiationDecision(providerReply), 'pending', 'OTP/3DS initiation is not a payment confirmation');
assert.equal(paymentStatusDecision({ code: 202, statut: true, etat: 'ATTENTE' }), 'pending');
assert.equal(paymentStatusDecision({ code: 200, statut: true, data: { transactionStatus: 'Success' } }), 'success');

// Initiator contracts: external + provider reference and OTP redirect reach the payer response;
// redirect is retained on the private order, never copied into shared paymentRequests mirror.
for (const [name, source] of [['member', member], ['founder', founder]]) {
  assert.match(source, /referenceExterne/);
  assert.match(source, /referenceTransaction/);
  assert.match(source, /redirectUrl: redirectUrl \|\| ""/);
  assert.match(source, /redirectUrl: redirectUrl \|\| null/);
  assert.match(source, /paymentOrders\/\$\{user\.uid\}\/\$\{referenceExterne\}/);
  const mirrorStart = source.indexOf('function requestMirror(order)');
  const mirrorEnd = source.indexOf('\n}', mirrorStart);
  const mirror = source.slice(mirrorStart, mirrorEnd);
  assert.doesNotMatch(mirror, /redirectUrl|threeDsProtocol|moneyfusionToken|codeAchat/,
    `${name} shared mirror must not contain authentication URL/token`);
}
assert.match(memberStatus, /paymentOrders\/\$\{user\.uid\}\/\$\{reference\}/);
assert.match(founderStatus, /paymentOrders\/\$\{user\.uid\}\/\$\{reference\}/);
assert.match(memberUi, /d\.redirectUrl/);
assert.match(memberUi, /d\.referenceTransaction/);
assert.match(memberUi, /payment-status/);
console.log('test-payment-founder-member-relay OK');
