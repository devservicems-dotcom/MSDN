import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getAuth, onAuthStateChanged, setPersistence, browserLocalPersistence } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { firebaseConfig } from './firebase-config.js?v=20261008-final12';

const root = document.getElementById('paymentRoot');
const params = new URLSearchParams(location.search);
const flowId = String(params.get('flow') || '').slice(0, 80);
const refFromUrl = String(params.get('reference') || '').trim();
const providerFromUrl = String(params.get('provider') || '').toLowerCase();
const validReference = value => /^MSDN-[A-Za-z0-9_-]{10,180}$/.test(String(value || ''));
const safeRedirect = (value, provider = '') => {
  try {
    const url = new URL(String(value || ''));
    const host = url.hostname.toLowerCase();
    // Le serveur ne renvoie une redirection qu'après contrôle des domaines autorisés (KOMIPAY_REDIRECT_HOSTS).
    const moneyFusionHosts = ['payin.moneyfusion.net', 'pay.moneyfusion.net', 'www.pay.moneyfusion.net'];
    const official = provider === 'moneyfusion' ? moneyFusionHosts.includes(host) : true;
    const moneyFusionPath = provider !== 'moneyfusion' || /(^|\/)(pay|payment)\//i.test(url.pathname);
    return url.protocol === 'https:' && !url.username && !url.password && official && moneyFusionPath ? url.href : '';
  } catch { return ''; }
};
const flowKey = id => `msdn_komipay_flow_${id}`;
const legacyFlowKey = id => `msdn_payment_flow_${id}`;
const refKey = ref => `msdn_komipay_payment_${ref}`;
const legacyRefKey = ref => `msdn_payment_${ref}`;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const formatAmount = value => `${new Intl.NumberFormat('fr-FR').format(Math.max(0, Number(value) || 0))} FCFA`;
let order = null;
let currentUser = null;
let checking = false;
let autoChecked = false;
let preparingTimer;
let expiryCheckTriggered = false;
let availablePaymentMethods = {};
let alternativePaymentMethod = 'nita_transfert';
let alternativePaymentBusy = false;

async function loadAvailablePaymentMethods() {
  if (!currentUser) return;
  try {
    const token = await currentUser.getIdToken();
    const response = await fetch('/fn/payment-initiate', { method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`}, body:JSON.stringify({checkMethods:true}) });
    const data = await response.json().catch(() => ({}));
    availablePaymentMethods = response.ok && data.methods && typeof data.methods === 'object' ? data.methods : {};
    if (!availablePaymentMethods[alternativePaymentMethod]) alternativePaymentMethod = ['nita_transfert','amana_transfert'].find(code => availablePaymentMethods[code] === true) || '';
    if (order?.canSwitchPayment) render();
  } catch { availablePaymentMethods = {}; if (order?.canSwitchPayment) render(); }
}

function readOrder() {
  try {
    const raw = refFromUrl && validReference(refFromUrl)
      ? (localStorage.getItem(refKey(refFromUrl)) || localStorage.getItem(legacyRefKey(refFromUrl)))
      : flowId ? (localStorage.getItem(flowKey(flowId)) || localStorage.getItem(legacyFlowKey(flowId))) : '';
    const parsed = raw ? JSON.parse(raw) : null;
    // Ne jamais effacer localement une commande arrivée à échéance : le serveur doit
    // encore pouvoir vérifier si le fournisseur a réellement encaissé le paiement.
    if (!parsed) return null;
    return parsed;
  } catch { return null; }
}

function render(message = '') {
  const reference = validReference(order?.referenceExterne) ? order.referenceExterne : (validReference(refFromUrl) ? refFromUrl : '');
  const provider = String(order?.provider || providerFromUrl || (String(order?.methodCode || '').toLowerCase() === 'moneyfusion' ? 'moneyfusion' : 'komipay')).toLowerCase();
  const providerLabel = provider === 'moneyfusion' ? 'MoneyFusion' : 'KomiPay';
  const eyebrow = document.querySelector('.eyebrow');
  if (eyebrow) eyebrow.textContent = `SUIVI DE COMMANDE · ${providerLabel.toUpperCase()}`;
  const methodCode = String(order?.methodCode || '').toLowerCase();
  const storedMethod = String(order?.method || '').slice(0, 80);
  const method = provider === 'moneyfusion' ? 'Mobile Money'
    : methodCode === 'bank_card' ? 'Paiement sécurisé'
    : methodCode === 'moneyfusion' ? 'Mobile Money · choix sur la page de paiement'
    : storedMethod && storedMethod.toLowerCase() !== providerLabel.toLowerCase() ? storedMethod
    : 'Moyen non précisé par le prestataire';
  const amount = formatAmount(order?.amount);
  const status = String(order?.status || 'pending').toLowerCase();
  const redirect = ['paid','failed','expired','rejected','refused','cancelled','canceled'].includes(status) ? '' : safeRedirect(order?.redirectUrl, provider);
  const isRecovering = ['preparing','recovering','error'].includes(String(order?.stage || ''));
  const title = status === 'paid' ? 'Paiement confirmé' : status === 'expired' ? 'Session de paiement expirée' : ['failed','rejected','refused','cancelled','canceled'].includes(status) ? 'Paiement refusé' : isRecovering && !reference ? 'Vérification de la demande' : 'Termine le paiement en sécurité';
  const storedMessage = /failed to fetch|networkerror|load failed|fetch failed/i.test(String(order?.message||'')) ? 'La connexion a été interrompue. MSDN vérifie si la commande a été enregistrée côté serveur. Ne repaie pas.' : (order?.message || '');
  const note = message || storedMessage || (isRecovering && !reference
    ? 'La connexion a été interrompue pendant l’envoi. MSDN recherche si une commande a été créée côté serveur. Ne recommence pas le paiement pendant cette vérification.'
    : order?.stage === 'preparing'
    ? `Connexion sécurisée à ${providerLabel} en cours…`
    : redirect
      ? (provider === 'komipay'
        ? 'Tu vas être redirigé vers la page sécurisée de ta banque pour saisir le code OTP. Si rien ne s’ouvre, utilise le bouton ci-dessous, puis reviens ici : la confirmation s’affichera sur cette page.'
        : `Le portail officiel ${providerLabel} s’ouvre avec le bouton ci-dessous ; garde MSDN ouvert pour vérifier la confirmation.`)
      : reference
        ? (method.toLowerCase().includes('visa') || method.toLowerCase().includes('master') || order?.methodCode === 'bank_card'
          ? 'Aucun lien OTP/3-D Secure n’a été reçu pour cette commande. Ne repaie pas : vérifie d’abord son statut ou contacte le support avec cette référence.'
          : 'Suis les instructions du moyen de paiement. Le statut ne sera confirmé qu’après vérification par le serveur MSDN.')
        : 'La demande n’a pas encore retourné de référence. Ne relance pas le paiement tant que son état n’a pas été vérifié.');
  const state = status === 'paid' ? 'paid' : ['failed','expired','rejected','refused','cancelled','canceled'].includes(status) ? 'failed' : 'pending';
  const verifyButton = state === 'pending' && reference ? '<button class="btn outline" type="button" id="verifyPayment">↻ Actualiser le statut du paiement</button>' : '';
  const recoverButton = state === 'pending' && !reference && flowId ? '<button class="btn primary" type="button" id="recoverPayment">↻ Rechercher ma commande</button>' : '';
  const continueButton = redirect && state === 'pending'
    ? `<a class="btn primary" id="continuePayment" target="_blank" rel="noopener noreferrer" href="${escapeHtml(redirect)}">${provider === 'moneyfusion' ? '↗ Reprendre mon paiement Mobile Money' : '↗ Continuer mon paiement'}</a>` : '';
  // États finaux : jamais de nouveau paiement automatique. Une nouvelle tentative exige une confirmation explicite.
  const isPassOrder = !order?.purpose || ['pass','partner_subscription'].includes(String(order.purpose));
  const finalAction = state === 'paid'
    ? '<a class="btn primary" href="/utilisateur/?page=Abonnement">Voir mon abonnement</a>'
    : state === 'failed' && isPassOrder
      ? `<a class="btn primary" id="newPaymentAttempt" href="/utilisateur/?page=Abonnement">${status === 'expired' ? 'Créer un nouveau paiement' : 'Faire une nouvelle tentative'}</a>`
      : '';
  const referenceCreatedAt = Number(order?.createdAt || order?.providerInitiatedAt) || Number(String(reference).split('-')[2]) || Date.now();
  const expiryAt = Number(order?.expiresAt) && Number(order.expiresAt) <= referenceCreatedAt + 30 * 60 * 1000 ? Number(order.expiresAt) : referenceCreatedAt + 30 * 60 * 1000;
  const countdownBlock = state === 'pending' && reference ? `<div class="expiry-box"><span>Temps restant pour finaliser</span><strong id="paymentCountdown" data-expiry="${expiryAt}">30:00</strong><small>La session expire après 30 minutes. Si tu as été débité, utilise toujours « Actualiser le statut » avant toute nouvelle commande.</small></div>` : '';
  const d = order?.diagnostic && typeof order.diagnostic === 'object' ? order.diagnostic : null;
  const diagnosticBlock = d && state !== 'paid' ? `<div class="notice"><b>Diagnostic ${escapeHtml(providerLabel)}</b><p class="muted" style="font-size:13px">Prestataire : ${escapeHtml(providerLabel)} · environnement ${escapeHtml(d.environment || '—')} · HTTP ${escapeHtml(String(d.httpStatus ?? '—'))} · type ${escapeHtml(d.contentType || '—')} · serveur ${escapeHtml(d.responseServer || '—')} · trace ${escapeHtml(d.responseId || '—')} · structure ${escapeHtml(d.shape || '—')}${d.bodyLength === 0 ? ' · réponse de 0 caractère' : (d.bodyLength ? ` · réponse de ${Number(d.bodyLength)} caractères` : '')}</p>${d.shape === 'empty' ? `<p class="muted" style="font-size:13px">${escapeHtml(providerLabel)} a accepté la connexion mais n’a renvoyé aucun contenu : ni référence, ni page de code OTP. Cela se règle du côté de ${escapeHtml(providerLabel)} (paiement par carte activé sur le compte, passe-clé valide). Transmets-leur la trace ci-dessus et l’heure de l’essai.</p>` : ''}${d.htmlTitle ? `<p class="muted" style="font-size:13px">Page reçue : « ${escapeHtml(d.htmlTitle)} »</p>` : ''}${d.excerpt ? `<p class="muted" style="font-size:13px">Extrait masqué : « ${escapeHtml(d.excerpt)} »</p>` : ''}<p class="muted" style="font-size:13px">Le prestataire n’a pas renvoyé une réponse lisible. Le Pass reste inactif. Ne repaie pas ; le statut est contrôlé automatiquement. Contacte le support avec la référence MSDN si le délai est dépassé.</p></div>` : '';
  const referenceBlock = reference ? `<div class="item wide"><small>Référence MSDN</small><strong class="ref">${escapeHtml(reference)}</strong></div>${order?.referenceTransaction ? `<div class="item wide"><small>Référence prestataire</small><strong class="ref">${escapeHtml(order.referenceTransaction)}</strong></div>` : ''}` : '';
  const fusion = order?.moneyfusionSummary && typeof order.moneyfusionSummary === 'object' ? order.moneyfusionSummary : null;
  const orderDetails = reference ? `<div class="summary"><div class="item"><small>Montant de la commande</small><strong>${amount}</strong></div><div class="item"><small>Prestataire</small><strong>${escapeHtml(providerLabel)}</strong></div><div class="item"><small>Moyen / canal utilisé</small><strong>${escapeHtml(method)}</strong></div>${fusion?.montant !== undefined && fusion?.montant !== null ? `<div class="item"><small>Montant annoncé par MoneyFusion</small><strong>${formatAmount(fusion.montant)}</strong></div>` : ''}${fusion?.tokenPay ? `<div class="item wide"><small>Token MoneyFusion</small><strong class="ref">${escapeHtml(fusion.tokenPay)}</strong></div>` : ''}${fusion?.statut ? `<div class="item"><small>Statut officiel</small><strong>${escapeHtml(fusion.statut)}</strong></div>` : ''}${fusion?.frais ? `<div class="item"><small>Frais</small><strong>${formatAmount(fusion.frais)}</strong></div>` : ''}${referenceBlock}</div>` : '';
  // Présentation uniquement : logos officiels des moyens proposés sur la page de paiement.
  const providerVisual = state === 'pending' && reference ? (provider === 'moneyfusion'
    ? `<section class="provider-visual" aria-label="Moyens de paiement disponibles"><h2>MOYENS DE PAIEMENT DISPONIBLES</h2><p>Choisis ton moyen sur la page de paiement sécurisée.</p><div class="provider-logos"><div class="provider-logo"><img src="/utilisateur/logos/airtel-money.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>Airtel Money</span></div><div class="provider-logo"><img src="/utilisateur/logos/mtn-momo.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>MTN MoMo</span></div><div class="provider-logo"><img src="/utilisateur/logos/moov-money.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>Moov Money</span></div><div class="provider-logo"><img src="/utilisateur/logos/orange-money.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>Orange Money</span></div><div class="provider-logo"><img src="/utilisateur/logos/wave.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>Wave</span></div><div class="provider-logo"><img src="/utilisateur/logos/mixx-by-yas.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>Mixx by Yas</span></div></div></section>`
    : `<section class="provider-visual" aria-label="Moyens de paiement disponibles"><h2>MOYENS DE PAIEMENT DISPONIBLES</h2><p>MyNITA et AmanaTa fonctionnent avec un numéro du Niger (+227).</p><div class="provider-logos" style="grid-template-columns:repeat(2,minmax(0,1fr));max-width:260px"><div class="provider-logo"><img src="/utilisateur/logos/mynita.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>MyNITA</span></div><div class="provider-logo"><img src="/utilisateur/logos/amanata.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>AmanaTa</span></div></div></section>`) : '';
  const canOfferAlternative = state === 'pending' && provider === 'moneyfusion' && order?.canSwitchPayment === true;
  const activeAlternatives = ['nita_transfert','amana_transfert'].filter(code => availablePaymentMethods[code] === true);
  const alternativePaymentBlock = canOfferAlternative ? `<section class="provider-switch" aria-label="Choisir un autre moyen de paiement"><h2>Choisir MyNITA ou AmanaTa</h2><p>MoneyFusion n’a pas renvoyé le lien de paiement. Si aucun débit n’a eu lieu, tu peux lancer une tentative via KomiPay. Si tu as été débité ou si tu as un doute, ne continue pas : contacte le support avec ta référence.</p>${activeAlternatives.length ? `<div class="provider-logos provider-switch-options">${activeAlternatives.map(code => `<button type="button" class="provider-logo provider-option ${alternativePaymentMethod === code ? 'selected' : ''}" data-alt-method="${code}" aria-pressed="${alternativePaymentMethod === code}"><img src="/utilisateur/logos/${code === 'nita_transfert' ? 'mynita' : 'amanata'}.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>${code === 'nita_transfert' ? 'MyNITA' : 'AmanaTa'}</span></button>`).join('')}</div><label class="switch-field">Nom et prénom du payeur<input id="alternatePayerName" maxlength="120" autocomplete="name" value="${escapeHtml(order?.payerName || currentUser?.displayName || '')}"></label><label class="switch-field">Téléphone Niger (+227)<input id="alternatePayerPhone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="8 chiffres, sans indicatif" value="${escapeHtml(String(order?.payerPhone || '').replace(/^\+227/, ''))}"></label><label class="switch-confirm"><input type="checkbox" id="confirmPreviousUnpaid"> Je confirme que cette commande n’a pas été débitée et que je souhaite créer une nouvelle tentative.</label><button class="btn primary" type="button" id="startAlternativePayment" disabled>Continuer avec ${alternativePaymentMethod === 'amana_transfert' ? 'AmanaTa' : 'MyNITA'}</button><p class="hint" id="alternativePaymentMessage" role="status" aria-live="polite">La nouvelle demande restera vérifiée côté serveur. L’ancienne référence sera conservée pour le support.</p>` : `<p class="hint">Vérification des moyens KomiPay disponibles… Si aucun moyen n’apparaît, actualise la page ou contacte le support.</p>`}</section>` : '';

  const amountMismatch = order?.manualReviewRequired === true && order?.expectedAmount !== undefined && order?.expectedAmount !== null && order?.receivedAmount !== undefined && order?.receivedAmount !== null && Number.isFinite(Number(order.expectedAmount)) && Number.isFinite(Number(order.receivedAmount))
    ? `<div class="notice" data-state="pending"><b>Contrôle du montant</b><span>Montant attendu : ${formatAmount(order.expectedAmount)} · Montant reçu : ${formatAmount(order.receivedAmount)}. Aucun crédit ni Pass n’a été activé. Ne repaie pas ; contacte le support avec la référence ci-dessous.</span></div>` : '';
  const noRedirectHint = provider === 'komipay' && reference && !redirect && state === 'pending' && order?.methodCode === 'bank_card'
    ? '<p class="hint">Une page de redirection ne peut être créée que si KomiPay transmet son URL officielle. MSDN ne fabriquera pas de lien bancaire.</p>' : '';
  const missingReferenceSupport = provider === 'komipay' && reference && state === 'pending' && order?.referenceMissing === true && order?.methodCode === 'bank_card'
    ? `<div class="notice"><b>À faire sans repayer</b><p>La réponse reçue ne contient ni référence technique ni URL officielle d’authentification. Demande à KomiPay de retrouver l’opération avec la référence MSDN, le montant et l’heure, puis de communiquer la référence_transaction et l’état exact.</p><p><a href="mailto:support@komipay.com?subject=${encodeURIComponent('Vérification paiement MSDN '+reference)}&body=${encodeURIComponent('Bonjour, merci de vérifier cette opération MSDN. Référence MSDN : '+reference+'. Montant : '+amount+'. Date et heure : à compléter. Merci de confirmer le statut et de fournir la référence_transaction KomiPay ainsi que l’URL redirect_portail_auth si une authentification 3-D Secure est requise.')}">Écrire au support Komipay</a> · <a href="tel:+22780603030">+227 80 60 30 30</a></p></div>` : '';
  root.innerHTML = `<section class="card"><div class="eyebrow">SUIVI DE COMMANDE · MSDN</div><h1>${escapeHtml(title)}</h1><div class="notice" data-state="${state}" id="paymentNotice"><b>${state === 'paid' ? 'Confirmation serveur reçue' : status === 'expired' ? 'Délai de 30 minutes dépassé' : state === 'failed' ? 'Aucune nouvelle tentative automatique' : 'Commande en cours'}</b><span>${escapeHtml(note)}</span></div>${orderDetails}${countdownBlock}${providerVisual}${alternativePaymentBlock}${amountMismatch}${diagnosticBlock}${noRedirectHint}${missingReferenceSupport}<div class="actions">${continueButton}${verifyButton}${recoverButton}${finalAction}<a class="btn outline" href="/utilisateur/">Retour à mon espace MSDN</a></div><p class="hint">Pour ta sécurité, cette page ne reçoit ni ne conserve le numéro de carte ou le CVV. Le Pass ne sera activé qu’après confirmation côté serveur.</p><div class="footer"><a href="/privacy.html">Confidentialité</a><a href="/terms.html">Conditions</a></div></section>`;

  bindAlternativePayment();
  const retryLink = document.getElementById('newPaymentAttempt');
  if (retryLink) retryLink.addEventListener('click', event => {
    if (!window.confirm('Cette commande est terminée sans paiement confirmé. Créer un nouveau paiement ? Vérifie d’abord que tu n’as pas été débité pour celle-ci.')) event.preventDefault();
  });
  const verifyLink = document.getElementById('verifyPayment');
  if (verifyLink) verifyLink.addEventListener('click', () => { void verifyStatus(); });
  const recoverLink = document.getElementById('recoverPayment');
  if (recoverLink) recoverLink.addEventListener('click', () => { void recoverPaymentOrder(); });
  startCountdown();
  const continueLink = document.getElementById('continuePayment');
  if (continueLink && state === 'pending' && provider === 'komipay' && redirect) {
    continueLink.textContent = 'Ouvrir le portail KomiPay 3-D Secure dans un autre onglet';
    const noticeText = root.querySelector('#paymentNotice span');
    if (noticeText) noticeText.textContent = 'Ouvre le portail bancaire pour saisir ton OTP. Garde cette page MSDN ouverte : le statut sera vérifié automatiquement après l’authentification.';
  }
  if (continueLink) continueLink.addEventListener('click', event => {
    // Autoriser uniquement une navigation HTTPS vers le domaine officiel du fournisseur.
    const checked = safeRedirect(continueLink.href, provider);
    if (!checked) { event.preventDefault(); render(`Le lien ${providerLabel} est invalide ou expiré. Ne poursuis pas sur un autre domaine.`); }
    else { try { sessionStorage.setItem('msdnPendingPaymentRef', reference); } catch {} }
  });
}

function bindAlternativePayment() {
  const block = root.querySelector('.provider-switch');
  if (!block || !order?.canSwitchPayment) return;
  const options = [...block.querySelectorAll('[data-alt-method]')];
  const name = block.querySelector('#alternatePayerName');
  const phone = block.querySelector('#alternatePayerPhone');
  const consent = block.querySelector('#confirmPreviousUnpaid');
  const button = block.querySelector('#startAlternativePayment');
  const message = block.querySelector('#alternativePaymentMessage');
  const refresh = () => {
    if (!button) return;
    if (name?.value.trim() && phone?.value.replace(/\D/g, '').length >= 8 && consent?.checked && alternativePaymentMethod) button.disabled = false;
    else button.disabled = true;
    button.textContent = `Continuer avec ${alternativePaymentMethod === 'amana_transfert' ? 'AmanaTa' : 'MyNITA'}`;
  };
  options.forEach(option => option.addEventListener('click', () => {
    alternativePaymentMethod = option.dataset.altMethod;
    options.forEach(item => { const selected = item === option; item.classList.toggle('selected', selected); item.setAttribute('aria-pressed', String(selected)); });
    refresh();
  }));
  [name, phone, consent].forEach(field => field?.addEventListener('input', refresh));
  consent?.addEventListener('change', refresh);
  refresh();
  button?.addEventListener('click', async () => {
    if (alternativePaymentBusy || !order?.canSwitchPayment || !consent?.checked) return;
    const reference = String(order.referenceExterne || refFromUrl || '');
    if (!validReference(reference)) return;
    const purpose = String(order.purpose || 'pass');
    const payload = { mobileMoney: alternativePaymentMethod, payerName: name.value.trim(), payerPhone: phone.value.trim(), dialCode:'227', retryUncertainReference:reference, confirmPreviousUnpaid:true };
    if (purpose === 'ebook') { payload.kind='ebook'; payload.ebookId=String(order.ebookId || ''); }
    else if (purpose === 'partner_subscription') payload.kind='partner-renewal';
    else { payload.kind='pass'; payload.passCode=String(order.planId || '').toLowerCase(); }
    if ((purpose === 'ebook' && !payload.ebookId) || (purpose === 'pass' && !payload.passCode)) { message.textContent='Les informations de cette commande sont incomplètes. Contacte le support ; ne crée pas une autre commande.'; return; }
    alternativePaymentBusy = true; button.disabled = true; button.textContent='Préparation KomiPay…'; message.textContent='Création de la nouvelle demande KomiPay…';
    try {
      const token = await currentUser.getIdToken(true);
      const response = await fetch('/fn/payment-initiate', { method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`}, body:JSON.stringify(payload) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok !== true || !validReference(data.referenceExterne)) throw new Error(data.message || 'Le nouveau moyen n’a pas pu être initialisé.');
      const previousPurpose = order.purpose, previousPlanId = order.planId, previousEbookId = order.ebookId;
      order = { ...order, ...data, purpose:previousPurpose, planId:previousPlanId, ebookId:previousEbookId, provider:'komipay', method:data.method || (alternativePaymentMethod === 'nita_transfert' ? 'MyNITA' : 'AmanaTa'), methodCode:alternativePaymentMethod, referenceExterne:data.referenceExterne, status:data.status || 'pending', canSwitchPayment:false, initiationUnknown:data.initiationUnknown === true, redirectUrl:'', moneyfusionToken:undefined, manualReviewRequired:false, createdAt:Number(data.createdAt) || Date.now(), message:data.message || 'Demande créée. Ouvre ton application Mobile Money et confirme le paiement.' };
      updateOrder(order);
    } catch (error) {
      message.textContent = error?.message || 'Impossible de créer la nouvelle demande. La commande précédente reste en attente.';
      button.disabled = false; refresh();
    } finally { alternativePaymentBusy = false; }
  });
}

function updateOrder(value) {
  if (!value || typeof value !== 'object') return;
  if (validReference(value.referenceExterne || refFromUrl)) stopRecoveryPoll();
  order = { ...order, ...value };
  const reference = String(order.referenceExterne || refFromUrl || '');
  if (validReference(reference)) {
    order.referenceExterne = reference;
    const refCreatedAt = Number(order.createdAt || order.providerInitiatedAt) || Number(String(reference).split('-')[2]) || Date.now();
    order.createdAt = refCreatedAt;
    order.expiresAt = Math.min(Number(order.expiresAt) || (refCreatedAt + 30 * 60 * 1000), refCreatedAt + 30 * 60 * 1000);
    try {
      sessionStorage.setItem('msdnPendingPaymentRef', reference);
      localStorage.setItem(refKey(reference), JSON.stringify(order));
      if (flowId) localStorage.setItem(flowKey(flowId), JSON.stringify(order));
    } catch {}
    const cleanUrl = new URL(location.href);
    cleanUrl.searchParams.delete('flow');
    cleanUrl.searchParams.set('reference', reference);
    cleanUrl.searchParams.set('provider', String(order.provider || providerFromUrl || 'komipay').toLowerCase());
    history.replaceState(history.state, '', cleanUrl.pathname + cleanUrl.search);
  }
  render();
  startCountdown();
  if (reference && currentUser && !autoChecked) { autoChecked = true; verifyStatus(); startTrackingPoll(); }
}

let trackingPoll=null;
function stopTrackingPoll(){if(trackingPoll){clearInterval(trackingPoll);trackingPoll=null}}
function startTrackingPoll(){if(trackingPoll||!validReference(order?.referenceExterne||refFromUrl))return;trackingPoll=setInterval(()=>{if(document.visibilityState==='visible'&&currentUser&&!checking)verifyStatus()},15000)}
let countdownTimer=null;
function startCountdown(){if(countdownTimer)return;countdownTimer=setInterval(()=>{const node=document.getElementById('paymentCountdown');if(!node)return;const left=Math.max(0,Number(node.dataset.expiry||0)-Date.now());const mins=String(Math.floor(left/60000)).padStart(2,'0');const secs=String(Math.floor((left%60000)/1000)).padStart(2,'0');node.textContent=`${mins}:${secs}`;node.classList.toggle('is-ending',left<=5*60*1000);if(left===0&&currentUser&&!checking&&!expiryCheckTriggered){expiryCheckTriggered=true;verifyStatus();}},1000)}
let recoveryPoll = null;
let recoveryBusy = false;
let recoveryStartedAt = 0;
function stopRecoveryPoll(){ if(recoveryPoll){ clearInterval(recoveryPoll); recoveryPoll=null; } }
async function recoverPaymentOrder(){
  if (!currentUser || recoveryBusy || validReference(order?.referenceExterne || refFromUrl) || !flowId) return;
  const methodCode = String(order?.methodCode || '').toLowerCase();
  if (!['moneyfusion','nita_transfert','amana_transfert','bank_card','visa','mastercard'].includes(methodCode)) {
    render('Cette ancienne tentative ne contient pas assez d’informations pour être recherchée automatiquement. Consulte Mes paiements dans ton espace MSDN avant toute nouvelle tentative.');
    return;
  }
  recoveryBusy = true;
  const button = document.getElementById('recoverPayment');
  if(button){button.disabled=true;button.textContent='Recherche sécurisée…';}
  try {
    const token = await currentUser.getIdToken();
    const response = await fetch('/fn/payment-recover', {
      method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},
      body:JSON.stringify({methodCode,planId:order?.planId||'',purpose:order?.purpose||'',since:Number(order?.createdAt)||recoveryStartedAt||Date.now()-120000})
    });
    const data = await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.message||'Recherche momentanément indisponible.');
    if(data.found && validReference(data.referenceExterne)){
      stopRecoveryPoll();
      order = {...order,stage:'pending',...data};
      updateOrder(order);
      return;
    }
    order = {...order,stage:'recovering',status:'pending',message:data.message||'Aucune commande retrouvée pour le moment. Ne repaie pas ; réessaie la recherche.'};
    render();
  } catch(error){
    const text = String(error?.message||'');
    const friendly = /failed to fetch|networkerror|load failed/i.test(text)
      ? 'La connexion au serveur est interrompue. La demande reste indéterminée : ne repaie pas. Réessaie la recherche.'
      : (text||'La recherche est momentanément indisponible. Ne repaie pas.');
    order = {...order,stage:'recovering',status:'pending',message:friendly};
    render();
  } finally {
    recoveryBusy = false;
    const currentButton = document.getElementById('recoverPayment');
    if(currentButton){currentButton.disabled=false;currentButton.textContent='↻ Rechercher ma commande';}
  }
}
// Reprise par référence : retrouve côté serveur la commande existante de l'utilisateur connecté et son lien
// de paiement d'origine (aucune nouvelle transaction n'est créée). Sert sur un autre appareil ou après vidage du stockage local.
let referenceRecovered = false;
async function recoverByReference(){
  const reference = String(order?.referenceExterne || refFromUrl || '');
  if (!currentUser || referenceRecovered || !validReference(reference)) return;
  referenceRecovered = true;
  try {
    const token = await currentUser.getIdToken();
    const response = await fetch('/fn/payment-recover', {
      method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},
      body:JSON.stringify({referenceExterne: reference})
    });
    const data = await response.json().catch(()=>({}));
    if (!response.ok || data.found !== true || data.referenceExterne !== reference) return;
    const terminal = ['paid','failed','expired','rejected','refused','cancelled','canceled'].includes(String(order?.status||''));
    order = { ...order, provider: data.provider || order?.provider, methodCode: data.methodCode || order?.methodCode, method: data.method || order?.method, planId: data.planId || order?.planId, planName: data.planName || order?.planName, purpose: data.purpose || order?.purpose, ebookId: data.ebookId || order?.ebookId, payerName: data.payerName || order?.payerName, payerPhone: data.payerPhone || order?.payerPhone, canSwitchPayment: data.canSwitchPayment === true, initiationUnknown: data.initiationUnknown === true, amount: Number(data.amount) || Number(order?.amount) || 0, createdAt: Number(data.createdAt) || order?.createdAt, expiresAt: Number(data.expiresAt) || order?.expiresAt, codeAchat: data.codeAchat || order?.codeAchat || null, referenceTransaction: data.referenceTransaction || order?.referenceTransaction || null };
    if (!terminal && data.redirectUrl && !order.redirectUrl) order.redirectUrl = data.redirectUrl;
    if (!terminal && !order.message && data.message) order.message = data.message;
    try { localStorage.setItem(refKey(reference), JSON.stringify(order)); } catch {}
    render();
  } catch { referenceRecovered = false; }
}
function startRecoveryPoll(){
  if(recoveryPoll || validReference(order?.referenceExterne||refFromUrl) || !flowId) return;
  recoveryStartedAt = Number(order?.createdAt)||Date.now();
  void recoverPaymentOrder();
  recoveryPoll = setInterval(()=>{
    if(!currentUser || document.visibilityState!=='visible' || validReference(order?.referenceExterne||refFromUrl)) return stopRecoveryPoll();
    if(Date.now()-recoveryStartedAt>2*60*1000) return stopRecoveryPoll();
    void recoverPaymentOrder();
  },8000);
}

async function verifyStatus() {
  if (!currentUser || checking) {
    if (!currentUser) render('Connecte-toi au même compte MSDN dans un autre onglet, puis reviens vérifier cette commande.');
    return;
  }
  const reference = String(order?.referenceExterne || refFromUrl || '');
  const provider = String(order?.provider || providerFromUrl || (String(order?.methodCode || '').toLowerCase() === 'moneyfusion' ? 'moneyfusion' : 'komipay')).toLowerCase();
  if (!validReference(reference)) { render('Référence MSDN manquante : ne recommence pas le paiement. Consulte ton historique ou contacte le support.'); return; }
  checking = true;
  render(`Vérification auprès du serveur ${provider === 'moneyfusion' ? 'MoneyFusion' : 'KomiPay'}…`);
  try {
    const token = await currentUser.getIdToken();
    const response = await fetch('/fn/payment-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ referenceExterne: reference })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Vérification momentanément impossible.');
    order = { ...order, provider: data.provider || order?.provider || providerFromUrl, amount: Number(data.amount) || Number(order?.amount) || 0, status: data.status || 'pending', message: data.message || 'Statut mis à jour par le serveur MSDN.', method: data.method || order?.method, methodCode: data.methodCode || order?.methodCode, createdAt: Number(data.createdAt) || Number(order?.createdAt) || Date.now(), expiresAt: Number(data.expiresAt) || Number(order?.expiresAt) || ((Number(data.createdAt) || Number(order?.createdAt) || Date.now()) + 30 * 60 * 1000), moneyfusionSummary: data.moneyfusion || order?.moneyfusionSummary, expectedAmount: data.expectedAmount ?? order?.expectedAmount, receivedAmount: data.receivedAmount ?? order?.receivedAmount, manualReviewRequired: data.status === 'paid' || data.status === 'failed' ? false : (data.manualReviewRequired === true || order?.manualReviewRequired === true), canSwitchPayment: data.canSwitchPayment === true, initiationUnknown: data.initiationUnknown === true || order?.initiationUnknown === true, purpose: data.purpose || order?.purpose, planId: data.planId || order?.planId, ebookId: data.ebookId || order?.ebookId, redirectUrl: data.redirectUrl || order?.redirectUrl || '', threeDsProtocol: data.threeDsProtocol || order?.threeDsProtocol || '', referenceMissing: data.referenceMissing === true, referenceTransaction: data.referenceTransaction || order?.referenceTransaction || '', verificationAvailable: data.verificationAvailable !== false };
    if (data.redirectUrl) order.redirectUrl = data.redirectUrl;
    if (data.referenceMissing === true || ['paid','failed','expired','rejected','refused','cancelled','canceled'].includes(String(data.status||''))) { if(data.status !== 'pending') order.redirectUrl = ''; stopTrackingPoll(); }
    try { localStorage.setItem(refKey(reference), JSON.stringify(order)); if (flowId) localStorage.setItem(flowKey(flowId), JSON.stringify(order)); } catch {}
    render();
  } catch (error) {
    const raw = String(error?.message || '');
    render(/failed to fetch|networkerror|load failed/i.test(raw) ? 'Connexion interrompue pendant la vérification. Le statut n’est pas déclaré en échec : réessaie dans un instant, sans repayer.' : (raw || 'Impossible de vérifier pour le moment. Réessaie dans un instant.'));
  } finally {
    checking = false;
  }
}

function acceptStoredOrder() {
  const stored = readOrder();
  if (stored) updateOrder(stored);
  else if (validReference(refFromUrl)) {
    order = { referenceExterne: refFromUrl, provider: providerFromUrl || 'komipay', status: 'pending', method: providerFromUrl === 'moneyfusion' ? 'MoneyFusion' : 'KomiPay', methodCode: '', message: '' };
    render();
  } else {
    order = { stage: 'preparing', status: 'pending', method: 'Mobile Money' };
    render();
    clearTimeout(preparingTimer);
    preparingTimer = setTimeout(() => {
      if (!order?.referenceExterne) {
        order = { ...order, stage: 'recovering', status: 'pending', message: 'Aucune réponse n’a encore été reçue. MSDN recherche la commande côté serveur. Ne repaie pas.' };
        render();
        void recoverPaymentOrder();
      }
    }, 35000);
  }
}

let app;
try {
  app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  setPersistence(auth, browserLocalPersistence).catch(() => {});
  onAuthStateChanged(auth, user => {
    currentUser = user;
    if (user) void loadAvailablePaymentMethods();
    if (user && validReference(order?.referenceExterne || refFromUrl)) { void recoverByReference(); }
    if (user && order?.referenceExterne && !autoChecked) { autoChecked = true; verifyStatus(); startTrackingPoll(); }
    else if (user && flowId && !validReference(order?.referenceExterne)) { startRecoveryPoll(); }
  });
} catch (error) {
  console.error('MSDN payment page Firebase initialization failed', error?.code || error?.message || 'unknown');
}

window.addEventListener('storage', event => {
  if (!event.key) return;
  if ((flowId && [flowKey(flowId), legacyFlowKey(flowId)].includes(event.key)) || (validReference(refFromUrl) && [refKey(refFromUrl), legacyRefKey(refFromUrl)].includes(event.key))) {
    acceptStoredOrder();
  }
});
window.addEventListener('focus', () => {
  if (currentUser && order?.referenceExterne && !checking) verifyStatus();
  else if (currentUser && flowId && !validReference(order?.referenceExterne)) void recoverPaymentOrder();
});
acceptStoredOrder();
