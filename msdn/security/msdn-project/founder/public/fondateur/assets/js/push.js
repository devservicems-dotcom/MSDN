// Notifications du téléphone (Fondateur) : diagnostic explicite, abonnement et enregistrement serveur.
// Les clés privées VAPID ne sont jamais envoyées au navigateur.
let currentGetToken = null;
const PUSH_DISMISS_KEY = 'msdn-founder-push-banner-dismissed-until';
function pushBannerDismissed() { try { return Number(localStorage.getItem(PUSH_DISMISS_KEY) || 0) > Date.now(); } catch { return false; } }
function rememberPushBannerDismissal() { try { localStorage.setItem(PUSH_DISMISS_KEY, String(Date.now() + 7 * 86400000)); } catch {} }

function b64ToUint8(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

function sameApplicationKey(subscription, expected, publicKeyText) {
  try {
    const actual = subscription?.options?.applicationServerKey;
    if (!actual) return localStorage.getItem('msdn_vapid_public_key') === publicKeyText;
    const a = Array.from(new Uint8Array(actual));
    const b = Array.from(expected);
    return a.length === b.length && a.every((value, index) => value === b[index]);
  } catch { return false; }
}

async function readJson(response) {
  return response.json().catch(() => ({}));
}

function browserError(error) {
  if (error?.name === 'NotAllowedError') return 'Chrome a refusé la création de l’abonnement. Autorise les notifications pour ce site, puis réessaie.';
  if (error?.name === 'InvalidStateError') return 'Le service worker n’est pas prêt. Recharge la page puis réessaie.';
  if (error?.name === 'NotSupportedError') return 'Ce navigateur ne prend pas en charge les notifications Push sur cette page.';
  if (error?.name === 'TypeError') return 'Connexion impossible au serveur. Vérifie Internet et réessaie.';
  return String(error?.message || 'Erreur inconnue').slice(0, 300);
}

async function subscribeNow() {
  if (!window.isSecureContext) throw new Error('Les notifications nécessitent une adresse HTTPS sécurisée.');
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw new Error('Ce navigateur ne prend pas en charge les notifications Push. Utilise une version récente de Chrome.');
  }

  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') return 'refused';

  let registration;
  try {
    await navigator.serviceWorker.register('/fondateur/sw.js', { scope: '/fondateur/' });
    registration = await navigator.serviceWorker.ready;
  } catch (error) {
    throw new Error(`Service worker indisponible : ${browserError(error)}`);
  }

  let configResponse;
  try {
    configResponse = await fetch('/fn/push-config', { cache: 'no-store', headers: { Accept: 'application/json' } });
  } catch (error) {
    throw new Error(`Impossible de joindre la configuration Push : ${browserError(error)}`);
  }
  const config = await readJson(configResponse);
  if (!configResponse.ok) {
    throw new Error(config.message || `Configuration Push refusée par le serveur (HTTP ${configResponse.status}).`);
  }
  if (!config.publicKey) throw new Error('La clé publique VAPID manque sur le Worker Fondateur.');

  let applicationServerKey;
  try {
    applicationServerKey = b64ToUint8(config.publicKey);
    if (applicationServerKey.length !== 65 || applicationServerKey[0] !== 4) throw new Error('format');
  } catch {
    throw new Error('La clé publique VAPID est invalide. Regénère une paire VAPID complète et configure-la côté serveur.');
  }

  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameApplicationKey(subscription, applicationServerKey, config.publicKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
    } catch (error) {
      throw new Error(`Création de l’abonnement impossible : ${browserError(error)}`);
    }
  }

  if (typeof currentGetToken !== 'function') throw new Error('La session du fondateur n’est pas prête. Déconnecte-toi puis reconnecte-toi.');
  let token = '';
  try { token = await currentGetToken(); } catch (error) { throw new Error(`Session Firebase invalide : ${browserError(error)}`); }
  if (!token) throw new Error('Session expirée. Reconnecte-toi à Founder Center puis réessaie.');

  let saveResponse;
  try {
    saveResponse = await fetch('/fn/push-subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ subscription: subscription.toJSON() })
    });
  } catch (error) {
    throw new Error(`Enregistrement impossible : ${browserError(error)}`);
  }
  const saved = await readJson(saveResponse);
  if (!saveResponse.ok || saved.ok === false) {
    throw new Error(saved.message || `Le serveur a refusé l’enregistrement (HTTP ${saveResponse.status}).`);
  }

  try { localStorage.setItem('msdn_vapid_public_key', config.publicKey); } catch {}
  return 'enabled';
}

function ensureStyle() {
  if (document.getElementById('push-style')) return;
  const style = document.createElement('style');
  style.id = 'push-style';
  style.textContent = '.push-banner{position:fixed;left:50%;right:auto;bottom:calc(14px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:70;display:flex;gap:12px;align-items:center;justify-content:space-between;width:min(560px,calc(100vw - 28px));max-height:min(24dvh,170px);overflow:auto;padding:14px 16px;border:1px solid #0B1F44;border-radius:16px;background:#0B1F44;color:#F1F5FC;box-shadow:0 12px 34px rgba(11,31,68,.3);font-size:14px;line-height:1.5;overflow-wrap:anywhere}.push-banner .push-message{flex:1;min-width:0}.push-banner .push-actions{display:flex;gap:8px;flex:0 0 auto;align-items:center}.push-banner button{min-height:44px;border:0;border-radius:11px;padding:9px 13px;font:inherit;font-weight:700;cursor:pointer;touch-action:manipulation}.push-banner .push-yes{background:#155EEF;color:#FFFFFF}.push-banner .push-yes:disabled{opacity:.6;cursor:default}.push-banner .push-close{background:transparent;color:#FFFFFF;font-size:20px}.push-banner button:focus-visible{outline:3px solid #B9D4F8;outline-offset:2px}@media(max-width:560px){.push-banner{width:calc(100vw - 24px);max-height:22dvh;padding:10px 11px;gap:8px;font-size:12px}.push-banner .push-actions{gap:4px}.push-banner button{min-height:42px;padding:8px 10px}.push-banner .push-yes{white-space:nowrap}}@media(prefers-reduced-motion:reduce){.push-banner{scroll-behavior:auto}}';
  document.head.appendChild(style);
}

function showBanner(permission = 'default', initialMessage = '') {
  if (document.getElementById('pushBanner') || pushBannerDismissed()) return;
  ensureStyle();
  const blocked = permission === 'denied';
  const banner = document.createElement('div');
  banner.id = 'pushBanner';
  banner.className = 'push-banner';
  banner.setAttribute('role', 'status');

  const message = document.createElement('span');
  message.className = 'push-message';
  message.textContent = initialMessage || (blocked
    ? '🔔 Notifications bloquées dans Chrome. Ouvre ⋮ → Paramètres → Paramètres des sites → Notifications et autorise ce site.'
    : '🔔 Reçois les alertes Fondateur sur ton téléphone, même lorsque l’application est fermée.');

  const actions = document.createElement('span');
  actions.className = 'push-actions';
  const activate = document.createElement('button');
  activate.type = 'button';
  activate.className = 'push-yes';
  activate.textContent = permission === 'granted' ? 'Synchroniser' : (blocked ? 'Réessayer' : 'Activer');
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'push-close';
  close.setAttribute('aria-label', 'Fermer');
  close.textContent = '✕';
  actions.append(activate, close);
  banner.append(message, actions);
  document.body.appendChild(banner);

  close.onclick = () => { rememberPushBannerDismissal(); banner.remove(); };
  activate.onclick = async () => {
    if (Notification.permission === 'denied') {
      message.textContent = 'Autorise d’abord les notifications de ce site dans les paramètres Chrome, puis recharge MSDN.';
      return;
    }
    activate.disabled = true;
    activate.textContent = '…';
    try {
      const result = await subscribeNow();
      if (result === 'enabled') {
        message.textContent = 'Notifications activées ✓';
        setTimeout(() => banner.remove(), 2500);
        return;
      }
      message.textContent = result === 'refused'
        ? 'Notifications refusées. Autorise-les dans les paramètres de Chrome puis réessaie.'
        : 'Le navigateur n’a pas accordé l’autorisation de notification.';
    } catch (error) {
      message.textContent = `Activation impossible : ${browserError(error)}`;
      console.error('MSDN Push activation:', error?.name || 'Error');
    } finally {
      activate.disabled = false;
      activate.textContent = Notification.permission === 'denied' ? 'Réessayer' : (Notification.permission === 'granted' ? 'Synchroniser' : 'Activer');
    }
  };
}

// Appelé par app.js dès qu'un fondateur est connecté et autorisé.
export async function init(getToken) {
  currentGetToken = getToken;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      const result = await subscribeNow();
      if (result === 'enabled') { document.getElementById('pushBanner')?.remove(); return; }
      showBanner('granted', 'Les notifications sont autorisées, mais la synchronisation MSDN doit être terminée. Appuie sur « Synchroniser ».');
    } catch (error) {
      console.warn('Synchronisation Push Fondateur :', error?.name || 'Error');
      showBanner('granted', 'Les notifications sont autorisées, mais cet appareil n’est pas encore synchronisé avec MSDN. Appuie sur « Synchroniser ».');
    }
    return;
  }
  if (Notification.permission === 'default' || Notification.permission === 'denied') showBanner(Notification.permission);
}
