// Appareils de confiance — interface Membres (module autonome, chargé par app.js).
// Tant que le serveur renvoie enforce=false, ce module n'affiche strictement rien.
// Secret d'appareil stocké dans IndexedDB (jamais localStorage). Textes dynamiques insérés via textContent.

export const API = "/fn/device-trust";
const DB_NAME = "msdn-device-trust";
const STORE = "kv";
const CODE_LENGTH = 6;
const RESEND_SECONDS = 60;
const CODE_SECONDS = 300;

// ---------- Fonctions pures (testées en Node) ----------
export function formatCountdown(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
export function normalizeCode(value) {
  return String(value || "").replace(/\D/g, "").slice(0, CODE_LENGTH);
}
export function isCompleteCode(value) {
  return new RegExp(`^\\d{${CODE_LENGTH}}$`).test(String(value || ""));
}
export function normalizeRecovery(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z2-9]/g, "");
}
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
export function recoveryFileText(codes, { account = "", generatedAt = new Date() } = {}) {
  const date = new Date(generatedAt).toLocaleString("fr-FR", { timeZone: "UTC" }) + " UTC";
  const lines = [
    "MS DIGITAL NETWORK — Codes de récupération",
    `Compte : ${account || "—"}`,
    `Généré le : ${date}`,
    "",
    "Chaque code ne fonctionne qu'une seule fois.",
    "Conserve ce fichier hors ligne, dans un lieu sûr. Ne le partage avec personne.",
    "Si tu en génères de nouveaux, les anciens cessent immédiatement de fonctionner.",
    "",
    ...codes.map((c, i) => `${String(i + 1).padStart(2, "0")}. ${c}`),
    ""
  ];
  return lines.join("\n");
}
export function randomDeviceId() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

// ---------- Client HTTP (fetch injectable pour les tests) ----------
export function createClient({ getToken, fetchImpl = globalThis.fetch }) {
  async function call(path, { method = "GET", body, device } = {}) {
    const headers = { authorization: `Bearer ${await getToken()}`, "content-type": "application/json" };
    if (device?.deviceId) headers["x-msdn-device-id"] = device.deviceId;
    if (device?.deviceSecret) headers["x-msdn-device-secret"] = device.deviceSecret;
    let res;
    try {
      res = await fetchImpl(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store", credentials: "same-origin" });
    } catch {
      return { ok: false, status: 0, code: "NETWORK", message: "Connexion impossible. Vérifie ton réseau et réessaie." };
    }
    const data = await res.json().catch(() => ({ ok: false, code: "BAD_RESPONSE", message: "Réponse inattendue du serveur." }));
    return { status: res.status, ...data };
  }
  return {
    status: (device) => call("/status", { device }),
    requestCode: (device, label) => call("/challenge", { method: "POST", body: { deviceId: device.deviceId, label } }),
    verifyCode: (device, code, label) => call("/verify", { method: "POST", body: { deviceId: device.deviceId, code, label }, device }),
    useRecovery: (device, code, label) => call("/recovery/use", { method: "POST", body: { deviceId: device.deviceId, code, label }, device }),
    listDevices: (device) => call("/devices", { device }),
    revokeDevice: (device, targetId) => call("/revoke", { method: "POST", body: { deviceId: targetId }, device }),
    generateRecovery: (device) => call("/recovery/generate", { method: "POST", device })
  };
}

// ---------- Stockage local sécurisé (IndexedDB) ----------
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function kv(op, key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const req = op === "get" ? store.get(key) : store.put(value, key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}
export async function loadDevice() {
  const deviceId = await kv("get", "deviceId");
  if (!deviceId) return { deviceId: null, deviceSecret: null };
  return { deviceId, deviceSecret: (await kv("get", `secret:${deviceId}`)) || null };
}
export async function ensureDeviceId() {
  const current = await kv("get", "deviceId");
  if (current) return current;
  const id = randomDeviceId();
  await kv("put", "deviceId", id);
  return id;
}
export async function saveDeviceSecret(deviceId, deviceSecret) {
  await kv("put", `secret:${deviceId}`, deviceSecret);
}
export function browserLabel() {
  const ua = navigator.userAgent || "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navigateur";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : "Appareil";
  return `${browser} · ${os}`;
}

// ---------- Styles (charte bleu nuit et or) ----------
export function ensureStyles() {
  if (document.getElementById("msdn-device-trust-css")) return;
  const link = document.createElement("link");
  link.id = "msdn-device-trust-css";
  link.rel = "stylesheet";
  link.href = "device-trust.css?v=20261122-devices";
  document.head.appendChild(link);
}

// ---------- Écran de vérification (overlay bloquant, uniquement si enforce=true) ----------
export async function guardDeviceTrust({ getToken }) {
  const client = createClient({ getToken });
  const device = await loadDevice();
  const status = await client.status(device);
  if (!status.ok || !status.enforce || status.trusted) return { shown: false };
  ensureStyles();
  showVerification({ client, deviceId: device.deviceId || (await ensureDeviceId()) });
  return { shown: true };
}

function overlay(html) {
  const root = document.createElement("div");
  root.className = "dt-backdrop";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.innerHTML = `<section class="dt-sheet">${html}</section>`;
  document.body.appendChild(root);
  return root;
}

function showVerification({ client, deviceId }) {
  const root = overlay(`
    <div class="dt-eyebrow">MS DIGITAL NETWORK</div>
    <h2>Confirme ce nouvel appareil</h2>
    <p class="dt-muted">Pour protéger ton compte, nous vérifions les nouveaux appareils. Nous t'envoyons un code à 6 chiffres par e-mail.</p>
    <button type="button" class="dt-btn dt-primary" data-act="send">Envoyer le code</button>
    <div data-step="code" hidden>
      <label class="dt-label" for="dtCode">Code reçu par e-mail</label>
      <input id="dtCode" class="dt-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000">
      <p class="dt-muted" aria-live="polite">Expire dans <b data-countdown>5:00</b></p>
      <button type="button" class="dt-btn dt-primary" data-act="verify">Valider</button>
      <button type="button" class="dt-btn dt-ghost" data-act="resend" disabled>Renvoyer le code</button>
    </div>
    <details class="dt-recovery"><summary>Je n'ai plus accès à mes e-mails</summary>
      <label class="dt-label" for="dtRecovery">Code de récupération</label>
      <input id="dtRecovery" class="dt-code dt-code-wide" autocomplete="off" placeholder="XXXX-XXXX">
      <button type="button" class="dt-btn dt-primary" data-act="recover">Utiliser ce code</button>
    </details>
    <p class="dt-error" role="alert" data-error></p>`);
  const $ = (sel) => root.querySelector(sel);
  const say = (msg) => { $("[data-error]").textContent = msg || ""; };
  let timer = null;
  const countdown = (seconds, el, onEnd) => {
    clearInterval(timer); let left = seconds; el.textContent = formatCountdown(left);
    timer = setInterval(() => { left -= 1; el.textContent = formatCountdown(left); if (left <= 0) { clearInterval(timer); onEnd?.(); } }, 1000);
  };
  const finish = (data) => {
    clearInterval(timer);
    if (data.deviceSecret) saveDeviceSecret(deviceId, data.deviceSecret);
    root.remove();
    window.location.reload();
  };
  const send = async () => {
    say("");
    const r = await client.requestCode({ deviceId }, browserLabel());
    if (!r.ok) { say(r.message); if (r.retryAfterMs) startResend(Math.ceil(r.retryAfterMs / 1000)); return; }
    $("[data-step='code']").hidden = false;
    $("#dtCode").focus();
    countdown(CODE_SECONDS, $("[data-countdown]"));
    startResend(RESEND_SECONDS);
  };
  const startResend = (seconds) => {
    const btn = $("[data-act='resend']"); btn.disabled = true;
    let left = seconds; btn.textContent = `Renvoyer dans ${left} s`;
    const t = setInterval(() => { left -= 1; if (left <= 0) { clearInterval(t); btn.disabled = false; btn.textContent = "Renvoyer le code"; } else btn.textContent = `Renvoyer dans ${left} s`; }, 1000);
  };
  const verify = async () => {
    say("");
    const code = $("#dtCode").value;
    if (!isCompleteCode(code)) return say("Saisis les 6 chiffres du code.");
    const r = await client.verifyCode({ deviceId }, code, browserLabel());
    if (!r.ok) return say(r.message);
    finish(r);
  };
  const recover = async () => {
    say("");
    const code = normalizeRecovery($("#dtRecovery").value);
    if (code.length !== 8) return say("Le code de récupération comporte 8 caractères.");
    const r = await client.useRecovery({ deviceId }, $("#dtRecovery").value, browserLabel());
    if (!r.ok) return say(r.message);
    finish(r);
  };
  root.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "send" || act === "resend") send();
    if (act === "verify") verify();
    if (act === "recover") recover();
  });
  $("#dtCode").addEventListener("input", (e) => { e.target.value = normalizeCode(e.target.value); if (e.target.value.length === CODE_LENGTH) verify(); });
}

// ---------- Panneau de gestion dans Paramètres (lecture seule sans appareil de confiance) ----------
export async function mountDeviceTrustPanel({ getToken }) {
  const host = document.getElementById("deviceTrustPanel");
  if (!host) return;
  ensureStyles();
  const client = createClient({ getToken });
  const device = await loadDevice();
  // Sans appareil de confiance (ou drapeau éteint côté serveur) : panneau vide, rien n'est affiché au membre.
  const st = await client.status(device);
  if (!st.ok || !st.trusted) { host.innerHTML = ""; return; }
  const r = await client.listDevices(device);
  if (!r.ok) { host.innerHTML = `<div class="dt-card"><h3>Appareils de confiance</h3><p class="dt-muted">${escapeHtml(r.message || "Indisponible pour le moment.")}</p></div>`; return; }
  const fmt = (ts) => (ts ? new Date(ts).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—");
  host.innerHTML = `<div class="dt-card">
    <h3>Appareils de confiance</h3>
    <p class="dt-muted">Un appareil inutilisé pendant 30 jours doit être vérifié à nouveau. Tu peux révoquer un appareil à tout moment.</p>
    <ul class="dt-list">${r.devices.map(d => `<li class="dt-row">
      <div><b>${escapeHtml(d.label)}</b>${d.current ? ' <span class="dt-badge">Cet appareil</span>' : ""}${d.active ? "" : ' <span class="dt-badge dt-off">Inactif</span>'}
      <div class="dt-muted">Dernière activité : ${fmt(d.lastSeenAt)}</div></div>
      <button type="button" class="dt-btn dt-ghost" data-revoke="${escapeHtml(d.deviceId)}">Révoquer</button></li>`).join("") || '<li class="dt-muted">Aucun appareil enregistré.</li>'}</ul>
    <h4>Codes de récupération</h4>
    <p class="dt-muted">Dix codes à usage unique pour retrouver l'accès si tu perds l'accès à tes appareils et à tes e-mails. La génération remplace les anciens codes.</p>
    <button type="button" class="dt-btn dt-primary" data-recovery>Générer mes codes</button>
    <div data-recovery-out></div>
    <p class="dt-error" role="alert" data-error></p></div>`;
  host.addEventListener("click", async (e) => {
    const revokeId = e.target.closest("[data-revoke]")?.dataset.revoke;
    if (revokeId) {
      const btn = e.target.closest("[data-revoke]");
      if (btn.dataset.armed !== "1") { btn.dataset.armed = "1"; btn.textContent = "Confirmer la révocation"; return; }
      const res = await client.revokeDevice(device, revokeId);
      if (!res.ok) { host.querySelector("[data-error]").textContent = res.message; return; }
      await mountDeviceTrustPanel({ getToken });
      if (res.revokedCurrent) window.location.reload();
    }
    if (e.target.closest("[data-recovery]")) {
      const res = await client.generateRecovery(device);
      const out = host.querySelector("[data-recovery-out]");
      if (!res.ok) { host.querySelector("[data-error]").textContent = res.message; return; }
      out.innerHTML = `<div class="dt-codes">${res.codes.map(c => `<code>${escapeHtml(c)}</code>`).join("")}</div>
        <button type="button" class="dt-btn dt-primary" data-download>Télécharger (.txt)</button>
        <p class="dt-muted">Ces codes ne seront plus jamais affichés. Note-les ou télécharge-les maintenant.</p>`;
      out.querySelector("[data-download]").addEventListener("click", () => {
        const blob = new Blob([recoveryFileText(res.codes, { account: "MS Digital Network" })], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = "MSDN-codes-de-recuperation.txt";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    }
  });
}
