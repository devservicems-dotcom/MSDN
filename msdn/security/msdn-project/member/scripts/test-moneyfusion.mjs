import assert from 'node:assert/strict';
import {
  moneyfusionPayload,
  moneyfusionStatusUrl,
  moneyfusionRedirectAllowed,
  moneyfusionStatusDecision,
  moneyfusionMatchesOrder,
  moneyfusionSummary,
  moneyfusionVerifiedData,
  moneyfusionApiUrl,
  moneyfusionEnabled,
  moneyfusionGet,
} from '../server/_moneyfusion.js';

const payload = moneyfusionPayload({
  amount: 2300,
  article: 'Pass Starter',
  userId: 'uid-123',
  orderId: 'MSDN-uid-123-1234567890-ABCDEF',
  phone: '+22780000000',
  name: 'Membre MSDN',
  returnUrl: 'https://msdn.example/utilisateur/paiement?reference=MSDN-uid-123-1234567890-ABCDEF&provider=moneyfusion',
  webhookUrl: 'https://msdn.example/fn/moneyfusion-webhook',
});
assert.equal(payload.totalPrice, 2300);
assert.deepEqual(payload.article, [{ 'Pass Starter': 2300 }]);
assert.deepEqual(payload.personal_Info, [{ userId: 'uid-123', orderId: 'MSDN-uid-123-1234567890-ABCDEF' }]);
assert.equal(payload.numeroSend, '+22780000000');
assert.equal(moneyfusionStatusUrl('tok_ABC123'), 'https://pay.moneyfusion.net/paiementNotif/tok_ABC123');
assert.equal(moneyfusionStatusUrl('not valid'), '');

const previousApiUrl = process.env.MONEYFUSION_API_URL;
try {
  delete process.env.MONEYFUSION_API_URL;
  assert.equal(moneyfusionApiUrl(), '', 'MoneyFusion doit être désactivé sans URL marchande configurée');
  assert.equal(moneyfusionEnabled(), false);
  process.env.MONEYFUSION_API_URL = 'https://evil.example/merchant/pay';
  assert.equal(moneyfusionApiUrl(), '', 'une URL hors domaine MoneyFusion doit être refusée');
  assert.equal(moneyfusionEnabled(), false);
  process.env.MONEYFUSION_API_URL = 'https://pay.moneyfusion.net/merchant/session/pay/';
  assert.equal(moneyfusionApiUrl(), 'https://pay.moneyfusion.net/merchant/session/pay/');
  assert.equal(moneyfusionEnabled(), true);
} finally {
  if (previousApiUrl === undefined) delete process.env.MONEYFUSION_API_URL;
  else process.env.MONEYFUSION_API_URL = previousApiUrl;
}

// Les redirections doivent être contrôlées avant l'appel vers l'hôte de destination.
const originalFetch = globalThis.fetch;
try {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), options });
    if (requests.length === 1) return new Response(null, { status: 302, headers: { location: 'https://www.pay.moneyfusion.net/paiementNotif/tok_ABC123' } });
    return new Response(JSON.stringify({ statut: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const redirected = await moneyfusionGet(moneyfusionStatusUrl('tok_ABC123'));
  assert.equal(redirected.status, 200);
  assert.equal(requests.length, 2);
  assert.ok(requests.every((entry) => entry.options.redirect === 'manual'));

  requests.length = 0;
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), options });
    return new Response(null, { status: 302, headers: { location: 'https://evil.example/steal-token' } });
  };
  await assert.rejects(moneyfusionGet(moneyfusionStatusUrl('tok_ABC123')), /moneyfusion_redirect_refused/);
  assert.equal(requests.length, 1, 'aucune requête ne doit partir vers un hôte tiers');
} finally {
  globalThis.fetch = originalFetch;
}
assert.equal(moneyfusionRedirectAllowed('https://payin.moneyfusion.net/payment/ABCDEF123456'), true);
assert.equal(moneyfusionRedirectAllowed('https://www.pay.moneyfusion.net/pay/ABCDEF123456'), true);
assert.equal(moneyfusionRedirectAllowed('https://evil.example/pay/ABCDEF123456'), false);
assert.equal(moneyfusionRedirectAllowed('http://payin.moneyfusion.net/payment/ABCDEF123456'), false);

const order = { userUid: 'uid-123', moneyfusionToken: 'tok_ABC123', chargedAmount: 2300 };
const paid = { tokenPay: 'tok_ABC123', Montant: 2300, statut: 'paid', personal_Info: [{ userId: 'uid-123', orderId: 'MSDN-uid-123-1234567890-ABCDEF' }], frais: 50, moyen: 'mobile_money' };
assert.equal(moneyfusionMatchesOrder(paid, order, 'MSDN-uid-123-1234567890-ABCDEF').ok, true);
assert.equal(moneyfusionMatchesOrder({ ...paid, Montant: 2200 }, order, 'MSDN-uid-123-1234567890-ABCDEF').reason, 'amount_mismatch');
assert.equal(moneyfusionMatchesOrder({ ...paid, personal_Info: [{ userId: 'other', orderId: 'MSDN-uid-123-1234567890-ABCDEF' }] }, order, 'MSDN-uid-123-1234567890-ABCDEF').personalNote, 'user_id_differs');
assert.equal(moneyfusionMatchesOrder({ ...paid, personal_Info: [{ userId: 'uid-123', orderId: 'other' }] }, order, 'MSDN-uid-123-1234567890-ABCDEF').personalNote, 'order_id_differs');
assert.equal(moneyfusionMatchesOrder({ ...paid, tokenPay: 'other' }, order, 'MSDN-uid-123-1234567890-ABCDEF').reason, 'token_mismatch');
assert.equal(moneyfusionMatchesOrder({ ...paid, personal_Info: [] }, order, 'MSDN-uid-123-1234567890-ABCDEF').ok, true);
assert.equal(moneyfusionMatchesOrder({ Montant: 2300, statut: 'paid' }, order, 'MSDN-uid-123-1234567890-ABCDEF').ok, true, 'MoneyFusion peut omettre tokenPay et personal_Info dans la réponse de statut; le jeton appelé et le montant exact lient la commande');

assert.equal(moneyfusionStatusDecision('paid'), 'success');
assert.equal(moneyfusionStatusDecision('pending'), 'pending');
assert.equal(moneyfusionStatusDecision('failure'), 'failed');
assert.equal(moneyfusionStatusDecision('no paid'), 'failed');
assert.equal(moneyfusionVerifiedData({ statut: true, data: paid }, { httpOk: true }).ok, true);
assert.equal(moneyfusionVerifiedData({ statut: false, data: paid }, { httpOk: true }).reason, 'provider_unavailable');
assert.equal(moneyfusionVerifiedData({ statut: true }, { httpOk: true }).reason, 'provider_data_missing');
assert.equal(moneyfusionVerifiedData({ statut: true, data: paid }, { httpOk: false }).ok, false);
const summary = moneyfusionSummary(paid, 'payin.session.completed');
assert.equal(summary.provider, 'moneyfusion');
assert.equal(summary.tokenPay, 'tok_ABC123');
assert.equal(summary.montant, 2300);
assert.equal(summary.event, 'payin.session.completed');
console.log('MoneyFusion tests: OK (configuration stricte, redirections sûres, payload, token, montant, commande, réponse fournisseur, statuts et résumé)');
