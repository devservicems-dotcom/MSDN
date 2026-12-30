// Diffusion intégrée MS Live (Agora Web SDK NG). Le jeton vient toujours du serveur (live-token).
// Module chargé par utilisateur/index.html et appelé depuis app.js. Les essais navigateur réels restent nécessaires avant mise en production.
const SDK_URL = "https://download.agora.io/sdk/release/AgoraRTC_N-4.22.2.js";
let sdkPromise = null;

function loadSdk() {
  if (window.AgoraRTC) return Promise.resolve(window.AgoraRTC);
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      // Balise simple, comme dans la documentation officielle Agora (sans attribut CORS : évite un blocage).
      s.src = SDK_URL; s.async = true;
      s.onload = () => (window.AgoraRTC ? resolve(window.AgoraRTC) : reject(new Error("SDK Agora indisponible")));
      s.onerror = () => { sdkPromise = null; reject(new Error("Impossible de charger le SDK vidéo (vérifie la connexion ou désactive le bloqueur de scripts).")); };
      document.head.appendChild(s);
    });
  }
  return sdkPromise;
}



// Diagnostic sans donnée personnelle : état de la permission et nombre de périphériques détectés.
async function mediaDiagnostic() {
  const parts = [];
  try {
    if (navigator.permissions && navigator.permissions.query) {
      for (const name of ["camera", "microphone"]) {
        try { const st = await navigator.permissions.query({ name }); parts.push(name + " : " + st.state); }
        catch { parts.push(name + " : état inconnu"); }
      }
    }
  } catch {}
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    parts.push("caméras détectées : " + devices.filter(d => d.kind === "videoinput").length);
    parts.push("micros détectés : " + devices.filter(d => d.kind === "audioinput").length);
  } catch { parts.push("périphériques : indisponibles"); }
  parts.push("contexte sécurisé : " + (window.isSecureContext ? "oui" : "non"));
  return "[Diagnostic — " + parts.join(" ; ") + "]";
}

// Traduit les erreurs d'accès à la caméra ou au micro en consigne claire pour le membre.
function explainMediaError(err) {
  const text = String((err && (err.code || err.name || err.message)) || "");
  if (/PERMISSION_DENIED|NotAllowed/i.test(text)) {
    return "Accès à la caméra ou au micro refusé. Autorise-les pour ce site : Chrome ⋮ → Paramètres → Paramètres des sites → Caméra et Micro → autorise le site, puis réessaie.";
  }
  if (/NOT_READABLE|NotReadable|TRACK_START_FAILURE/i.test(text)) {
    return "La caméra ou le micro est utilisé par une autre application. Ferme-la et réessaie.";
  }
  if (/NOT_FOUND|NotFound|DEVICE_NOT_FOUND/i.test(text)) {
    return "Aucune caméra ou aucun micro détecté sur cet appareil.";
  }
  return "Impossible d'activer la caméra ou le micro (" + text + ").";
}

// role : "host" (diffuse) ou "viewer" (regarde). videoEl : élément où afficher la vidéo.
export async function joinMsLive({ liveId, role, idToken, videoEl, audioOnly = false }) {
  // Hôte : caméra et micro demandés d'abord, pendant que le clic de l'utilisateur est encore valide.
  let localTracks = null;
  if (role === "host") {
    const AgoraRTCEarly = await loadSdk();
    try {
      localTracks = audioOnly ? [await AgoraRTCEarly.createMicrophoneAudioTrack()] : await AgoraRTCEarly.createMicrophoneAndCameraTracks(undefined, { encoderConfig: "360p" }); // invité : micro seul ; hôte : 360p
    } catch (err) {
      const diag = await mediaDiagnostic();
      throw new Error(explainMediaError(err) + " " + diag);
    }
  }

  const res = await fetch("/fn/live-token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + idToken },
    body: JSON.stringify({ liveId, role })
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 503 && data.code === "AGORA_NON_CONFIGURE") return { status: "non_configure" };
  if (!res.ok || !data.token) throw new Error(data.message || "Jeton de live indisponible.");

  const AgoraRTC = await loadSdk();
  const client = AgoraRTC.createClient({ mode: "live", codec: "vp8" });
  client.setClientRole(role === "host" ? "host" : "audience");

  if (role !== "host") {
    client.on("user-published", async (user, mediaType) => {
      try { client.setStreamFallbackOption(user.uid, 1); } catch {} // 1 = flux basse qualité sur mauvais réseau (doc Agora)
      await client.subscribe(user, mediaType);
      if (mediaType === "video" && videoEl) user.videoTrack.play(videoEl);
      if (mediaType === "audio") user.audioTrack.play();
    });
  }

  if (role === "host") {
    try { await client.enableDualStream(); } catch (e) { console.warn("Double flux non disponible sur cet appareil", e && e.code); }
  }

  await client.join(data.appId, data.channel, data.token, data.uid);

  if (role === "host") {
    await client.publish(localTracks);
    if (videoEl && localTracks[1]) localTracks[1].play(videoEl);
  }

  return {
    status: "joined",
    track: localTracks ? localTracks[0] : null,
    async leave() {
      if (localTracks) { localTracks.forEach(t => { t.stop(); t.close(); }); }
      await client.leave();
    }
  };
}


// ---- Invitation sur scène : 1 place, conditions acceptées, décision de l'hôte ----
let guestsOff = null, guestSession = null, guestState = {};
export function mountGuests(opts) {
  const box = document.getElementById("agGuests");
  if (!box) return;
  const { ref, onValue, set, db } = opts.api;
  if (guestsOff) { guestsOff(); guestsOff = null; }
  guestsOff = onValue(ref(db, "liveGuests/" + opts.liveId), snap => {
    const all = snap.val() || {};
    guestState = all;
    renderGuests(box, opts, all, set, ref, db);
  });
}
function renderGuests(box, opts, all, set, ref, db) {
  const mine = all[opts.uid] || null;
  const accepted = Object.values(all).filter(g => g && g.status === "accepted");
  const pending = Object.entries(all).filter(([, g]) => g && g.status === "requested");
  if (opts.isHost) {
    const rows = pending.map(([uid, g]) => `<div class="ag-req"><b>${esc(g.name || "Membre")}</b><button type="button" data-accept="${uid}">Accepter</button><button type="button" data-refuse="${uid}">Refuser</button></div>`).join("");
    const guest = accepted[0];
    box.innerHTML = `<div class="ag-guest-box"><p class="ag-note">Places d'invité : ${accepted.length}/1</p>${guest ? `<div class="ag-req"><b>${esc(guest.name || "Invité")} est sur scène</b><button type="button" data-remove="${guest.uid}">Retirer</button></div>` : ""}${rows || (guest ? "" : "<p class=\"ag-note\">Aucune demande pour le moment.</p>")}</div>`;
    box.querySelectorAll("[data-accept]").forEach(b => b.onclick = async () => {
      if (accepted.length >= 1) return setStatus("La place d’invité est déjà prise.");
      await set(ref(db, "liveGuests/" + opts.liveId + "/" + b.dataset.accept + "/status"), "accepted");
    });
    box.querySelectorAll("[data-refuse]").forEach(b => b.onclick = () => set(ref(db, "liveGuests/" + opts.liveId + "/" + b.dataset.refuse + "/status"), "refused"));
    box.querySelectorAll("[data-remove]").forEach(b => b.onclick = () => set(ref(db, "liveGuests/" + opts.liveId + "/" + b.dataset.remove + "/status"), "removed"));
    return;
  }
  // Spectateur / invité
  if (mine && mine.status === "accepted") {
    box.innerHTML = `<div class="ag-guest-box"><b>Tu es sur scène.</b><button type="button" id="agMic">🎤 Couper mon micro</button><button type="button" id="agLeaveStage">Quitter la scène</button></div>`;
    if (!guestSession) becomeGuest(opts);
    document.getElementById("agLeaveStage").onclick = async () => { await leaveGuest(); await set(ref(db, "liveGuests/" + opts.liveId + "/" + opts.uid + "/status"), "left"); };
    document.getElementById("agMic").onclick = async () => { if (guestSession) { const on = guestSession.muted = !guestSession.muted; guestSession.track && guestSession.track.setEnabled(!on); document.getElementById("agMic").textContent = on ? "🎤 Réactiver mon micro" : "🎤 Couper mon micro"; } };
    return;
  }
  if (mine && mine.status === "removed") { leaveGuest(); box.innerHTML = `<p class="ag-note">L'hôte t'a retiré de la scène.</p>`; return; }
  if (mine && mine.status === "requested") { box.innerHTML = `<p class="ag-note">Ta demande est envoyée. L'hôte va la traiter.</p>`; return; }
  if (mine && mine.status === "refused") { box.innerHTML = `<p class="ag-note">Ta demande n'a pas été retenue cette fois.</p>`; }
  box.insertAdjacentHTML("beforeend", `<div class="ag-guest-box"><button type="button" id="agAsk">✋ Demander à monter sur scène</button></div>`);
  const ask = document.getElementById("agAsk");
  if (ask) ask.onclick = () => askStage(opts, set, ref, db);
}
function askStage(opts, set, ref, db) {
  const sheet = document.getElementById("agSheet");
  if (!sheet) return;
  sheet.hidden = false;
  sheet.innerHTML = `<div class="ag-sheet-box"><div class="ag-sheet-head"><b>Monter sur scène</b><button type="button" id="agAskClose" aria-label="Fermer">✕</button></div><p class="ag-note">Une seule place d'invité par direct. Ton micro sera diffusé pendant ta présence.</p><label class="ag-terms"><input type="checkbox" id="agTerms"> J'accepte les règles de la plateforme MS Digital Network (comportement respectueux, pas de contenu interdit, pas de promesse de gains garantis).</label><button type="button" id="agAskSend" class="ag-send">Envoyer la demande</button><p class="ag-sheet-msg" id="agSheetMsg"></p></div>`;
  document.getElementById("agAskClose").onclick = () => { sheet.hidden = true; };
  document.getElementById("agAskSend").onclick = async () => {
    const msg = document.getElementById("agSheetMsg");
    if (!document.getElementById("agTerms").checked) { msg.textContent = "Coche les règles pour continuer."; return; }
    try {
      await set(ref(db, "liveGuests/" + opts.liveId + "/" + opts.uid), { uid: opts.uid, name: String(opts.name || "Membre").slice(0, 60), status: "requested", termsAccepted: true, createdAt: Date.now() });
      sheet.hidden = true;
    } catch (e) { msg.textContent = "Demande refusée : un Pass actif est nécessaire."; }
  };
}
async function becomeGuest(opts) {
  const j = document.getElementById("agJoin"); if (j) j.hidden = true;
  try {
    if (session) { await session.handle.leave(); session = null; }
    const token = await opts.getToken();
    const r = await joinMsLive({ liveId: opts.liveId, role: "host", idToken: token, videoEl: null, audioOnly: true });
    if (r.status === "joined") guestSession = { handle: r, muted: false, track: r.track || null };
  } catch (e) { setStatus(String(e && e.message || "Impossible de monter sur scène.")); }
}
async function leaveGuest() {
  if (guestSession) { try { await guestSession.handle.leave(); } catch {} guestSession = null; }
  const j = document.getElementById("agJoin");
  if (j) { j.hidden = false; j.disabled = false; j.textContent = "▶ Rejoindre le direct"; }
}

// ---- Salle de live « façon TikTok » (mobile, plein écran vertical) ----
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let session = null; // { liveId, handle }

function html(l, own) {
  const title = esc(l.title || "Live"), host = esc(l.hostName || "Membre"), initial = esc(String(l.hostName || "M").charAt(0).toUpperCase());
  return `<div class="ag-room">
    <div class="ag-stage" id="agStage">
      <div id="agVideo" class="ag-video"></div>
      <div class="ag-status" id="agStatus">Connexion au direct…</div>
      <header class="ag-head">
        <button class="ag-back" id="liveBack" type="button" aria-label="Retour">←</button>
        <div class="ag-host"><i>${initial}</i><div><b>${host}</b><small>${title}${own ? " · Toi (hôte)" : ""}</small></div></div>
        <span class="ag-live">LIVE</span>
        <span class="ag-presence" id="agPresence" hidden><i></i><b id="agCount">0</b> en ligne</span>
        <div class="ag-side"><button class="ag-follow" id="agFollow" type="button" hidden>+ Suivre</button><button class="ag-share" id="agShare" type="button" aria-label="Partager le direct">↗</button></div>
        <button class="ag-tools" id="agTools" type="button" hidden aria-label="Outils de l'hôte">⋮</button><button class="ag-leave" id="agLeave" type="button" hidden aria-label="Quitter le direct">✕</button>
      </header>
      ${own ? '<p class="ag-data">⚠️ Diffusion vidéo : environ 3 Mo par minute (≈ 180 Mo par heure) pour toi, et autant par spectateur. Teste en Wi‑Fi si possible.</p>' : ''}
      <div class="ag-react" id="agReact"><button type="button" data-kind="heart" aria-label="Cœur">❤️</button><button type="button" data-kind="fire" aria-label="Feu">🔥</button><button type="button" data-kind="star" aria-label="Étoile">⭐</button></div>
      <div class="ag-guests" id="agGuests"></div>
      <div class="ag-sheet" id="agSheet" hidden></div>
      <div class="ag-bottom">
        <div class="ag-pinned" id="agPinned" hidden></div><div class="ag-chat" id="agChat" aria-live="polite"></div><p class="ag-chat-off" id="agChatOff" hidden>Commentaires désactivés par l’hôte.</p>
        <form class="ag-form" id="agChatForm" autocomplete="off"><input name="text" maxlength="200" placeholder="Ajouter un commentaire…" aria-label="Message"><button type="button" id="agGiftBtn" class="ag-gift-btn" aria-label="Envoyer un cadeau">🎁</button><button type="submit" class="ag-send">Envoyer</button></form>
      </div>
      <div class="ag-actions"><button class="ag-join" id="agJoin" type="button">${own ? "🔴 Démarrer ma diffusion" : "▶ Rejoindre le direct"}</button></div>
    </div>
    <p class="ag-note">Chat en direct. Les cadeaux se paient depuis ton solde MSDN.</p>
  </div>`;
}

function setStatus(text) { const el = document.getElementById("agStatus"); if (el) el.textContent = text; }

async function mount(l, own, getToken, onLeave) {
  document.documentElement.classList.add("msdn-live-open");
  const join = document.getElementById("agJoin"), leave = document.getElementById("agLeave"), video = document.getElementById("agVideo");
  if (!join || !video) return;
  loadSdk().catch(() => {}); // préchargement : le clic ne dépend plus du téléchargement du SDK
  if (session && session.liveId === l.id) { // déjà connecté : ne pas recréer la connexion
    join.hidden = true; if (leave) { leave.hidden = false; leave.onclick = async () => { await session.handle.leave(); session = null; document.documentElement.classList.remove("msdn-live-open"); onLeave && onLeave(); }; }
    return;
  }
  join.onclick = async () => {
    join.disabled = true; setStatus("Connexion…");
    try {
      const token = await getToken();
      const r = await joinMsLive({ liveId: l.id, role: own ? "host" : "viewer", idToken: token, videoEl: video });
      if (r.status === "non_configure") { setStatus("Diffusion intégrée en préparation."); join.disabled = false; return; }
      session = { liveId: l.id, handle: r };
      setStatus(own ? "Tu es en direct." : "Connecté au direct.");
      join.hidden = true; if (leave) { leave.hidden = false; leave.onclick = async () => { await r.leave(); session = null; document.documentElement.classList.remove("msdn-live-open"); onLeave && onLeave(); }; }
    } catch (e) {
      setStatus(String(e && e.message || "Connexion impossible pour le moment."));
      join.disabled = false;
    }
  };
}


// ---- Chat du direct (même base que les lives à lien : liveChat/{liveId}) ----
let chatOff = null;
let settingsOff = null;
export function mountChat(opts) {
  const list = document.getElementById("agChat"), form = document.getElementById("agChatForm");
  if (!list || !form) return;
  const { ref, onValue, push, set, db } = opts.api;
  const pinBox = document.getElementById("agPinned"), offBox = document.getElementById("agChatOff"), tools = document.getElementById("agTools");
  let settings = {};
  if (chatOff) { chatOff(); chatOff = null; }
  if (settingsOff) { settingsOff(); settingsOff = null; }
  const renderSettings = () => {
    const off = settings.chatOff === true;
    form.hidden = off; offBox.hidden = !off; list.hidden = off;
    if (pinBox) {
      if (settings.pinned && settings.pinned.text) { pinBox.hidden = false; pinBox.innerHTML = `📌 <b>${esc(settings.pinned.name || "")}</b> ${esc(settings.pinned.text)}${opts.isHost ? ' <button type="button" id="agUnpin" aria-label="Retirer">✕</button>' : ""}`; }
      else { pinBox.hidden = true; pinBox.innerHTML = ""; }
    }
    if (opts.isHost && tools) {
      tools.hidden = false;
      tools.onclick = async () => { try { await set(ref(db, "liveSettings/" + opts.liveId + "/chatOff"), !off); } catch (e) { setStatus("Action refusée."); } };
    }
    const un = document.getElementById("agUnpin");
    if (un) un.onclick = async () => { try { await set(ref(db, "liveSettings/" + opts.liveId + "/pinned"), null); } catch (e) { setStatus("Action refusée."); } };
  };
  settingsOff = onValue(ref(db, "liveSettings/" + opts.liveId), snap => { settings = snap.val() || {}; renderSettings(); });
  chatOff = onValue(ref(db, "liveChat/" + opts.liveId), snap => {
    const msgs = Object.values(snap.val() || {}).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).slice(-30);
    list.innerHTML = msgs.map(m => `<div class="ag-msg${opts.isHost ? " ag-pinnable" : ""}" data-pin-name="${esc(m.name)}" data-pin-text="${esc(m.text)}"><b>${esc(m.name)}</b> ${esc(m.text)}</div>`).join("");
    list.scrollTop = list.scrollHeight;
    if (opts.isHost) list.querySelectorAll(".ag-pinnable").forEach(el => el.onclick = async () => {
      try { await set(ref(db, "liveSettings/" + opts.liveId + "/pinned"), { name: el.dataset.pinName, text: el.dataset.pinText }); } catch (e) { setStatus("Épinglage refusé."); }
    });
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const text = String(form.elements.text.value || "").trim().slice(0, 200);
    if (!text) return;
    form.elements.text.value = "";
    try {
      await set(push(ref(db, "liveChat/" + opts.liveId)), { uid: opts.uid, name: String(opts.name || "Membre").slice(0, 60), text, createdAt: Date.now() });
    } catch (err) {
      setStatus("Message refusé : un Pass actif est nécessaire pour écrire pendant le direct.");
    }
  };
}
// Catalogue des cadeaux : doit rester identique à server/live-gift.js (vérifié par un test).
export const GIFT_CATALOG = {
  rose: { name: "Rose", icon: "🌹", price: 100 },
  coeur: { name: "Cœur", icon: "❤️", price: 200 },
  cafe: { name: "Café", icon: "☕", price: 500 },
  couronne: { name: "Couronne", icon: "👑", price: 1000 },
  fusee: { name: "Fusée", icon: "🚀", price: 5000 },
  lion: { name: "Lion", icon: "🦁", price: 10000 }
};

let reactOff = null;
export function unmountChat() {
  document.documentElement.classList.remove("msdn-live-open");
  if (chatOff) { chatOff(); chatOff = null; }
  if (settingsOff) { settingsOff(); settingsOff = null; }
  if (reactOff) { reactOff(); reactOff = null; }
}
// Réactions : envoi (un par geste, limité côté navigateur) et affichage animé des nouvelles réactions.
export function mountReactions(opts) {
  const bar = document.getElementById("agReact"), stage = document.getElementById("agStage");
  if (!bar || !stage) return;
  const { ref, onValue, push, set, db } = opts.api;
  const started = Date.now(), seen = new Set();
  let lastSent = 0;
  if (reactOff) { reactOff(); reactOff = null; }
  reactOff = onValue(ref(db, "liveReactions/" + opts.liveId), snap => {
    Object.entries(snap.val() || {}).forEach(([id, r]) => {
      if (seen.has(id) || !r || Number(r.createdAt) < started) return;
      seen.add(id);
      spawnHeart(stage, r.kind);
    });
  });
  bar.querySelectorAll("button[data-kind]").forEach(b => b.onclick = async () => {
    if (Date.now() - lastSent < 400) return; // anti-rafale côté navigateur
    lastSent = Date.now();
    try {
      await set(push(ref(db, "liveReactions/" + opts.liveId)), { uid: opts.uid, kind: b.dataset.kind, createdAt: Date.now() });
    } catch (err) {
      setStatus("Réaction refusée : un Pass actif est nécessaire pour réagir pendant le direct.");
    }
  });
}
function spawnHeart(stage, kind) {
  const el = document.createElement("span");
  el.className = "ag-heart";
  el.textContent = { heart: "❤️", fire: "🔥", star: "⭐" }[kind] || "❤️";
  el.style.left = (10 + Math.random() * 75) + "%";
  stage.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function openGiftSheet(liveId, getToken) {
  const sheet = document.getElementById("agSheet");
  if (!sheet) return;
  const rows = Object.entries(GIFT_CATALOG).map(([id, g]) =>
    `<button type="button" class="ag-gift" data-gift="${id}"><span>${g.icon}</span><b>${esc(g.name)}</b><small>${g.price.toLocaleString("fr-FR")} FCFA</small></button>`).join("");
  sheet.innerHTML = `<div class="ag-sheet-box"><div class="ag-sheet-head"><b>Envoyer un cadeau</b><button type="button" id="agSheetClose" aria-label="Fermer">✕</button></div><p class="ag-note">Le cadeau est débité de ton solde MSDN. L'hôte reçoit 70 %.</p><div class="ag-gifts">${rows}</div><p class="ag-sheet-msg" id="agSheetMsg"></p></div>`;
  sheet.hidden = false;
  document.getElementById("agSheetClose").onclick = () => { sheet.hidden = true; };
  sheet.querySelectorAll("[data-gift]").forEach(b => b.onclick = async () => {
    const msg = document.getElementById("agSheetMsg");
    b.disabled = true; msg.textContent = "Envoi…";
    try {
      const token = await getToken();
      const res = await fetch("/fn/live-gift", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ liveId, giftId: b.dataset.gift })
      });
      const data = await res.json().catch(() => ({}));
      msg.textContent = res.ok ? (data.message || "Cadeau envoyé !") : (data.message || "Envoi impossible pour le moment.");
      if (res.ok) setTimeout(() => { sheet.hidden = true; }, 1200);
    } catch (e) {
      msg.textContent = "Connexion impossible. Réessaie.";
    } finally { b.disabled = false; }
  });
}

// Cadeaux : bouton 🎁 + affichage animé des cadeaux reçus pour tout le monde dans le direct.
let giftOff = null;
export function mountGifts(opts) {
  const stage = document.getElementById("agStage"), btn = document.getElementById("agGiftBtn");
  if (!stage || !btn) return;
  const { ref, onValue, db } = opts.api;
  const started = Date.now(), seen = new Set();
  if (giftOff) { giftOff(); giftOff = null; }
  giftOff = onValue(ref(db, "liveGifts/" + opts.liveId), snap => {
    Object.entries(snap.val() || {}).forEach(([id, g]) => {
      if (seen.has(id) || !g || Number(g.createdAt) < started) return;
      seen.add(id);
      spawnGift(stage, g);
    });
  });
  btn.onclick = () => openGiftSheet(opts.liveId, opts.getToken);
}
function spawnGift(stage, g) {
  const cat = GIFT_CATALOG[g.giftId] || { icon: "🎁", name: "Cadeau" };
  const el = document.createElement("div");
  el.className = "ag-gift-pop";
  el.textContent = `${esc(g.fromName || "Membre")} · ${cat.icon} ${cat.name}`;
  stage.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ---- Présence : « N en ligne » (battement toutes les 30 s ; un spectateur est compté 90 s après son dernier signe) ----
let presenceTimer = null, presenceOff = null;
export function mountPresence(opts) {
  const el = document.getElementById("agPresence"), cnt = document.getElementById("agCount");
  if (!el || !cnt) return;
  const { ref, onValue, set, db } = opts.api;
  if (presenceOff) { presenceOff(); presenceOff = null; }
  if (presenceTimer) { clearInterval(presenceTimer); presenceTimer = null; }
  const beat = () => {
    if (!document.getElementById("agPresence")) { clearInterval(presenceTimer); presenceTimer = null; return; } // salle fermée
    set(ref(db, "liveViewers/" + opts.liveId + "/" + opts.uid), { ts: Date.now() }).catch(() => {});
  };
  beat();
  presenceTimer = setInterval(beat, 30000);
  el.hidden = false;
  presenceOff = onValue(ref(db, "liveViewers/" + opts.liveId), snap => {
    const all = snap.val() || {}, cut = Date.now() - 90000;
    cnt.textContent = String(Object.values(all).filter(v => v && Number(v.ts) >= cut).length);
  });
}

// ---- Suivre l'hôte et partager le direct ----
let followOff = null;
export function mountFollow(opts) {
  const btn = document.getElementById("agFollow"), share = document.getElementById("agShare");
  if (!btn || !share) return;
  const { ref, onValue, set, db } = opts.api;
  const url = location.origin + "/utilisateur/";
  const text = "Regarde « " + (opts.title || "ce direct") + " » en direct sur MS Digital Network.";
  share.onclick = async () => {
    if (navigator.share) { try { await navigator.share({ title: "MS Digital Network", text, url }); } catch (e) {} return; }
    window.open("https://wa.me/?text=" + encodeURIComponent(text + " " + url), "_blank", "noopener");
  };
  if (opts.isHost || !opts.hostUid) { btn.hidden = true; return; }
  if (followOff) { followOff(); followOff = null; }
  const path = "follows/" + opts.uid + "/" + opts.hostUid;
  btn.hidden = false;
  followOff = onValue(ref(db, path), snap => {
    const on = snap.val() === true;
    btn.textContent = on ? "✓ Suivi" : "+ Suivre";
    btn.dataset.on = on ? "1" : "0";
    btn.onclick = () => set(ref(db, path), on ? null : true).catch(() => {});
  });
}

window.msdnAgora = { html, mount, mountChat, mountReactions, mountGifts, mountGuests, unmountChat, mountPresence, mountFollow };
