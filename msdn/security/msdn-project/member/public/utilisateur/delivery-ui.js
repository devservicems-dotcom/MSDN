import { GLOBAL_GEOGRAPHY } from './global-geography.js';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateTime = value => value ? new Date(Number(value)).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const money = value => Number.isFinite(Number(value)) ? `${Number(value).toLocaleString('fr-FR')} FCFA` : '—';
const statusLabel = status => ({ pending: 'En vérification', approved: 'Vérifié', rejected: 'Non approuvé', suspended: 'Suspendu', offered: 'Proposition reçue', accepted: 'Acceptée', declined: 'Refusée', picked_up: 'Colis récupéré', in_transit: 'En cours de livraison', transfer_pending: 'Transfert proposé', transferred: 'Transférée', delivered: 'Livrée', cancelled: 'Annulée', new: 'Nouvelle', in_review: 'En examen', awaiting_evidence: 'Preuves attendues', resolved_buyer: 'Décision acheteur', resolved_seller: 'Décision vendeur', closed_no_finding: 'Clôturée' })[status] || String(status || '—');
const DELIVERY_COUNTRIES = GLOBAL_GEOGRAPHY.countries || [];
const DELIVERY_REGIONS = GLOBAL_GEOGRAPHY.regions || {};
const DELIVERY_COUNTRY_BY_NAME = new Map(DELIVERY_COUNTRIES.flatMap(item => [
  [String(item.name || '').normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase(), item],
  [String(item.englishName || '').normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase(), item],
]));
function deliveryLocationFields(prefix, current = {}) {
  const selected = DELIVERY_COUNTRIES.find(item => item.name === (current.country || 'Niger')) || DELIVERY_COUNTRIES.find(item => item.code === 'NE');
  const countryCode = selected?.code || '';
  const regionRows = DELIVERY_REGIONS[countryCode] || [];
  const regionList = `${prefix}-regions`;
  const cityList = `${prefix}-cities`;
  return `<label>Pays<select name="country" data-delivery-country required><option value="">Choisir un pays</option>${DELIVERY_COUNTRIES.map(item => `<option value="${esc(item.name)}" ${item.code === countryCode ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}</select><small class="muted">${DELIVERY_COUNTRIES.length} pays et territoires disponibles.</small></label><label>Région / province / État<input name="region" list="${regionList}" maxlength="100" value="${esc(current.region || '')}" placeholder="Choisir ou saisir la région"><datalist id="${regionList}">${regionRows.map(row => `<option value="${esc(row.name)}"></option>`).join('')}</datalist></label><label>Ville / commune<input name="city" data-global-city list="${cityList}" maxlength="80" value="${esc(current.city || '')}" placeholder="Saisis au moins 2 lettres" required><datalist id="${cityList}"></datalist><small class="muted" data-city-search-state>Suggestions de villes selon le pays choisi ; saisie manuelle possible.</small></label><label>Quartier / secteur exact<input name="zone" maxlength="120" value="${esc(current.zone || '')}" placeholder="Nom exact du quartier ou secteur" required><small class="muted">Le quartier est conservé exactement comme tu le saisis.</small></label>`;
}


export function deliveryPageHtml() {
  return `<div id="deliveryPageRoot" class="delivery-page">
    <section class="panel delivery-hero"><div class="eyebrow">MS DIGITAL NETWORK · LOGISTIQUE</div><h2>📦 MSDN DELIVERY</h2><p class="muted">Acheteurs, vendeurs et livreurs utilisent le même compte MSDN. Le partage GPS reste désactivé tant que le livreur ne l’active pas volontairement.</p><div class="delivery-hero-tags"><span>Un seul compte</span><span>Suivi avec consentement</span><span>Preuves horodatées</span></div></section>
    <div class="panel" id="deliveryLoading" aria-live="polite">Chargement de ton espace livraison…</div>
    <div id="deliveryContent"></div>
    <div id="deliveryEvidencePreview" class="delivery-evidence-preview" hidden role="dialog" aria-modal="true" aria-label="Pièce justificative"><button type="button" class="btn outline" data-evidence-close>Fermer</button><img alt="Pièce justificative de livraison"></div>
  </div>`;
}

export function mountDeliveryPage({ user, notify = () => {}, refresh = () => {} } = {}) {
  const root = document.getElementById('deliveryPageRoot');
  const content = document.getElementById('deliveryContent');
  if (!root || !content || !user) return;
  let state = null;
  let watchId = null;
  let activeWatchMission = '';
  let deliveryCode = {};
  let busy = false;
  let detachObserver = null;
  let refreshTimer = null;
  const uploadedEvidence = new Map();
  const objectUrls = new Set();

  async function call(action, values = {}) {
    if (action === 'apply_courier') { await user.reload(); await user.getIdToken(true); }
    const token = await user.getIdToken();
    const response = await fetch('/fn/delivery', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...values }), cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false) throw new Error(data.message || 'Opération indisponible.');
    return data;
  }

  async function load(showError = true) {
    try {
      state = await call('overview');
      render();
    } catch (error) {
      if (showError) content.innerHTML = `<section class="panel"><h3>Livraison indisponible</h3><p class="muted">${esc(error.message)}</p><button type="button" class="btn outline" data-delivery-reload>Réessayer</button></section>`;
    }
  }

  function locationHtml(mission) {
    const point = mission.tracking?.latest;
    if (!point) return '<p class="muted small">Aucune position reçue pour le moment. Le suivi reste inactif sans autorisation du livreur.</p>';
    const lat = Number(point.lat), lon = Number(point.lon);
    const delta = 0.012;
    const bbox = `${lon - delta}%2C${lat - delta}%2C${lon + delta}%2C${lat + delta}`;
    const mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${encodeURIComponent(lat)}%2C${encodeURIComponent(lon)}`;
    const link = `https://www.openstreetmap.org/?mlat=${encodeURIComponent(lat)}&mlon=${encodeURIComponent(lon)}#map=16/${encodeURIComponent(lat)}/${encodeURIComponent(lon)}`;
    const staleMinutes = Math.max(0, Math.floor((Date.now() - Number(point.updatedAt || 0)) / 60000));
    return `<div class="delivery-location"><b>${mission.tracking?.active && staleMinutes < 2 ? 'Position récemment actualisée' : 'Dernière position connue'}</b><small>${dateTime(point.updatedAt)}${staleMinutes >= 2 ? ` · il y a ${staleMinutes} min` : ''}</small><a href="${link}" target="_blank" rel="noopener noreferrer">Ouvrir la carte ↗</a></div><iframe class="delivery-map" title="Dernière position connue du livreur" src="${mapSrc}" loading="lazy" referrerpolicy="no-referrer" style="width:100%;height:220px;border:0;border-radius:12px;margin-top:8px"></iframe>`;
  }

  function evidenceButtons(ids) {
    return (ids || []).map(id => `<button type="button" class="btn outline btn-small" data-evidence-view="${esc(id)}">Voir la preuve</button>`).join(' ');
  }

  function disputeActions(dispute) {
    const replies = Object.values(dispute.replies || {}).sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
    const evidenceIds = Object.keys(dispute.evidenceIds || {});
    const closed = ['resolved_buyer', 'resolved_seller', 'closed_no_finding'].includes(dispute.status);
    return `<article class="delivery-dispute-thread"><div class="delivery-mission-head"><strong>${esc(({ not_received: 'Colis non reçu', damaged: 'Colis endommagé', wrong_delivery: 'Mauvaise livraison', other: 'Autre problème' })[dispute.reason] || 'Réclamation')}</strong><span class="delivery-status">${esc(statusLabel(dispute.status))}</span></div><p>${esc(dispute.details || '')}</p><small class="muted">Ouverte le ${dateTime(dispute.createdAt)} · Mission ${esc(dispute.missionId)}</small>${evidenceIds.length ? `<div class="delivery-proof-list">${evidenceButtons(evidenceIds)}</div>` : ''}<div class="delivery-dispute-replies">${replies.map(reply => `<div class="delivery-dispute-reply"><small>${esc(reply.uid === user.uid ? 'Ta réponse' : 'Réponse d’un participant')} · ${dateTime(reply.createdAt)}</small><p>${esc(reply.message)}</p>${evidenceButtons(reply.evidenceIds || [])}</div>`).join('') || '<p class="muted small">Aucune réponse pour le moment.</p>'}</div>${closed ? `<p class="delivery-complete">Décision du support : ${esc(dispute.decisionNote || 'Décision enregistrée')} · ${dateTime(dispute.resolvedAt)}</p>` : `<form class="delivery-inline-form" data-dispute-reply="${esc(dispute.id)}"><label>Répondre<textarea name="message" maxlength="1200" minlength="2" required placeholder="Écris une réponse utile au traitement du dossier."></textarea></label><label>Joindre une photo (facultatif)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" capture="environment"></label><button type="submit" class="btn outline">Envoyer la réponse</button></form>`}</article>`;
  }

  function missionActions(mission) {
    const id = esc(mission.id);
    if (mission.myRole === 'courier') {
      if (mission.status === 'offered') return `<div class="delivery-actions"><button type="button" class="btn primary" data-delivery-action="accept" data-id="${id}">Accepter</button><button type="button" class="btn outline" data-delivery-action="decline" data-id="${id}">Refuser</button></div>`;
      if (mission.status === 'accepted') {
        if (mission.transferHandoverRequired && !mission.transferHandoverConfirmedAt) return '<p class="delivery-warning">Le premier livreur doit confirmer la remise du colis avant ta prise en charge.</p>';
        return `<button type="button" class="btn primary" data-delivery-action="pickup" data-id="${id}">Confirmer la prise en charge${mission.transferHandoverRequired ? ' après remise' : ''}</button>`;
      }
      if (mission.status === 'transfer_pending' || mission.status === 'transferred') {
        if (!mission.transferToMissionId) return '';
        if (mission.transferHandoverRequired !== true) return '<p class="delivery-muted">Le transfert a été accepté avant la prise en charge. Aucune remise physique entre livreurs n’était nécessaire.</p>';
        return mission.transferHandoverConfirmedAt ? '<p class="delivery-muted">Remise au nouveau livreur confirmée.</p>' : `<p class="delivery-warning">${mission.status === 'transferred' ? 'Le nouveau livreur a accepté. Confirme maintenant la remise physique du colis.' : 'En attente de l’acceptation du nouveau livreur.'}</p><button type="button" class="btn primary" data-delivery-action="handover" data-id="${id}" ${mission.status === 'transferred' ? '' : 'disabled'}>Confirmer la remise au nouveau livreur</button>`;
      }
      if (['picked_up', 'in_transit'].includes(mission.status)) return `<div class="delivery-actions">${mission.tracking?.active ? `<button type="button" class="btn outline" data-delivery-action="stop-gps" data-id="${id}">Arrêter le partage GPS</button>` : `<button type="button" class="btn primary" data-delivery-action="start-gps" data-id="${id}">Activer le GPS volontairement</button>`}</div><form class="delivery-inline-form" data-delivery-confirm="${id}"><label>Code de réception à 6 chiffres<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label><button type="submit" class="btn primary">Confirmer avec le code</button></form><label class="delivery-file-label">Photo de remise (preuve complémentaire)<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" data-delivery-file="${id}" data-purpose="delivery_photo"></label><small class="muted" data-upload-state="${id}">La photo documente la remise mais ne remplace pas la confirmation de l’acheteur.</small>`;
    }
    if (mission.myRole === 'buyer' && ['picked_up', 'in_transit'].includes(mission.status)) {
      return `<div class="delivery-buyer-confirm"><button type="button" class="btn outline" data-delivery-action="issue-code" data-id="${id}">Générer un code de réception à 6 chiffres</button><div class="delivery-code-box" data-code-box="${id}" aria-live="polite">${deliveryCode[mission.id] ? `Code à communiquer au livreur : <b>${esc(deliveryCode[mission.id])}</b>` : 'Le code est facultatif si tu confirmes toi-même la réception.'}</div><label class="delivery-file-label">Photo du colis reçu (facultatif)<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" data-delivery-file="${id}" data-purpose="buyer_photo"></label><small class="muted" data-upload-state="${id}"></small><div class="delivery-signature-wrap"><b>Signature électronique (facultative)</b><canvas width="640" height="180" class="delivery-signature" data-signature-canvas="${id}" aria-label="Zone de signature. Dessine avec le doigt."></canvas><button type="button" class="btn outline btn-small" data-signature-clear="${id}">Effacer la signature</button></div><button type="button" class="btn primary" data-delivery-action="buyer-confirm" data-id="${id}">Je confirme avoir reçu mon colis</button></div>`;
    }
    if (['seller', 'courier'].includes(mission.myRole) && ['accepted', 'picked_up', 'in_transit'].includes(mission.status)) {
      return `<details class="delivery-transfer"><summary>Demander un changement automatique</summary><p class="delivery-muted">MSDN sélectionnera lui-même un autre livreur vérifié dans la même ville, selon sa disponibilité et sa charge. Si le colis a déjà été récupéré, une remise entre les deux livreurs sera exigée.</p><button type="button" class="btn outline" data-delivery-action="transfer" data-id="${id}">Rechercher un remplaçant automatiquement</button></details>`;
    }
    return '';
  }

  function missionCard(mission) {
    const gpsState = mission.tracking?.active ? 'Partage GPS activé avec consentement' : mission.tracking?.latest ? 'Partage GPS interrompu ou indisponible' : 'GPS non activé';
    const reasonLabel = { not_received: 'Colis non reçu', damaged: 'Colis endommagé', wrong_delivery: 'Mauvaise livraison', other: 'Autre problème' };
    const dispute = `<details class="delivery-dispute"><summary>Signaler un problème sur cette livraison</summary><form class="delivery-inline-form" data-delivery-dispute="${esc(mission.id)}"><label>Type de problème<select name="reason" required><option value="not_received">Colis non reçu</option><option value="damaged">Colis endommagé</option><option value="wrong_delivery">Mauvaise livraison</option><option value="other">Autre problème</option></select></label><label>Explication<textarea name="details" minlength="10" maxlength="1000" required placeholder="Décris le problème (10 caractères minimum)."></textarea></label><label>Photo utile (facultatif)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" capture="environment"></label><button type="submit" class="btn outline">Envoyer la réclamation</button></form></details>`;
    const proof = mission.proof ? `<div class="delivery-proof-summary"><b>Preuve de réception : ${esc(({ buyer_otp: 'Code acheteur', buyer_signature: 'Signature de l’acheteur', buyer_photo_confirmation: 'Confirmation avec photo', buyer_confirmation: 'Confirmation acheteur', founder_photo_review: 'Photo de remise examinée par le Fondateur' })[mission.proof.method] || mission.proof.method)}</b><small>${dateTime(mission.proof.verifiedAt)} · Acheteur : ${esc(mission.proof.buyerName || '—')} · Livreur : ${esc(mission.proof.courierName || '—')}</small>${evidenceButtons(mission.proof.evidenceIds || [])}</div>` : '';
    const eta = mission.expectedDeliveryAt ? `<span><small>Échéance</small><b>${dateTime(mission.expectedDeliveryAt)}</b></span>` : '';
    return `<article class="delivery-mission"><div class="delivery-mission-head"><div><span class="delivery-mini-label">COMMANDE ${esc(mission.orderId)}</span><h3>${esc(mission.orderTitle || 'Commande MSDN')}</h3></div><span class="delivery-status">${esc(statusLabel(mission.status))}</span></div><div class="delivery-facts"><span><small>Mission</small><b>${esc(mission.id)}</b></span><span><small>Zone</small><b>${esc([mission.city, mission.region, mission.zone].filter(Boolean).join(' · ') || 'À préciser')}</b></span><span><small>Créée</small><b>${dateTime(mission.createdAt)}</b></span>${eta}</div>${mission.late ? '<p class="delivery-late">⚠ Livraison en retard. Les participants et le Fondateur ont été alertés.</p>' : ''}${['picked_up', 'in_transit'].includes(mission.status) ? `<div class="delivery-gps-state"><b>${esc(gpsState)}</b><small data-gps-live="${esc(mission.id)}" aria-live="polite"></small>${locationHtml(mission)}</div>` : ''}${mission.status === 'delivered' ? `<p class="delivery-complete">✓ Remise confirmée le ${dateTime(mission.deliveredAt)}.</p>${proof}${mission.myRole !== 'courier' ? `<p><a href="${esc(mission.courierPublicUrl || '#')}" target="_blank" rel="noopener noreferrer">Voir le profil public du livreur vérifié</a></p>${mission.myReview ? `<p class="delivery-complete" aria-label="Avis publié, ${Number(mission.myReview.rating || 0)} étoiles">Ton avis : <span class="delivery-stars-static">${'★'.repeat(Number(mission.myReview.rating || 0))}${'☆'.repeat(5 - Number(mission.myReview.rating || 0))}</span> · ${esc(mission.myReview.comment || 'Sans commentaire')}</p>` : `<form class="delivery-inline-form" data-courier-review="${esc(mission.id)}"><label>Noter le livreur</label><input type="hidden" name="rating" value="" data-courier-rating-input><div class="delivery-star-picker" role="group" aria-label="Choisir une note de 1 à 5 étoiles">${[1,2,3,4,5].map(value => `<button type="button" class="delivery-star-button" data-courier-rating-value="${value}" aria-label="${value} étoile${value > 1 ? 's' : ''}" aria-pressed="false">☆</button>`).join('')}</div><p class="delivery-rating-caption" data-rating-label aria-live="polite">Choisis une note de 1 à 5 étoiles.</p><label>Commentaire (facultatif)<textarea name="comment" maxlength="800" placeholder="Ponctualité, politesse, soin du colis…"></textarea></label><button type="submit" class="btn outline">Publier mon avis vérifié</button></form>`}` : ''}` : ''}${missionActions(mission)}${mission.disputeStatus === 'open' ? '<p class="muted small">Une réclamation est déjà en cours d’examen. Tu peux répondre dans le fil ci-dessous.</p>' : dispute}</article>`;
  }

  function render() {
    if (!state) return;
    const c = state.courier;
    let html = '';
    if (!c || ['rejected'].includes(c.status)) {
      html += `<section class="panel delivery-apply"><div class="eyebrow">DEVENIR LIVREUR</div><h3>${c?.status === 'rejected' ? 'Demander un nouvel examen' : 'Rejoins MSDN DELIVERY'}</h3><p class="muted">Ta demande sera vérifiée par l’équipe MSDN. Les informations de contact ne seront pas publiées à tous les utilisateurs.</p><form id="deliveryApplyForm" class="delivery-form-grid"><label>Nom complet<input name="name" maxlength="90" value="${esc(state.profile?.name || '')}" required></label><label>Téléphone au format international<input name="phone" maxlength="24" inputmode="tel" placeholder="+227XXXXXXXX" value="${esc(state.profile?.phone || '')}" required></label><button type="button" class="btn outline" data-delivery-action="send-email-link">Recevoir le lien de vérification</button><p class="muted small" data-email-verify-state>Si ton adresse n’est pas encore vérifiée, demande le lien, ouvre-le, puis envoie ta demande.</p>${deliveryLocationFields('delivery-apply', { country: 'Niger' })}<button type="submit" class="btn primary">Envoyer ma demande</button></form></section>`;
    } else {
      const online = c.status === 'approved' && c.availability === 'online';
      html += `<section class="panel delivery-courier-card"><div class="delivery-mission-head"><div><div class="eyebrow">ESPACE LIVREUR</div><h3>${esc(c.name || state.profile?.name || 'Livreur')}</h3><p class="muted">${esc([c.zone, c.city, c.region, c.country].filter(Boolean).join(' · '))}</p></div><span class="delivery-status">${esc(statusLabel(c.status))}</span></div>${c.status === 'pending' ? `<p class="muted">Ta demande a été reçue le ${dateTime(c.appliedAt)}. Tu recevras une notification après vérification.</p>` : c.status === 'suspended' ? '<p class="muted">Ton accès livreur est suspendu. Contacte le support pour demander une révision.</p>' : `<div class="delivery-availability"><span>Disponibilité : <b>${online ? 'En ligne' : 'Hors ligne'}</b></span><button type="button" class="btn ${online ? 'outline' : 'primary'}" data-delivery-action="availability" data-value="${online ? 'offline' : 'online'}">${online ? 'Passer hors ligne' : 'Passer en ligne'}</button></div><p class="muted small">En ligne signifie seulement que tu acceptes des propositions. Cela n’active jamais ton GPS.</p>`}${c.reviewNote ? `<p class="muted small">Note de vérification : ${esc(c.reviewNote)}</p>` : ''}</section>`;
    }

    if (state.sellerOrders?.length) {
      html += `<section class="panel"><div class="eyebrow">ESPACE VENDEUR</div><h3>Commandes physiques à expédier</h3><p class="muted small">Tu ne choisis aucun livreur. MSDN sélectionne automatiquement un partenaire vérifié et disponible selon le pays, la ville, la zone et sa charge de travail. La recherche se relance après chaque refus.</p><div class="delivery-order-list">${state.sellerOrders.map(order => `<article class="delivery-order"><div><b>${esc(order.title)}</b><small>Commande ${esc(order.id)} · ${money(order.total)} · ${dateTime(order.createdAt)}</small><small>Destination : ${esc([order.deliveryCountry, order.deliveryRegion, order.deliveryCity, order.deliveryZone].filter(Boolean).join(' · ') || 'Lieu à préciser')}</small></div><span class="delivery-status">Affectation automatique en cours</span></article>`).join('')}</div></section>`;
    }

    const missions = Array.isArray(state.missions) ? state.missions : [];
    if (missions.length) html += `<section class="panel"><div class="eyebrow">SUIVI & MISSIONS</div><h3>Mes livraisons</h3><div class="delivery-mission-list">${missions.map(missionCard).join('')}</div></section>`;
    else html += '<section class="panel delivery-empty"><h3>Aucune mission pour le moment</h3><p class="muted">Les propositions, commandes et suivis associés à ton compte apparaîtront ici.</p></section>';
    const disputes = Array.isArray(state.disputes) ? state.disputes : [];
    if (disputes.length) html += `<section class="panel"><div class="eyebrow">SUIVI DES DOSSIERS</div><h3>Mes réclamations</h3><div class="delivery-dispute-list">${disputes.map(disputeActions).join('')}</div></section>`;
    html += `<p class="delivery-footnote">Le GPS demande une autorisation à chaque activation et s’arrête côté serveur dès que la mission est terminée. Sur Android, le suivi en arrière-plan peut être suspendu par le système. Les photos sont redimensionnées et réencodées avant stockage pour retirer les métadonnées EXIF. Les photos et signatures restent privées ; le fond de carte OpenStreetMap reçoit les coordonnées uniquement lorsqu’une position est affichée.</p>`;
    content.innerHTML = html;
    bindSignatureCanvases();
  }

  async function run(action, values = {}) {
    if (busy) return;
    busy = true;
    try {
      const result = await call(action, values);
      if (result.message) notify(result.message);
      await load();
      return result;
    } catch (error) {
      notify(error.message || 'Opération impossible.');
      throw error;
    } finally { busy = false; }
  }

  function stopLocalWatch() {
    if (watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    activeWatchMission = '';
  }

  function bindSignatureCanvases() {
    content.querySelectorAll('[data-signature-canvas]').forEach(canvas => {
      if (canvas.dataset.bound === '1') return;
      canvas.dataset.bound = '1';
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.strokeStyle = '#102a55'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      let drawing = false;
      const position = event => { const box = canvas.getBoundingClientRect(); return { x: (event.clientX - box.left) * (canvas.width / box.width), y: (event.clientY - box.top) * (canvas.height / box.height) }; };
      canvas.addEventListener('pointerdown', event => { drawing = true; canvas.setPointerCapture?.(event.pointerId); const p = position(event); ctx.beginPath(); ctx.moveTo(p.x, p.y); });
      canvas.addEventListener('pointermove', event => { if (!drawing) return; const p = position(event); ctx.lineTo(p.x, p.y); ctx.stroke(); canvas.dataset.drawn = '1'; });
      const stop = () => { drawing = false; ctx.closePath(); };
      canvas.addEventListener('pointerup', stop); canvas.addEventListener('pointercancel', stop); canvas.addEventListener('lostpointercapture', stop);
    });
  }

  async function fileToDataUrl(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choisis une image JPG, PNG ou WebP.');
    if (file.size > 12 * 1024 * 1024) throw new Error('La photo source ne doit pas dépasser 12 Mo.');
    let bitmap = null;
    let objectUrl = '';
    try {
      if (typeof createImageBitmap === 'function') {
        try { bitmap = await createImageBitmap(file); } catch { bitmap = null; }
      }
      if (!bitmap) {
        objectUrl = URL.createObjectURL(file);
        const image = new Image();
        image.src = objectUrl;
        if (typeof image.decode === 'function') await image.decode();
        else await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('Lecture de la photo impossible.')); });
        bitmap = image;
      }
      const sourceWidth = Number(bitmap.width || bitmap.naturalWidth);
      const sourceHeight = Number(bitmap.height || bitmap.naturalHeight);
      if (!sourceWidth || !sourceHeight || sourceWidth > 12000 || sourceHeight > 12000) throw new Error('Dimensions de photo non acceptées.');
      const scale = Math.min(1, 1600 / Math.max(sourceWidth, sourceHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Préparation de la photo impossible.');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.84));
      if (blob && blob.size > 2 * 1024 * 1024) blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.7));
      if (!blob || blob.size < 100 || blob.size > 2 * 1024 * 1024) throw new Error('La photo compressée doit peser entre 100 octets et 2 Mo.');
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Lecture de la photo préparée impossible.'));
        reader.readAsDataURL(blob);
      });
    } finally {
      bitmap?.close?.();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }

  async function uploadFile({ missionId, purpose, file, disputeId = '' }) {
    const dataUrl = await fileToDataUrl(file);
    return call('upload_evidence', { missionId, purpose, dataUrl, ...(disputeId ? { disputeId } : {}) });
  }

  async function startGps(missionId) {
    if (!navigator.geolocation) throw new Error('La géolocalisation n’est pas disponible sur ce téléphone ou navigateur.');
    if (watchId !== null) stopLocalWatch();
    await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, error => reject(new Error(error.code === 1 ? 'Autorise la localisation pour cette livraison.' : error.code === 2 ? 'Position GPS indisponible. Active la localisation du téléphone.' : 'Le GPS ne répond pas. Réessaie dans un endroit mieux couvert.')), { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
    }).then(async position => {
      await call('start_tracking', { missionId, consent: true });
      const send = async pos => {
        if (!root.isConnected || activeWatchMission !== missionId) return;
        try {
          await call('location', { missionId, lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy });
          const stateNode = root.querySelector(`[data-gps-live="${CSS.escape(missionId)}"]`);
          if (stateNode) stateNode.textContent = `Position envoyée · ${new Date().toLocaleTimeString('fr-FR')}`;
        } catch (error) {
          const stateNode = root.querySelector(`[data-gps-live="${CSS.escape(missionId)}"]`);
          if (stateNode) stateNode.textContent = `Partage interrompu · ${error.message}`;
          if (/partage GPS n’est pas actif|mission.*termin|livraison.*termin/i.test(error.message || '')) stopLocalWatch();
        }
      };
      activeWatchMission = missionId;
      await send(position);
      watchId = navigator.geolocation.watchPosition(send, error => {
        const stateNode = root.querySelector(`[data-gps-live="${CSS.escape(missionId)}"]`);
        if (stateNode) stateNode.textContent = 'Position GPS indisponible · le partage est arrêté par sécurité ; une nouvelle autorisation sera demandée pour le reprendre.';
        stopLocalWatch();
        call('stop_tracking', { missionId }).catch(() => {});
      }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 25000 });
      await load();
    });
  }

  async function showEvidence(evidenceId) {
    const token = await user.getIdToken();
    const response = await fetch('/fn/delivery', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ action: 'download_evidence', evidenceId }), cache: 'no-store' });
    if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.message || 'Affichage de la preuve impossible.'); }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob); objectUrls.add(url);
    const modal = root.querySelector('#deliveryEvidencePreview');
    const image = modal?.querySelector('img');
    if (image && modal) { image.src = url; modal.hidden = false; }
  }

  root.addEventListener('submit', async event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.id === 'deliveryApplyForm') {
      event.preventDefault();
      const data = new FormData(form);
      await run('apply_courier', Object.fromEntries(['name', 'phone', 'country', 'region', 'city', 'zone'].map(key => [key, String(data.get(key) || '').trim()])));
    } else if (form.matches('[data-courier-review]')) {
      event.preventDefault();
      const data = new FormData(form);
      await run('submit_courier_review', { missionId: form.dataset.courierReview, rating: Number(data.get('rating')), comment: String(data.get('comment') || '').trim() });
    } else if (form.matches('[data-delivery-confirm]')) {
      event.preventDefault();
      await run('confirm_delivery', { missionId: form.dataset.deliveryConfirm, code: String(new FormData(form).get('code') || '').trim() });
      stopLocalWatch();
    } else if (form.matches('[data-delivery-dispute]')) {
      event.preventDefault();
      const data = new FormData(form);
      const missionId = form.dataset.deliveryDispute;
      let evidenceIds = [];
      const file = data.get('photo');
      if (file instanceof File && file.size) {
        const uploaded = await uploadFile({ missionId, purpose: 'dispute_attachment', file }); evidenceIds.push(uploaded.evidenceId);
      }
      await run('open_dispute', { missionId, reason: String(data.get('reason') || ''), details: String(data.get('details') || '').trim(), evidenceIds });
    } else if (form.matches('[data-dispute-reply]')) {
      event.preventDefault();
      const data = new FormData(form);
      const disputeId = form.dataset.disputeReply;
      const dispute = (state?.disputes || []).find(row => row.id === disputeId);
      let evidenceIds = [];
      const file = data.get('photo');
      if (file instanceof File && file.size && dispute?.missionId) {
        const uploaded = await uploadFile({ missionId: dispute.missionId, disputeId, purpose: 'dispute_attachment', file }); evidenceIds.push(uploaded.evidenceId);
      }
      await run('reply_dispute', { disputeId, message: String(data.get('message') || '').trim(), evidenceIds });
    }
  });

  let citySearchTimer = null;
  let citySearchController = null;
  root.addEventListener('input', event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.matches('[data-global-city]')) return;
    if (citySearchTimer !== null) clearTimeout(citySearchTimer);
    citySearchController?.abort();
    const form = input.closest('form');
    const countryName = String(form?.querySelector('[name="country"]')?.value || '');
    const countryKey = countryName.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase();
    const country = DELIVERY_COUNTRY_BY_NAME.get(countryKey);
    const listId = input.getAttribute('list');
    const datalist = listId ? form?.querySelector(`#${CSS.escape(listId)}`) : null;
    const stateNode = input.parentElement?.querySelector('[data-city-search-state]');
    if (!country || input.value.trim().length < 2 || !datalist) {
      if (datalist) datalist.innerHTML = '';
      if (stateNode) stateNode.textContent = 'Suggestions de villes selon le pays choisi ; saisie manuelle possible.';
      return;
    }
    const query = input.value.trim();
    citySearchTimer = setTimeout(async () => {
      const controller = new AbortController(); citySearchController = controller;
      if (stateNode) stateNode.textContent = 'Recherche des villes…';
      try {
        const params = new URLSearchParams({ name: `${query} ${country.name}`, count: '100', language: 'fr', format: 'json' });
        const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal: controller.signal, headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error('Catalogue de villes indisponible.');
        const body = await response.json();
        const results = Array.isArray(body?.results) ? body.results : [];
        const unique = results.filter(row => row && String(row.country_code || '').toUpperCase() === country.code && typeof row.name === 'string')
          .filter((row, index, all) => all.findIndex(other => other.name === row.name && (other.admin1 || '') === (row.admin1 || '')) === index).slice(0, 30);
        if (datalist && root.contains(datalist)) datalist.innerHTML = unique.map(row => `<option value="${esc(row.name)}" label="${esc([row.admin1, row.admin2].filter(Boolean).join(' · '))}"></option>`).join('');
        if (stateNode) stateNode.textContent = unique.length ? `${unique.length} suggestion(s). Tu peux choisir ou conserver le nom exact.` : 'Aucune correspondance : tu peux saisir le nom local exact.';
      } catch (error) {
        if (!controller.signal.aborted && stateNode) stateNode.textContent = 'Recherche indisponible. La saisie manuelle reste possible.';
      }
    }, 450);
  });

  root.addEventListener('change', async event => {
    const input = event.target;
    if (input instanceof HTMLSelectElement && input.matches('[data-delivery-country]')) {
      const form = input.closest('form');
      const region = form?.querySelector('[name="region"]');
      const city = form?.querySelector('[name="city"]');
      const zone = form?.querySelector('[name="zone"]');
      if (region) region.value = '';
      if (city) city.value = '';
      if (zone) zone.value = '';
      const datalistId = region?.getAttribute('list');
      const regionList = datalistId ? form?.querySelector(`#${CSS.escape(datalistId)}`) : null;
      const chosen = DELIVERY_COUNTRIES.find(row => row.name === input.value);
      if (regionList) regionList.innerHTML = (chosen ? DELIVERY_REGIONS[chosen.code] || [] : []).map(row => `<option value="${esc(row.name)}"></option>`).join('');
      const cityListId = city?.getAttribute('list');
      const cityList = cityListId ? form?.querySelector(`#${CSS.escape(cityListId)}`) : null;
      if (cityList) cityList.innerHTML = '';
      return;
    }
    if (!(input instanceof HTMLInputElement) || !input.matches('[data-delivery-file]')) return;
    const missionId = input.dataset.deliveryFile;
    const purpose = input.dataset.purpose;
    const file = input.files?.[0];
    if (!file) return;
    const status = root.querySelector(`[data-upload-state="${CSS.escape(missionId)}"]`);
    if (status) status.textContent = 'Envoi sécurisé de la photo…';
    try {
      const result = await uploadFile({ missionId, purpose, file });
      uploadedEvidence.set(`${missionId}:${purpose}`, result.evidenceId);
      if (status) status.textContent = 'Photo enregistrée dans le dossier privé de livraison.';
    } catch (error) { if (status) status.textContent = error.message; notify(error.message); }
    input.value = '';
  });

  root.addEventListener('click', async event => {
    const ratingButton = event.target.closest('[data-courier-rating-value]');
    if (ratingButton && root.contains(ratingButton)) {
      const form = ratingButton.closest('[data-courier-review]');
      const rating = Number(ratingButton.dataset.courierRatingValue || 0);
      const input = form?.querySelector('[data-courier-rating-input]');
      if (!form || !input || !Number.isInteger(rating) || rating < 1 || rating > 5) return;
      input.value = String(rating);
      form.querySelectorAll('[data-courier-rating-value]').forEach(button => {
        const selected = Number(button.dataset.courierRatingValue || 0);
        button.textContent = selected <= rating ? '★' : '☆';
        button.setAttribute('aria-pressed', selected === rating ? 'true' : 'false');
      });
      const caption = form.querySelector('[data-rating-label]');
      if (caption) caption.textContent = `${rating}/5 — ${rating === 5 ? 'Excellent' : rating === 4 ? 'Très bien' : rating === 3 ? 'Correct' : rating === 2 ? 'À améliorer' : 'Insatisfaisant'}`;
      return;
    }
    const close = event.target.closest('[data-evidence-close]');
    if (close) { const modal = root.querySelector('#deliveryEvidencePreview'); if (modal) modal.hidden = true; return; }
    const evidenceButton = event.target.closest('[data-evidence-view]');
    if (evidenceButton) { try { await showEvidence(evidenceButton.dataset.evidenceView); } catch (error) { notify(error.message); } return; }
    const clear = event.target.closest('[data-signature-clear]');
    if (clear) { const canvas = root.querySelector(`[data-signature-canvas="${CSS.escape(clear.dataset.signatureClear)}"]`); const ctx = canvas?.getContext('2d'); if (canvas && ctx) { ctx.clearRect(0, 0, canvas.width, canvas.height); canvas.dataset.drawn = ''; } return; }
    const button = event.target.closest('[data-delivery-action], [data-delivery-reload]');
    if (!button || !root.contains(button)) return;
    if (button.hasAttribute('data-delivery-reload')) return load();
    const action = button.dataset.deliveryAction;
    const id = button.dataset.id;
    try {
      if (action === 'send-email-link') {
        await user.reload(); await user.getIdToken(true);
        let message = 'Ton adresse e-mail est déjà vérifiée. Tu peux envoyer ta demande.';
        if (!user.emailVerified) {
          const response = await fetch('/fn/auth-email', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ action: 'verification', name: user.displayName || '', app: 'member' }) });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.ok !== true) {
            // Même méthode que l’inscription : Firebase prend le relais, sauf si trop de demandes.
            if (response.status === 429) throw new Error(data.message || 'Trop de demandes. Attends quelques minutes.');
            const { sendEmailVerification } = await import('https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js');
            try { await sendEmailVerification(user); } catch { throw new Error(data.message || 'Envoi impossible pour le moment.'); }
          }
          message = 'Lien envoyé. Ouvre l’e-mail, clique sur le lien, puis envoie ta demande.';
        }
        const status = root.querySelector('[data-email-verify-state]'); if (status) status.textContent = message; notify(message);
      } else if (action === 'availability') await run('availability', { availability: button.dataset.value });
      else if (action === 'accept' || action === 'decline') await run('respond', { missionId: id, response: action === 'accept' ? 'accept' : 'decline' });
      else if (action === 'pickup') await run('pickup', { missionId: id });
      else if (action === 'transfer') {
        if (confirm('Arrêter le suivi GPS et demander à MSDN de sélectionner automatiquement un autre livreur vérifié ?')) await run('transfer', { missionId: id });
      } else if (action === 'handover') { if (confirm('Confirmer que tu as remis le colis au nouveau livreur ?')) await run('confirm_handover', { missionId: id }); }
      else if (action === 'start-gps') { if (confirm('Autorises-tu MSDN à partager la position de ton téléphone uniquement pendant cette livraison ? Tu peux arrêter le partage à tout moment.')) await startGps(id); }
      else if (action === 'stop-gps') { stopLocalWatch(); await run('stop_tracking', { missionId: id }); }
      else if (action === 'issue-code') {
        const result = await run('issue_code', { missionId: id });
        deliveryCode[id] = result.code;
        const box = root.querySelector(`[data-code-box="${CSS.escape(id)}"]`);
        if (box) box.textContent = `Code de réception : ${result.code} · valable jusqu’à ${dateTime(result.expiresAt)}. Ne le partage qu’au moment de recevoir le colis.`;
      } else if (action === 'buyer-confirm') {
        const canvas = root.querySelector(`[data-signature-canvas="${CSS.escape(id)}"]`);
        let signatureEvidenceId = uploadedEvidence.get(`${id}:buyer_signature`) || '';
        if (canvas?.dataset.drawn === '1') {
          const result = await call('upload_evidence', { missionId: id, purpose: 'buyer_signature', dataUrl: canvas.toDataURL('image/png') });
          signatureEvidenceId = result.evidenceId;
        }
        const photoEvidenceId = uploadedEvidence.get(`${id}:buyer_photo`) || '';
        if (!confirm('Confirmer que tu as personnellement reçu cette commande ? Cette confirmation terminera la livraison.')) return;
        await run('buyer_confirm_delivery', { missionId: id, signatureEvidenceId, photoEvidenceId });
        stopLocalWatch();
      }
    } catch (error) { if (action === 'start-gps' && error?.message) notify(error.message); }
  });

  if (typeof MutationObserver === 'function') {
    detachObserver = new MutationObserver(() => {
      if (!document.getElementById('deliveryPageRoot')) {
        if (activeWatchMission) { const missionId = activeWatchMission; stopLocalWatch(); call('stop_tracking', { missionId }).catch(() => {}); }
        if (refreshTimer !== null) clearInterval(refreshTimer);
        refreshTimer = null;
        for (const url of objectUrls) URL.revokeObjectURL(url);
        detachObserver?.disconnect();
      }
    });
    detachObserver.observe(document.body, { childList: true, subtree: true });
  }
  load();
  refreshTimer = setInterval(async () => {
    if (!root.isConnected) { if (refreshTimer !== null) clearInterval(refreshTimer); refreshTimer = null; return; }
    if (activeWatchMission) {
      try {
        const latest = await call('overview');
        state = latest;
        const mission = (latest.missions || []).find(row => row.id === activeWatchMission);
        if (!mission || mission.status === 'delivered' || mission.tracking?.active !== true) {
          stopLocalWatch();
          const stateNode = root.querySelector('[data-gps-live]');
          if (stateNode) stateNode.textContent = 'Le partage GPS a été arrêté côté serveur.';
        }
      } catch { /* Une coupure réseau ne doit pas activer ni réactiver le GPS. */ }
      return;
    }
    const editing = root.querySelector('input:focus,textarea:focus,select:focus,[data-signature-canvas]:focus');
    const preview = root.querySelector('#deliveryEvidencePreview:not([hidden])');
    if (!editing && !preview) await load(false);
  }, 30000);
}
