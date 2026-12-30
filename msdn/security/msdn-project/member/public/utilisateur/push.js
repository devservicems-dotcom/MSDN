// Notifications du téléphone (Membre) : demande d'autorisation au clic, abonnement, enregistrement serveur.
// La clé publique vient du serveur. Aucune clé privée côté navigateur.
function b64ToUint8(base64) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
function sameApplicationKey(subscription, expected, publicKeyText) {
  try {
    const actual = subscription?.options?.applicationServerKey;
    if (!actual) {
      // Certains navigateurs n'exposent pas applicationServerKey : on s'appuie
      // alors sur la dernière clé confirmée localement après l'enregistrement.
      return localStorage.getItem("msdn_vapid_public_key") === publicKeyText;
    }
    const a = Array.from(new Uint8Array(actual));
    const b = Array.from(expected);
    return a.length === b.length && a.every((value, index) => value === b[index]);
  } catch { return false; }
}
let currentGetToken = null;

async function subscribeNow() {
  // Appelé directement depuis le clic : Chrome exige le geste de l'utilisateur pour afficher la demande.
  const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (perm !== "granted") return "refused";
  await navigator.serviceWorker.register("/utilisateur/sw.js", { scope: "/utilisateur/" });
  const reg = await navigator.serviceWorker.ready;
  const cfg = await fetch("/fn/push-config", { cache: "no-store" }).then(r => r.json()).catch(() => ({}));
  if (!cfg.publicKey) return "not_configured";
  const applicationServerKey = b64ToUint8(cfg.publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameApplicationKey(sub, applicationServerKey, cfg.publicKey)) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  const token = currentGetToken ? await currentGetToken() : "";
  if (!token) return "error";
  const res = await fetch("/fn/push-subscribe", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ subscription: sub.toJSON() })
  });
  const saved = await res.json().catch(() => ({}));
  if (!res.ok || saved.ok === false) return "error";
  try { localStorage.setItem("msdn_vapid_public_key", cfg.publicKey); } catch {}
  return "enabled";
}

function ensureStyle() {
  if (document.getElementById("msdn-push-style")) return;
  const style = document.createElement("style");
  style.id = "msdn-push-style";
  style.textContent = ".push-banner{position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:2147483000;display:flex;gap:10px;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:14px;background:#0B1F44;color:#FFFFFF;box-shadow:0 10px 30px rgba(11,31,68,.25);font-size:14px;line-height:1.4;font-family:inherit}" +
    ".push-banner>span:first-child{flex:1}.push-banner .push-actions{display:flex;gap:8px;flex-shrink:0}" +
    ".push-banner button{border:0;border-radius:10px;padding:8px 12px;font-weight:700;cursor:pointer;font-size:14px;font-family:inherit}" +
    ".push-banner .push-yes{background:#155EEF;color:#FFFFFF}.push-banner .push-yes:disabled{opacity:.6;cursor:default}" +
    ".push-banner .push-close{background:transparent;color:#FFFFFF}";
  document.head.appendChild(style);
}

function showBanner(permission = "default") {
  if (document.getElementById("pushBanner")) return;
  try { if (Number(localStorage.getItem("msdnPushBannerHiddenUntil") || 0) > Date.now()) return; } catch (_) {}
  ensureStyle();
  const blocked = permission === "denied";
  const b = document.createElement("div");
  b.id = "pushBanner";
  b.className = "push-banner";
  b.setAttribute("role", "dialog");
  const text = document.createElement("span");
  text.textContent = blocked
    ? "🔔 Notifications bloquées dans Chrome. Ouvre ⋮ → Paramètres → Paramètres des sites → Notifications, autorise ce site, puis recharge MSDN."
    : "🔔 Active les alertes : messages, tâches et paiements.";
  const actions = document.createElement("span");
  actions.className = "push-actions";
  const yes = document.createElement("button");
  yes.type = "button";
  yes.className = "push-yes";
  yes.textContent = permission === "granted" ? "Synchroniser" : (blocked ? "Réessayer" : "Activer");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "push-close";
  close.setAttribute("aria-label", "Fermer");
  close.textContent = "✕";
  actions.append(yes, close);
  b.append(text, actions);
  document.body.appendChild(b);

  close.onclick = () => { try { localStorage.setItem("msdnPushBannerHiddenUntil", String(Date.now() + 7 * 864e5)); } catch (_) {} b.remove(); };
  yes.onclick = async () => {
    if (Notification.permission === "denied") {
      text.textContent = "Autorise d’abord les notifications de ce site dans les paramètres Chrome, puis recharge MSDN.";
      return;
    }
    yes.disabled = true;
    yes.textContent = "…";
    let result = "error";
    try { result = await subscribeNow(); } catch (e) { console.warn("Notifications :", e); }
    const messages = {
      enabled: "Notifications activées ✓",
      refused: "Notifications refusées. Tu peux les autoriser dans les réglages de Chrome.",
      not_configured: "Notifications du téléphone bientôt disponibles.",
      error: "Activation impossible pour le moment. Réessaie dans un instant."
    };
    text.textContent = messages[result] || messages.error;
    if (result === "enabled") { setTimeout(() => b.remove(), 2500); return; }
    yes.disabled = false;
    yes.textContent = Notification.permission === "denied" ? "Réessayer" : (Notification.permission === "granted" ? "Synchroniser" : "Activer");
  };
}

// Appelé par app.js dès qu'un membre est connecté.
export async function init(getToken) {
  currentGetToken = getToken;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
  if (Notification.permission === "granted") {
    try {
      const result = await subscribeNow();
      if (result === "enabled") { document.getElementById("pushBanner")?.remove(); return; }
      showBanner("granted");
    } catch (error) {
      console.warn("Synchronisation Push membre :", error?.name || "Error");
      showBanner("granted");
    }
    return;
  }
  if (Notification.permission === "default" || Notification.permission === "denied") showBanner(Notification.permission);
}

async function activate(getToken) {
  if (typeof getToken === "function") currentGetToken = getToken;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return subscribeNow();
}
window.msdnPush = { init, activate };
