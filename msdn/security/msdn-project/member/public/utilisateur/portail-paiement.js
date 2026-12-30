import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { firebaseConfig } from './firebase-config.js?v=20261008-final12';

const auth = getAuth(initializeApp(firebaseConfig));
const $ = (selector) => document.querySelector(selector);
const portal = $('#paymentPortal');
let currentPlan = '';
let currentProvider = '';
let currentOrder = null;

const amountFor = (plan) => plan === 'vip' ? 5750 : 2300;
const formatAmount = (value) => `${Number(value || 0).toLocaleString('fr-FR')} FCFA`;
function showFeedback(text, error = false) { const node = $('#feedback'); node.textContent = text || ''; node.style.color = error ? '#b42318' : '#b66a00'; }
function setBusy(button, busy, label) { button.disabled = busy; if (busy) button.textContent = 'OUVERTURE DU PORTAIL…'; else button.textContent = label; }
function tokenHeaders(token) { return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }; }
function requireUser() { if (!auth.currentUser) { showFeedback('Connecte-toi à ton espace MSDN avant de lancer un paiement.', true); return false; } return true; }
function openOfficial(url) { if (!url || !/^https:\/\//i.test(String(url))) throw new Error('Le prestataire n’a pas retourné de lien officiel sécurisé.'); window.open(url, '_blank', 'noopener,noreferrer'); }

function selectPlan(plan) {
  currentPlan = plan;
  $('#checkout').hidden = false;
  $('#statusCard').hidden = true;
  $('#selectedPlanText').textContent = `${plan.toUpperCase()} · ${formatAmount(amountFor(plan))}`;
  $('#checkout').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function selectProvider(provider) {
  currentProvider = provider;
  document.querySelectorAll('[data-provider-card]').forEach(card => card.classList.toggle('selected', card.dataset.providerCard === provider));
  $('#cardFields').hidden = provider !== 'komipay';
  const submit = $('#submitPayment'); submit.disabled = false;
  submit.textContent = provider === 'komipay' ? 'CONTINUER AVEC KOMIPAY' : 'PAYER PAR MOBILE MONEY';
  showFeedback(provider === 'moneyfusion' ? 'Le portail MoneyFusion affichera les moyens Airtel, MTN, USDT et Crypto disponibles.' : 'Le parcours bancaire KomiPay peut demander une authentification 3-D Secure / OTP.');
  $('#payerForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function initiate(event) {
  event.preventDefault();
  if (!currentPlan || !currentProvider || !requireUser()) return;
  const button = $('#submitPayment');
  setBusy(button, true, ''); showFeedback('Création de la commande sécurisée…');
  const body = { passCode: currentPlan, methodCode: currentProvider === 'komipay' ? 'bank_card' : 'moneyfusion', payerName: $('#payerName').value.trim(), payerPhone: $('#payerPhone').value.trim(), dialCode: $('#dialCode').value };
  if (currentProvider === 'komipay') body.card = { number: $('#cardNumber').value, expiry: $('#cardExpiry').value, cvv: $('#cardCvv').value };
  try {
    const token = await auth.currentUser.getIdToken();
    const response = await fetch('/fn/payment-initiate', { method: 'POST', headers: tokenHeaders(token), body: JSON.stringify(body), cache: 'no-store' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) throw new Error(result.message || 'Impossible de créer le paiement.');
    currentOrder = result;
    localStorage.setItem('msdn:last-payment', JSON.stringify({ reference: result.referenceExterne, provider: result.provider, amount: result.amount, createdAt: result.createdAt, expiresAt: result.expiresAt }));
    renderStatus(result);
    if (result.redirectUrl) openOfficial(result.redirectUrl);
    showFeedback('Commande créée. Le statut sera activé uniquement après confirmation officielle.');
  } catch (error) { showFeedback(error.message || 'Paiement indisponible pour le moment.', true); }
  finally { setBusy(button, false, currentProvider === 'komipay' ? 'CONTINUER AVEC KOMIPAY' : 'PAYER PAR MOBILE MONEY'); }
}

function renderStatus(order) {
  $('#checkout').hidden = true; $('#statusCard').hidden = false;
  $('#statusReference').textContent = order.referenceExterne || '—';
  $('#statusAmount').textContent = formatAmount(order.amount || amountFor(currentPlan));
  $('#statusProvider').textContent = order.provider === 'moneyfusion' ? 'MoneyFusion' : 'KomiPay';
  $('#statusCreated').textContent = order.createdAt ? new Date(order.createdAt).toLocaleString('fr-FR') : 'À l’instant';
  $('#statusTitle').textContent = 'EN ATTENTE'; $('#statusText').textContent = 'Votre paiement est en attente de confirmation officielle. Le délai maximum est de 30 minutes.';
  const resume = $('#resumePayment');
  if (order.redirectUrl && /^https:\/\//i.test(order.redirectUrl)) { resume.hidden = false; resume.href = order.redirectUrl; } else resume.hidden = true;
  $('#statusCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function refreshStatus() {
  if (!currentOrder?.referenceExterne || !requireUser()) return;
  const button = $('#refreshStatus'); button.disabled = true;
  try {
    const token = await auth.currentUser.getIdToken();
    const response = await fetch('/fn/payment-status', { method: 'POST', headers: tokenHeaders(token), body: JSON.stringify({ referenceExterne: currentOrder.referenceExterne }), cache: 'no-store' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Statut indisponible.');
    const status = String(result.status || result.paymentStatus || 'pending').toLowerCase();
    const labels = { pending: ['EN ATTENTE', 'Votre paiement n’est pas encore confirmé.'], paid: ['PAYÉ', 'Paiement confirmé. Votre Pass est activé automatiquement.'], success: ['PAYÉ', 'Paiement confirmé. Votre Pass est activé automatiquement.'], expired: ['EXPIRÉ', 'Le délai de 30 minutes est dépassé.'], failed: ['REFUSÉ', 'Le prestataire a refusé le paiement.'], rejected: ['REFUSÉ', 'Le prestataire a refusé le paiement.'] };
    const [title, text] = labels[status] || labels.pending; $('#statusTitle').textContent = title; $('#statusText').textContent = text;
    $('#statusTitle').dataset.status = status;
  } catch (error) { $('#statusText').textContent = error.message || 'Actualisation impossible.'; } finally { button.disabled = false; }
}

document.querySelectorAll('.choose-plan').forEach(button => button.addEventListener('click', () => selectPlan(button.dataset.plan)));
document.querySelectorAll('.provider-action').forEach(button => button.addEventListener('click', () => selectProvider(button.dataset.provider)));
$('#closeCheckout').addEventListener('click', () => { $('#checkout').hidden = true; });
$('#payerForm').addEventListener('submit', initiate);
$('#refreshStatus').addEventListener('click', refreshStatus);
$('#resumePayment').addEventListener('click', (event) => { if (!/^https:\/\//i.test(event.currentTarget.href)) event.preventDefault(); });

onAuthStateChanged(auth, user => {
  if (!user) { showFeedback('Connecte-toi à ton espace MSDN avant de payer.', true); return; }
  showFeedback(`Connecté en tant que ${user.email || user.displayName || 'membre MSDN'}.`);
  const params = new URLSearchParams(location.search); const requestedPlan = params.get('plan'); if (requestedPlan === 'starter' || requestedPlan === 'vip') selectPlan(requestedPlan);
});
