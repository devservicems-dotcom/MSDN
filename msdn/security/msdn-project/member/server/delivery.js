// MSDN DELIVERY — API sécurisée des demandes livreur, missions, suivi et litiges.
// Toute écriture est réalisée côté serveur après vérification du jeton Firebase.
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from './_cloudflare-database.js';
import { FOUNDER_UID } from './_team.js';
import { notifyFounder } from './_notify.js';
import { notifyDelivery } from './_delivery-notify.js';
import {
  ACTIVE_MISSION_STATUSES,
  DELIVERY_DISPUTE_TYPES,
  DELIVERY_EVIDENCE_PURPOSES,
  canReplyToDispute,
  canUploadDeliveryEvidence,
  isMissionLate,
  canAcceptMission,
  canIssueReceiptCode,
  canOfferMission,
  canOpenDeliveryDispute,
  canStartTracking,
  isPaidPhysicalOrder,
  validCoordinates,
  chooseAutomaticCourier,
  courierTariffFor,
  courierStatusLabel,
  canEditCourierProfile,
} from './_delivery-logic.js';

const ROOT = 'msdn/v3/delivery';
const SHOP = 'msdn/v3/shop';
const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const keyOk = value => /^[A-Za-z0-9_-]{1,180}$/.test(String(value || ''));
const text = (value, max, min = 0) => {
  const result = String(value ?? '').trim();
  if (result.length < min || result.length > max) return null;
  return result;
};
const number = value => Number.isFinite(Number(value)) ? Number(value) : null;
const active = mission => mission && ACTIVE_MISSION_STATUSES.includes(String(mission.status || ''));
const founderUid = () => String(FOUNDER_UID).trim();
const isFounder = uid => String(uid || '') === founderUid();

class DeliveryError extends Error {
  constructor(message, status = 400, code = 'DELIVERY_REQUEST_INVALID') {
    super(message); this.status = status; this.code = code;
  }
}

function adminApp() {
  const apps = getApps();
  if (apps.length) return apps[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error('Service Firebase non configuré.');
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}

async function read(db, path) {
  const snap = await db.ref(path).get();
  return snap.exists() ? snap.val() : null;
}

async function writeEvent(db, missionId, type, actorUid, details = {}) {
  const ref = db.ref(`${ROOT}/events/${missionId}`).push();
  await ref.set({ id: ref.key, type, actorUid, createdAt: Date.now(), details });
}

async function audit(db, actorUid, action, targetType, targetId, details = {}) {
  const ref = db.ref(`${ROOT}/auditLogs`).push();
  await ref.set({ id: ref.key, actorUid, action, targetType, targetId, details, createdAt: Date.now() });
}

async function notify(db, uid, title, message, url = '/livreur/') {
  if (!uid) return;
  const target = typeof url === 'string' && /^\/livreur(?:\/|$)/.test(url) ? url : '/livreur/';
  await notifyDelivery(db, uid, { title, message, url: target }).catch(error => {
    console.warn('delivery notification failed', String(error?.code || error?.message || 'error').slice(0, 80));
  });
}

async function getMission(db, id) {
  const mission = await read(db, `${ROOT}/missions/${id}`);
  if (!mission) throw new DeliveryError('Mission introuvable.', 404, 'MISSION_NOT_FOUND');
  return mission;
}

function assertParty(mission, uid) {
  if (![mission.buyerUid, mission.sellerUid, mission.courierUid].includes(uid)) {
    throw new DeliveryError('Cette livraison ne fait pas partie de ton compte.', 403, 'MISSION_FORBIDDEN');
  }
}

function orderTitle(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const names = items.slice(0, 3).map(item => text(item?.title || item?.name, 90)).filter(Boolean);
  return names.join(', ').slice(0, 180) || 'Commande physique';
}

function randomOtp() {
  const range = 1_000_000;
  const max = Math.floor(0x1_0000_0000 / range) * range;
  const value = new Uint32Array(1);
  do { crypto.getRandomValues(value); } while (value[0] >= max);
  return String(value[0] % range).padStart(6, '0');
}

async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('');
}

function safeMission(mission, uid, location = null) {
  const locationVisible = !['delivered', 'transferred', 'cancelled'].includes(String(mission.status || '')) && !!mission.tracking?.consentAt;
  return {
    id: mission.id,
    orderId: mission.orderId,
    orderTitle: mission.orderTitle || 'Commande MSDN',
    courierFee: Number.isSafeInteger(Number(mission.courierFee)) ? Number(mission.courierFee) : null,
    currency: mission.currency || 'XOF',
    status: mission.status,
    createdAt: mission.createdAt,
    updatedAt: mission.updatedAt,
    acceptedAt: mission.acceptedAt || null,
    pickedUpAt: mission.pickedUpAt || null,
    deliveredAt: mission.deliveredAt || null,
    expectedDeliveryAt: mission.expectedDeliveryAt || null,
    late: mission.late === true || isMissionLate(mission),
    lateAt: mission.lateAt || null,
    proof: mission.proof ? { method: mission.proof.method || '', verifiedAt: mission.proof.verifiedAt || null, verifiedBy: mission.proof.verifiedBy || null, confirmedByUid: mission.proof.confirmedByUid || null, buyerName: mission.proof.buyerName || '', courierName: mission.proof.courierName || '', courierUid: mission.proof.courierUid || mission.courierUid, evidenceIds: Array.isArray(mission.proof.evidenceIds) ? mission.proof.evidenceIds : [] } : null,
    evidenceIds: mission.evidenceIds && typeof mission.evidenceIds === 'object' ? Object.keys(mission.evidenceIds).slice(-20) : [],
    sellerUid: mission.sellerUid,
    buyerUid: mission.buyerUid,
    courierUid: mission.courierUid,
    transferFromMissionId: mission.transferFromMissionId || null,
    transferFromCourierUid: mission.transferFromCourierUid || null,
    transferToMissionId: mission.transferToMissionId || null,
    transferHandoverConfirmedAt: mission.transferHandoverConfirmedAt || null,
    transferHandoverRequired: mission.transferHandoverRequired === true,
    country: mission.country || '',
    city: mission.city || '',
    region: mission.region || '',
    zone: mission.zone || '',
    tracking: {
      active: mission.tracking?.active === true,
      consentAt: mission.tracking?.consentAt || null,
      stoppedAt: mission.tracking?.stoppedAt || null,
      latest: locationVisible && location ? {
        lat: location.lat,
        lon: location.lon,
        accuracy: location.accuracy ?? null,
        updatedAt: location.updatedAt,
      } : null,
    },
    disputeStatus: mission.disputeStatus || null,
    disputeId: mission.disputeId || null,
    myRole: uid === mission.courierUid ? 'courier' : uid === mission.sellerUid ? 'seller' : 'buyer',
    courierPublicUrl: mission.courierUid ? `/livreurs/${encodeURIComponent(mission.courierUid)}` : null,
  };
}

async function indexedMissions(db, role, uid, limit = 40) {
  const index = await read(db, `${ROOT}/missionsBy${role}/${uid}`) || {};
  const ids = Object.keys(index).slice(-limit).reverse().filter(keyOk);
  const rows = await Promise.all(ids.map(id => read(db, `${ROOT}/missions/${id}`).catch(() => null)));
  return rows.filter(Boolean).sort((a, b) => Number(b.updatedAt || b.createdAt) - Number(a.updatedAt || a.createdAt));
}

async function overview(db, uid, profile) {
  const [courierProfile, courierMissions, buyerMissions, sellerMissions, sellerOrders, userDisputeIndex] = await Promise.all([
    read(db, `${ROOT}/couriers/${uid}`),
    indexedMissions(db, 'Courier', uid),
    indexedMissions(db, 'Buyer', uid),
    indexedMissions(db, 'Seller', uid),
    read(db, `${SHOP}/sellerOrders/${uid}`),
    read(db, `${ROOT}/disputesByUser/${uid}`),
  ]);
  const availableCouriers = []; // Les vendeurs ne choisissent plus de livreur : affectation automatique côté serveur.
  const orders = Object.entries(sellerOrders || {}).map(([id, order]) => ({ id, ...(order || {}) }))
    .filter(order => isPaidPhysicalOrder(order, uid))
    .filter(order => {
      const activeMission = [...sellerMissions, ...courierMissions, ...buyerMissions].find(m => m.orderId === order.id && active(m));
      return !activeMission;
    })
    .slice(0, 40)
    .map(order => ({ id: order.id, title: orderTitle(order), createdAt: order.createdAt || null, total: number(order.total), buyerUid: order.buyerUid, deliveryCountry: order.deliveryCountry || '', deliveryRegion: order.deliveryRegion || '', deliveryCity: order.deliveryCity || '', deliveryZone: order.deliveryZone || '' }));
  const allMissions = [...new Map([...courierMissions, ...buyerMissions, ...sellerMissions].map(m => [m.id, m])).values()];
  const missionList = await Promise.all(allMissions.slice(0, 60).map(async mission => {
    const location = await read(db, `${ROOT}/locations/${mission.id}/latest`).catch(() => null);
    const row = safeMission(mission, uid, location);
    if (mission.status === 'delivered' && [mission.buyerUid, mission.sellerUid].includes(uid)) row.myReview = await read(db, `${ROOT}/courierReviews/${mission.id}/${uid}`).catch(() => null);
    const acceptedStatuses = ['accepted', 'picked_up', 'in_transit'];
    // Le téléphone du livreur n'est communiqué qu'aux deux parties de la commande après son acceptation.
    if ([mission.buyerUid, mission.sellerUid].includes(uid) && acceptedStatuses.includes(String(mission.status || ''))) {
      const courierProfile = await read(db, `${ROOT}/couriers/${mission.courierUid}`).catch(() => null);
      if (courierProfile) {
        row.courierContact = {
          uid: mission.courierUid,
          name: String(courierProfile.name || 'Livreur vérifié').slice(0, 90),
          phone: String(courierProfile.phone || '').slice(0, 30),
          verified: courierProfile.status === 'approved',
        };
      }
    }
    // Le livreur n'obtient les coordonnées privées qu'après avoir accepté la mission.
    if (uid === mission.courierUid && acceptedStatuses.includes(String(mission.status || ''))) {
      const [order, buyerProfile, sellerStore] = await Promise.all([
        read(db, `${SHOP}/sellerOrders/${mission.sellerUid}/${mission.orderId}`).catch(() => null),
        read(db, `msdn/v3/users/${mission.buyerUid}`).catch(() => null),
        read(db, `${SHOP}/stores/${mission.sellerUid}`).catch(() => null),
      ]);
      row.privateDelivery = order ? {
        buyerName: String(buyerProfile?.name || 'Acheteur').slice(0, 90),
        phone: String(order.phone || '').slice(0, 30),
        address: String(order.address || '').slice(0, 500),
        country: String(order.deliveryCountry || mission.country || '').slice(0, 80),
        region: String(order.deliveryRegion || mission.region || '').slice(0, 100),
        city: String(order.deliveryCity || mission.city || '').slice(0, 80),
        zone: String(order.deliveryZone || mission.zone || '').slice(0, 120),
      } : null;
      row.privatePickup = {
        storeName: String(mission.pickupStoreName || sellerStore?.name || 'Boutique du vendeur').slice(0, 120),
        address: String(mission.pickupStoreAddress || sellerStore?.location || '').slice(0, 500),
        phone: String(mission.pickupStorePhone || sellerStore?.phone || sellerStore?.whatsapp || '').slice(0, 30),
        city: String(mission.pickupStoreCity || sellerStore?.city || mission.city || '').slice(0, 80),
      };
    }
    return row;
  }));
  const disputes = await Promise.all(Object.keys(userDisputeIndex || {}).slice(-30).reverse().filter(keyOk).map(id => read(db, `${ROOT}/disputes/${id}`).catch(() => null)));
  return {
    ok: true,
    profile: { name: String(profile?.name || 'Membre').slice(0, 90), phone: String(profile?.phone || '').slice(0, 24), city: String(profile?.city || '').slice(0, 80), country: String(profile?.country || '').slice(0, 80) },
    courier: courierProfile ? {
      status: courierProfile.status,
      name: courierProfile.name,
      phone: courierProfile.phone,
      country: courierProfile.country || 'Niger',
      region: courierProfile.region || '',
      city: courierProfile.city,
      zone: courierProfile.zone,
      publicStats: {
        ratingAverage: Number(courierProfile.publicStats?.ratingAverage || 0),
        ratingCount: Number(courierProfile.publicStats?.ratingCount || 0),
        completedDeliveries: Number(courierProfile.publicStats?.completedDeliveries || 0),
        successRate: Number(courierProfile.publicStats?.successRate || 0),
      },
      availability: courierProfile.availability || 'offline',
      tariffs: Array.isArray(courierProfile.tariffs) ? courierProfile.tariffs.filter(row => row && typeof row === 'object').slice(0, 40).map(row => ({ country: String(row.country || '').slice(0, 80), region: String(row.region || '').slice(0, 100), city: String(row.city || '').slice(0, 80), zone: String(row.zone || '').slice(0, 120), fee: Number(row.fee || 0), active: row.active !== false })) : [],
      appliedAt: courierProfile.appliedAt || null,
      reviewedAt: courierProfile.reviewedAt || null,
      reviewNote: courierProfile.reviewNote || '',
    } : null,
    availableCouriers,
    sellerOrders: orders,
    missions: missionList,
    disputes: disputes.filter(Boolean).sort((a, b) => Number(b.updatedAt || b.createdAt) - Number(a.updatedAt || a.createdAt)),
  };
}

async function uploadCourierKyc(db, env, uid, body) {
  const purpose = String(body.purpose || '');
  const allowed = ['identity_front', 'identity_back', 'selfie_identity', 'driver_permit'];
  if (!allowed.includes(purpose)) throw new DeliveryError('Type de justificatif non reconnu.');
  const current = await read(db, `${ROOT}/couriers/${uid}`);
  const currentStatus = String(current?.status || '');
  const hasSubmittedKyc = Boolean(current?.kyc?.status === 'pending' || current?.kyc?.status === 'verified');
  if (current && !['rejected'].includes(currentStatus) && (currentStatus !== 'pending' || hasSubmittedKyc)) {
    throw new DeliveryError('Les pièces d’identité ne peuvent être envoyées que pour une nouvelle demande ou une ancienne demande incomplète.', 409);
  }
  const dataUrl = text(body.dataUrl, 3_000_000, 100);
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new DeliveryError('Photo non valide. Utilise JPG, PNG ou WebP.');
  const mime = match[1];
  let binary;
  try { binary = atob(match[2]); } catch { throw new DeliveryError('Encodage de la photo invalide.'); }
  if (binary.length < 100 || binary.length > 2 * 1024 * 1024) throw new DeliveryError('Chaque photo doit peser au maximum 2 Mo après compression.');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const isJpeg = mime === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = mime === 'image/png' && bytes.length >= 8 && [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((v,i) => bytes[i] === v);
  const isWebp = mime === 'image/webp' && bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP';
  if (!(isJpeg || isPng || isWebp)) throw new DeliveryError('Le contenu du fichier ne correspond pas à son format image.');
  if (!env.MSDN_DELIVERY_BUCKET || typeof env.MSDN_DELIVERY_BUCKET.put !== 'function') throw new DeliveryError('Le stockage privé des justificatifs n’est pas configuré (R2 MSDN_DELIVERY_BUCKET).', 503, 'DELIVERY_STORAGE_NOT_CONFIGURED');
  const evidenceId = db.ref(`${ROOT}/kycEvidence/${uid}`).push().key;
  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : 'webp';
  const objectKey = `courier-kyc/${uid}/${evidenceId}.${ext}`;
  await env.MSDN_DELIVERY_BUCKET.put(objectKey, bytes, {
    httpMetadata: { contentType: mime, cacheControl: 'private, no-store' },
    customMetadata: { courierUid: uid, evidenceId, purpose },
  });
  const record = { id: evidenceId, courierUid: uid, purpose, mime, size: bytes.length, objectKey, createdAt: Date.now() };
  try {
    await db.ref(`${ROOT}/kycEvidence/${uid}/${evidenceId}`).set(record);
  } catch (error) {
    await env.MSDN_DELIVERY_BUCKET.delete(objectKey).catch(() => {});
    throw error;
  }
  await audit(db, uid, 'courier_kyc_uploaded', 'courier_kyc', evidenceId, { purpose, size: bytes.length });
  return { ok: true, evidenceId, purpose };
}

async function downloadCourierKyc(db, env, uid, body) {
  if (!isFounder(uid)) return json({ ok: false, message: 'Accès réservé au Fondateur principal.' }, 403);
  const courierUid = text(body.courierUid, 128, 5);
  const evidenceId = text(body.evidenceId, 180, 1);
  if (!courierUid || !keyOk(courierUid) || !evidenceId || !keyOk(evidenceId)) return json({ ok: false, message: 'Justificatif introuvable.' }, 404);
  const evidence = await read(db, `${ROOT}/kycEvidence/${courierUid}/${evidenceId}`);
  if (!evidence || evidence.courierUid !== courierUid) return json({ ok: false, message: 'Justificatif introuvable.' }, 404);
  if (!env.MSDN_DELIVERY_BUCKET || typeof env.MSDN_DELIVERY_BUCKET.get !== 'function') return json({ ok: false, message: 'Stockage privé indisponible.' }, 503);
  const object = await env.MSDN_DELIVERY_BUCKET.get(evidence.objectKey);
  if (!object) return json({ ok: false, message: 'Fichier justificatif introuvable.' }, 404);
  return new Response(object.body, { status: 200, headers: { 'content-type': evidence.mime, 'content-length': String(evidence.size), 'cache-control': 'private, no-store', 'content-disposition': 'inline', 'x-content-type-options': 'nosniff' } });
}

async function submitCourierReview(db, uid, body) {
  const missionId = text(body.missionId, 180, 1);
  const rating = Number(body.rating);
  const comment = text(body.comment || '', 800, 0);
  if (!missionId || !keyOk(missionId) || !Number.isInteger(rating) || rating < 1 || rating > 5) throw new DeliveryError('Choisis une note de 1 à 5 étoiles.');
  const mission = await getMission(db, missionId);
  if (mission.status !== 'delivered' || !mission.deliveredAt) throw new DeliveryError('Tu pourras noter le livreur après la confirmation de livraison.', 409);
  if (![mission.buyerUid, mission.sellerUid].includes(uid)) throw new DeliveryError('Seuls l’acheteur et le vendeur de cette commande peuvent noter le livreur.', 403);
  if (!mission.courierUid) throw new DeliveryError('Livreur introuvable.', 409);
  const reviewRef = db.ref(`${ROOT}/courierReviews/${missionId}/${uid}`);
  const existing = await reviewRef.get();
  if (existing.exists()) throw new DeliveryError('Tu as déjà envoyé ton avis pour cette livraison.', 409);
  const row = { id: `${missionId}_${uid}`, missionId, courierUid: mission.courierUid, reviewerUid: uid, reviewerRole: uid === mission.buyerUid ? 'buyer' : 'seller', rating, comment: comment || '', createdAt: Date.now(), verifiedDelivery: true };
  const saved = await reviewRef.transaction(current => current == null ? row : undefined);
  if (!saved.committed) throw new DeliveryError('Un avis existe déjà pour cette livraison.', 409);
  const reviews = await read(db, `${ROOT}/courierReviews`) || {};
  const courierReviews = Object.values(reviews).flatMap(group => Object.values(group || {})).filter(item => item && item.courierUid === mission.courierUid && item.verifiedDelivery === true);
  const count = courierReviews.length;
  const average = count ? Math.round(courierReviews.reduce((sum, item) => sum + Number(item.rating || 0), 0) / count * 100) / 100 : 0;
  const deliveredIndex = await read(db, `${ROOT}/missionsByCourier/${mission.courierUid}`) || {};
  const deliveredIds = Object.keys(deliveredIndex).slice(-500);
  const courierMissions = await Promise.all(deliveredIds.map(id => read(db, `${ROOT}/missions/${id}`).catch(() => null)));
  const completed = courierMissions.filter(item => item && item.status === 'delivered').length;
  const failed = courierMissions.filter(item => item && ['cancelled', 'failed'].includes(item.status)).length;
  const total = completed + failed;
  await db.ref(`${ROOT}/couriers/${mission.courierUid}/publicStats`).set({ ratingAverage: average, ratingCount: count, completedDeliveries: completed, successRate: total ? Math.round(completed / total * 1000) / 10 : 100, updatedAt: Date.now() });
  await audit(db, uid, 'courier_review_submitted', 'courier_review', row.id, { rating, reviewerRole: row.reviewerRole });
  return { ok: true, message: 'Merci. Ton avis vérifié a été publié.', stats: { ratingAverage: average, ratingCount: count, completedDeliveries: completed } };
}

async function applyCourier(db, env, uid, body, profile, authUser) {
  const verifiedProfileName = text(profile?.name || profile?.displayName, 90, 2);
  const name = verifiedProfileName || text(body.name, 90, 2);
  const phone = text(body.phone || profile?.phone, 24, 6);
  const verifiedEmail = text(authUser?.email, 254, 6)?.toLowerCase();
  // Même vérification que les autres applications MSDN : le lien envoyé à l’adresse du compte.
  if (authUser?.email_verified !== true || !verifiedEmail) throw new DeliveryError('Ouvre le lien de vérification reçu par e-mail avant de soumettre ta demande.', 403, 'EMAIL_NOT_VERIFIED');
  const country = text(body.country || 'Niger', 80, 2);
  const region = text(body.region || '', 100, 0) || '';
  const city = text(body.city, 80, 2);
  const zone = text(body.zone, 120, 2);
  if (!name || !phone || !country || !city || !zone) throw new DeliveryError('Indique ton nom, ton téléphone, ton pays, ta ville et ta zone de livraison.')
  if (!/^[+0-9() .-]{6,24}$/.test(phone)) throw new DeliveryError('Numéro de téléphone invalide.');
  const identityType = ['cni', 'passport', 'consular'].includes(String(body.identityType || '')) ? String(body.identityType) : '';
  const transportType = ['motorized', 'non_motorized'].includes(String(body.transportType || '')) ? String(body.transportType) : '';
  const evidenceIds = body.kycEvidenceIds && typeof body.kycEvidenceIds === 'object' ? body.kycEvidenceIds : {};
  if (!identityType || !transportType) throw new DeliveryError('Choisis le type de pièce d’identité et le type de transport.');
  const requiredPurposes = ['identity_front', 'identity_back', 'selfie_identity', ...(transportType === 'motorized' ? ['driver_permit'] : [])];
  const verifiedEvidence = {};
  for (const purpose of requiredPurposes) {
    const evidenceId = text(evidenceIds[purpose], 180, 1);
    if (!evidenceId || !keyOk(evidenceId)) throw new DeliveryError('Ajoute le recto, le verso, le selfie avec la pièce et le permis si tu utilises un véhicule motorisé.');
    const evidence = await read(db, `${ROOT}/kycEvidence/${uid}/${evidenceId}`);
    if (!evidence || evidence.courierUid !== uid || evidence.purpose !== purpose) throw new DeliveryError('Un justificatif ne correspond pas à cette demande.', 403);
    if (!env.MSDN_DELIVERY_BUCKET || typeof env.MSDN_DELIVERY_BUCKET.get !== 'function' || !await env.MSDN_DELIVERY_BUCKET.get(evidence.objectKey)) throw new DeliveryError('Un justificatif est manquant dans le stockage privé.', 409);
    verifiedEvidence[purpose] = evidenceId;
  }
  const existing = await read(db, `${ROOT}/couriers/${uid}`);
  if (existing?.status === 'pending') throw new DeliveryError('Ta demande est déjà en cours de vérification.', 409);
  if (existing?.status === 'approved' || existing?.status === 'suspended') {
    throw new DeliveryError('Ton profil livreur est déjà vérifié ou suspendu. Contacte le support pour une révision.', 409);
  }
  const now = Date.now();
  await db.ref(`${ROOT}/couriers/${uid}`).set({
    uid, memberUid: uid, name, phone, country, region, city, zone,
    profileEmail: String(profile?.email || '').slice(0, 180),
    status: 'pending', availability: 'offline', identityVerified: false,
    kyc: { identityType, transportType, evidenceIds: verifiedEvidence, submittedAt: now, status: 'pending' },
    appliedAt: existing?.appliedAt || now,
    updatedAt: now,
    ...(existing?.reviewNote ? { reviewNote: existing.reviewNote } : {}),
  });
  await audit(db, uid, 'courier_application_submitted', 'courier', uid, { country, region, city, zone });
  await notifyFounder(db, { title: 'Nouvelle demande livreur', message: `${name} demande à rejoindre MSDN DELIVERY (${city}).`, url: '/fondateur/' }).catch(() => {});
  return { ok: true, message: 'Demande envoyée. Tu recevras une notification après vérification.' };
}

// Le livreur corrige son téléphone et sa zone de base. Le statut de vérification, l'identité
// et la disponibilité ne sont jamais modifiables ici : seule une décision du Fondateur change le statut.
async function updateCourierProfile(db, uid, body, profile) {
  const courier = await read(db, `${ROOT}/couriers/${uid}`);
  if (!canEditCourierProfile(courier)) throw new DeliveryError('Ton profil livreur ne peut pas être modifié pour le moment. Contacte l’assistance MSDN.', 403);
  const phone = text(profile?.phone || body.phone, 24, 6);
  const country = text(body.country, 80, 2);
  const region = text(body.region || '', 100, 0) || '';
  const city = text(body.city, 80, 2);
  const zone = text(body.zone, 120, 2);
  if (!phone || !country || !city || !zone) throw new DeliveryError('Indique ton téléphone, ton pays, ta ville et ta zone exacte.');
  if (!/^[+0-9() .-]{6,24}$/.test(phone)) throw new DeliveryError('Numéro de téléphone invalide.');
  const now = Date.now();
  await db.ref(`${ROOT}/couriers/${uid}`).update({ phone, country, region, city, zone, profileUpdatedAt: now, updatedAt: now });
  await audit(db, uid, 'courier_profile_updated', 'courier', uid, { country, region, city, zone, phoneChanged: phone !== courier.phone });
  return { ok: true, message: 'Ton profil livreur est à jour.' };
}

async function setAvailability(db, uid, body) {
  const courier = await read(db, `${ROOT}/couriers/${uid}`);
  if (!courier || courier.status !== 'approved') throw new DeliveryError('Ton profil livreur doit être vérifié avant de passer en ligne.', 403);
  const availability = body.availability === 'online' ? 'online' : body.availability === 'offline' ? 'offline' : null;
  if (!availability) throw new DeliveryError('Disponibilité invalide.');
  await db.ref(`${ROOT}/couriers/${uid}`).update({ availability, updatedAt: Date.now() });
  await audit(db, uid, 'courier_availability_changed', 'courier', uid, { availability });
  return { ok: true, availability };
}

async function updateCourierTariffs(db, uid, body) {
  const courier = await read(db, `${ROOT}/couriers/${uid}`);
  if (!courier || courier.status !== 'approved') throw new DeliveryError('Ton profil doit être vérifié avant de publier tes tarifs.', 403);
  if (!Array.isArray(body.tariffs) || body.tariffs.length > 40) throw new DeliveryError('Ajoute au maximum 40 tarifs par profil.');
  const seen = new Set();
  const tariffs = body.tariffs.map((row) => {
    const city = text(row?.city, 80, 2);
    const region = text(row?.region || '', 100, 0) || '';
    const zone = text(row?.zone, 120, 2);
    const fee = Number(row?.fee);
    // Pays facultatif : absent, la ligne couvre le pays du profil (compatibilité des grilles existantes).
    const rawCountry = String(row?.country ?? '').trim();
    const country = rawCountry ? text(rawCountry, 80, 2) : '';
    if (!city || !zone || (rawCountry && !country) || !Number.isSafeInteger(fee) || fee < 100 || fee > 500000) {
      throw new DeliveryError('Chaque tarif doit avoir une ville, un quartier et un prix entier entre 100 et 500 000 FCFA.');
    }
    const key = `${normalizedPlace(country || courier.country || 'Niger')}|${normalizedPlace(region)}|${normalizedPlace(city)}|${normalizedPlace(zone)}`;
    if (seen.has(key)) throw new DeliveryError(`Le tarif « ${city} · ${zone} » est en double.`);
    seen.add(key);
    return { ...(country ? { country } : {}), ...(region ? { region } : {}), city, zone, fee, active: true, updatedAt: Date.now() };
  });
  await db.ref(`${ROOT}/couriers/${uid}`).update({ tariffs, tariffUpdatedAt: Date.now(), updatedAt: Date.now() });
  await audit(db, uid, 'courier_tariffs_updated', 'courier', uid, { count: tariffs.length, cityCount: new Set(tariffs.map(row => normalizedPlace(row.city))).size });
  return { ok: true, tariffs, message: tariffs.length ? 'Tes tarifs sont enregistrés. MSDN les comparera automatiquement pour les nouvelles commandes.' : 'Tes tarifs ont été retirés. Tu ne recevras pas de commande tant que tu n’en auras pas publié.' };
}

async function quoteDelivery(db, uid, body) {
  const country = text(body.country, 80, 2);
  const region = text(body.region || '', 100, 0) || '';
  const city = text(body.city, 80, 2);
  const zone = text(body.zone, 120, 2);
  if (!country || !city || !zone) throw new DeliveryError('Indique le pays, la ville et le quartier exact pour calculer le tarif.');
  const now = Date.now();
  const courierRows = await read(db, `${ROOT}/couriers`);
  const candidates = Object.entries(courierRows || {}).filter(([courierUid, courier]) => {
    if (!keyOk(courierUid) || !courier || courier.status !== 'approved' || courier.availability !== 'online') return false;
    return !!courierTariffFor(courier, { country, region, city, zone });
  }).slice(0, 100);
  if (!candidates.length) throw new DeliveryError('Aucun livreur vérifié et disponible n’a encore fixé de tarif pour ce quartier. Essaie plus tard ou choisis le retrait personnel.', 409, 'NO_DELIVERY_RATE');
  const loads = await Promise.all(candidates.map(async ([courierUid]) => [courierUid, await countCourierLoad(db, courierUid)]));
  const selected = chooseAutomaticCourier({
    country, region, city, zone,
    couriers: Object.fromEntries(candidates),
    loadByUid: Object.fromEntries(loads),
    now,
    maxActive: AUTO_DISPATCH_MAX_ACTIVE,
    requireTariff: true,
  });
  if (!selected || !selected.tariff) throw new DeliveryError('Aucun livreur ne peut prendre cette zone pour le moment.', 409, 'NO_DELIVERY_RATE');
  const id = db.ref(`${ROOT}/quotes`).push().key;
  if (!id) throw new DeliveryError('Impossible de créer le devis de livraison.', 503);
  const expiresAt = now + 20 * 60 * 1000;
  const quote = {
    id, buyerUid: uid, country, region, city, zone,
    fee: selected.tariff.fee, currency: 'XOF',
    quotedCourierUid: selected.uid,
    status: 'active', createdAt: now, expiresAt,
  };
  await db.ref(`${ROOT}/quotes/${id}`).set(quote);
  await audit(db, uid, 'delivery_quote_created', 'delivery_quote', id, { country, region, city, zone, fee: quote.fee });
  return { ok: true, quoteId: id, fee: quote.fee, currency: 'XOF', expiresAt, message: 'Tarif calculé selon les prix publiés par les livreurs vérifiés de cette zone. À régler directement au livreur à la réception.' };
}

function normalizedPlace(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

const AUTO_DISPATCH_MAX_ACTIVE = 3;
const AUTO_DISPATCH_LOCK_MS = 90 * 1000;

async function countCourierLoad(db, courierUid) {
  const index = await read(db, `${ROOT}/missionsByCourier/${courierUid}`) || {};
  const ids = Object.keys(index).slice(-30).filter(keyOk);
  const missions = await Promise.all(ids.map(id => read(db, `${ROOT}/missions/${id}`).catch(() => null)));
  return missions.filter(active).length;
}

async function autoAssignOrder(db, sellerUid, orderId) {
  const order = await read(db, `${SHOP}/sellerOrders/${sellerUid}/${orderId}`);
  if (!isPaidPhysicalOrder(order, sellerUid)) return { status: 'not_eligible' };
  const country = text(order.deliveryCountry, 80, 2);
  const region = text(order.deliveryRegion || '', 100, 0) || '';
  const city = text(order.deliveryCity, 80, 2);
  const zone = text(order.deliveryZone, 120, 2) || '';
  if (!country || !city) return { status: 'missing_destination' };

  const indexRef = db.ref(`${ROOT}/orderMissionIndex/${orderId}`);
  const now = Date.now();
  const claim = await indexRef.transaction(current => {
    const status = String(current?.status || '');
    if (ACTIVE_MISSION_STATUSES.includes(status) || status === 'delivered') return;
    if (status === 'searching' && now - Number(current?.lockAt || 0) < AUTO_DISPATCH_LOCK_MS) return;
    return {
      ...(current || {}),
      status: 'searching',
      lockAt: now,
      sellerUid,
      orderId,
      updatedAt: now,
      attempts: Number(current?.attempts || 0) + 1,
    };
  });
  if (!claim.committed) return { status: 'already_claimed' };

  try {
    const [courierRows, index] = await Promise.all([
      read(db, `${ROOT}/couriers`),
      read(db, `${ROOT}/orderMissionIndex/${orderId}`),
    ]);
    const declined = index?.declinedCouriers || {};
    const countryKey = normalizedPlace(country);
    const cityKey = normalizedPlace(city);
    const quote = order.deliveryQuoteId ? await read(db, `${ROOT}/quotes/${order.deliveryQuoteId}`).catch(() => null) : null;
    if (order.deliveryQuoteId && (!quote || quote.buyerUid !== order.buyerUid || Number(quote.fee) !== Number(order.courierFee) || normalizedPlace(quote.country) !== countryKey || normalizedPlace(quote.region || '') !== normalizedPlace(region) || normalizedPlace(quote.city) !== cityKey || normalizedPlace(quote.zone) !== normalizedPlace(zone))) {
      await indexRef.update({ status: 'searching', lockAt: null, lastAttemptAt: now, quoteErrorAt: now, updatedAt: now });
      await notify(db, order.buyerUid, 'Devis de livraison à vérifier', 'Le tarif de livraison n’a pas pu être confirmé. Contacte le support MSDN avant qu’un nouveau tarif soit appliqué.', '/shop/');
      return { status: 'quote_invalid' };
    }
    const eligible = Object.entries(courierRows || {}).filter(([uid, courier]) => {
      if (!keyOk(uid) || !courier || courier.status !== 'approved' || courier.availability !== 'online') return false;
      if (declined[uid] && now - Number(declined[uid]) < 24 * 60 * 60 * 1000) return false;
      if (quote) {
        const tariff = courierTariffFor(courier, { country, region, city, zone });
        return !!tariff && tariff.fee === Number(quote.fee);
      }
      return normalizedPlace(courier.country || 'Niger') === countryKey &&
        normalizedPlace(courier.city) === cityKey &&
        normalizedPlace(courier.region || '') === normalizedPlace(region);
    }).slice(0, 60);
    if (!eligible.length) {
      await indexRef.update({ status: 'searching', lockAt: null, lastAttemptAt: now, updatedAt: now });
      return { status: 'no_courier' };
    }

    if (!keyOk(order.buyerUid)) throw new DeliveryError('Le destinataire de cette commande est introuvable.', 409);
    const loadRows = await Promise.all(eligible.map(async ([uid]) => [uid, await countCourierLoad(db, uid)]));
    const selected = chooseAutomaticCourier({
      country, region, city, zone, couriers: Object.fromEntries(eligible),
      loadByUid: Object.fromEntries(loadRows), declinedCouriers: declined,
      now, maxActive: AUTO_DISPATCH_MAX_ACTIVE,
      ...(order.deliveryQuoteId ? { requireTariff: true, tariffFee: Number(order.courierFee) } : {}),
    });
    if (!selected) {
      await indexRef.update({ status: 'searching', lockAt: null, lastAttemptAt: now, updatedAt: now });
      return { status: 'courier_capacity_full' };
    }

    const courierUid = selected.uid;
    const pickupStore = await read(db, `${SHOP}/stores/${sellerUid}`).catch(() => null);
    const id = db.ref(`${ROOT}/missions`).push().key;
    const expectedDeliveryAt = now + 48 * 60 * 60 * 1000;
    const mission = {
      id, orderId, sellerUid, buyerUid: order.buyerUid, courierUid,
      orderTitle: orderTitle(order), amount: number(order.total),
      ...(order.deliveryQuoteId ? { deliveryQuoteId: order.deliveryQuoteId, courierFee: Number(order.courierFee), currency: 'XOF' } : {}),
      country, region, city, zone: zone || String(selected.courier.zone || ''),
      status: 'offered', createdAt: now, updatedAt: now,
      expectedDeliveryAt, deliveryWindowHours: 48,
      pickupStoreName: String(pickupStore?.name || 'Boutique du vendeur').slice(0, 120),
      pickupStoreAddress: String(pickupStore?.location || '').slice(0, 500),
      pickupStorePhone: String(pickupStore?.phone || pickupStore?.whatsapp || '').slice(0, 30),
      pickupStoreCity: String(pickupStore?.city || city).slice(0, 80),
      dispatchMethod: 'automatic', tracking: { active: false, consentGranted: false },
    };
    const finalClaim = await indexRef.transaction(current => {
      if (!current || current.status !== 'searching' || Number(current.lockAt || 0) !== now) return;
      return {
        ...current, missionId: id, status: 'offered', lockAt: null,
        courierUid, offeredAt: now, updatedAt: now,
      };
    });
    if (!finalClaim.committed) return { status: 'claim_lost' };
    await db.ref(ROOT).update({
      [`missions/${id}`]: mission,
      [`missionsByCourier/${courierUid}/${id}`]: true,
      [`missionsByBuyer/${order.buyerUid}/${id}`]: true,
      [`missionsBySeller/${sellerUid}/${id}`]: true,
      [`couriers/${courierUid}/lastAssignedAt`]: now,
      [`couriers/${courierUid}/updatedAt`]: now,
    });
    await writeEvent(db, id, 'mission_automatically_offered', 'system', { courierUid, orderId, country, region, city, zone });
    await notify(db, courierUid, 'Nouvelle livraison disponible', `MSDN t’a sélectionné automatiquement pour une commande à ${city}${zone ? ` · ${zone}` : ''}. Accepte ou refuse la mission.`, '/shop/livreur');
    await notify(db, order.buyerUid, 'Recherche d’un livreur', `MSDN a sélectionné un livreur vérifié dans ta zone. Tarif convenu : ${Number(order.courierFee || 0).toLocaleString('fr-FR')} FCFA, à régler directement au livreur à la réception.`, '/shop/');
    await notify(db, sellerUid, 'Livreur sélectionné automatiquement', `Un livreur vérifié de ${city} a été sollicité pour la commande ${orderId}.`, '/shop/');
    await audit(db, 'system', 'automatic_courier_assignment', 'mission', id, { orderId, courierUid, country, city, zone });
    return { status: 'offered', missionId: id, courierUid };
  } catch (error) {
    await indexRef.update({ status: 'searching', lockAt: null, lastErrorAt: Date.now(), updatedAt: Date.now() }).catch(() => {});
    throw error;
  }
}

async function assignMission() {
  throw new DeliveryError('Le choix manuel du livreur est désactivé. MSDN sélectionne automatiquement un livreur vérifié selon le pays, la ville, la zone et sa disponibilité.', 410, 'AUTO_ASSIGNMENT_ONLY');
}

async function respondMission(db, uid, body) {
  const id = text(body.missionId, 180, 1);
  if (!id || !keyOk(id)) throw new DeliveryError('Mission invalide.');
  const mission = await getMission(db, id);
  if (!canAcceptMission(mission, uid)) throw new DeliveryError('Cette mission n’est plus disponible.', 409);
  const now = Date.now();
  const response = body.response === 'accept' ? 'accepted' : body.response === 'decline' ? 'declined' : null;
  if (!response) throw new DeliveryError('Réponse à la mission invalide.');
  const sourceMission = mission.transferFromMissionId ? await getMission(db, mission.transferFromMissionId) : null;
  if (sourceMission && (sourceMission.status !== 'transfer_pending' || sourceMission.transferToMissionId !== id)) {
    throw new DeliveryError('Cette demande de transfert n’est plus valide.', 409);
  }
  const patch = {
    [`missions/${id}/status`]: response,
    [`missions/${id}/updatedAt`]: now,
    [`orderMissionIndex/${mission.orderId}/status`]: response,
    [`orderMissionIndex/${mission.orderId}/updatedAt`]: now,
  };
  if (response === 'accepted') patch[`missions/${id}/acceptedAt`] = now;
  else {
    patch[`missions/${id}/declinedAt`] = now;
    patch[`missions/${id}/declineReason`] = text(body.reason, 160) || '';
    patch[`orderMissionIndex/${mission.orderId}/declinedCouriers/${uid}`] = now;
    patch[`orderMissionIndex/${mission.orderId}/status`] = 'declined';
    patch[`orderMissionIndex/${mission.orderId}/lockAt`] = null;
  }
  if (sourceMission && response === 'accepted') {
    patch[`missions/${sourceMission.id}/status`] = 'transferred';
    patch[`missions/${sourceMission.id}/transferredAt`] = now;
    patch[`missions/${sourceMission.id}/transferAcceptedBy`] = uid;
    patch[`missions/${sourceMission.id}/updatedAt`] = now;
    patch[`orderMissionIndex/${mission.orderId}/missionId`] = id;
    if (sourceMission.transferHandoverRequired !== true) {
      patch[`missions/${sourceMission.id}/transferHandoverConfirmedAt`] = now;
      patch[`missions/${id}/transferHandoverConfirmedAt`] = now;
    }
  } else if (sourceMission && response === 'declined') {
    const restoredStatus = ['accepted', 'picked_up', 'in_transit'].includes(sourceMission.transferOriginalStatus) ? sourceMission.transferOriginalStatus : 'accepted';
    patch[`missions/${sourceMission.id}/status`] = restoredStatus;
    patch[`missions/${sourceMission.id}/transferDeclinedAt`] = now;
    patch[`missions/${sourceMission.id}/transferDeclinedBy`] = uid;
    patch[`missions/${sourceMission.id}/transferToMissionId`] = null;
    patch[`missions/${sourceMission.id}/transferOriginalStatus`] = null;
    patch[`missions/${sourceMission.id}/transferHandoverRequired`] = null;
    patch[`missions/${sourceMission.id}/transferHandoverConfirmedAt`] = null;
    patch[`missions/${sourceMission.id}/tracking`] = { ...(sourceMission.tracking || {}), active: false, consentGranted: false, stoppedAt: now };
    patch[`missions/${sourceMission.id}/updatedAt`] = now;
    patch[`orderMissionIndex/${mission.orderId}/missionId`] = sourceMission.id;
    patch[`orderMissionIndex/${mission.orderId}/status`] = restoredStatus;
  }
  await db.ref(ROOT).update(patch);
  if (sourceMission && response === 'accepted') {
    await writeEvent(db, sourceMission.id, 'transfer_accepted_by_new_courier', uid, { newMissionId: id });
    await notify(db, sourceMission.courierUid, 'Transfert accepté', 'Le nouveau livreur a accepté la mission. Confirme-lui la remise du colis dans MSDN DELIVERY.', '/livreur/');
  } else if (sourceMission && response === 'declined') {
    await writeEvent(db, sourceMission.id, 'transfer_declined', uid, { declinedMissionId: id });
    await notify(db, sourceMission.courierUid, 'Transfert refusé', 'Le transfert a été refusé. La mission revient à ton espace ; le suivi GPS reste arrêté jusqu’à une nouvelle autorisation.', '/livreur/');
  }
  await writeEvent(db, id, sourceMission ? (response === 'accepted' ? 'transfer_accepted' : 'transfer_declined') : (response === 'accepted' ? 'mission_accepted' : 'mission_declined'), uid, sourceMission ? { transferFromMissionId: sourceMission.id } : {});
  await notify(db, mission.sellerUid, response === 'accepted' ? 'Livreur confirmé' : 'Mission refusée', response === 'accepted' ? 'Le livreur a accepté la mission.' : 'Le livreur a refusé. MSDN recherche automatiquement un autre livreur vérifié.', '/utilisateur/');
  await notify(db, mission.buyerUid, response === 'accepted' ? 'Livraison en préparation' : 'Mission refusée', response === 'accepted' ? 'Le livreur a accepté la mission. Le suivi GPS reste désactivé tant qu’il ne l’active pas.' : 'Le livreur proposé a refusé. MSDN recherche automatiquement un autre livreur disponible dans ta zone.', '/utilisateur/');
  return { ok: true, message: response === 'accepted' ? 'Mission acceptée.' : 'Mission refusée. MSDN recherchera automatiquement un autre livreur.' };
}

async function issuePickupCode(db, uid, body) {
  const id = text(body.missionId, 180, 1);
  const mission = id && keyOk(id) ? await getMission(db, id) : null;
  if (!mission || mission.sellerUid !== uid || mission.status !== 'accepted') {
    throw new DeliveryError('Le code de retrait est disponible pour le vendeur lorsque le livreur a accepté la mission.', 409);
  }
  const code = randomOtp();
  const salt = crypto.randomUUID();
  const now = Date.now();
  const expiresAt = now + 30 * 60 * 1000;
  const otpHash = await digest(`${salt}|${id}|${uid}|${code}`);
  await db.ref(`${ROOT}/missions/${id}/pickupCode`).set({ salt, hash: otpHash, expiresAt, attempts: 0, used: false, createdAt: now });
  await writeEvent(db, id, 'seller_pickup_code_created', uid, { expiresAt });
  await notify(db, mission.courierUid, 'Code de retrait prêt', 'Le vendeur a préparé le code de remise. Présente-toi à sa boutique et demande-le au moment où le colis t’est remis.', '/shop/livreur');
  return { ok: true, code, expiresAt, message: 'Code de remise prêt. Donne-le au livreur uniquement lorsque tu lui remets réellement le colis.' };
}

async function pickupMission(db, uid, body) {
  const id = text(body.missionId, 180, 1);
  const code = text(body.code, 6, 6);
  const mission = id && keyOk(id) ? await getMission(db, id) : null;
  if (!mission || mission.courierUid !== uid || mission.status !== 'accepted') {
    throw new DeliveryError('La mission doit être acceptée avant la prise en charge.', 409);
  }
  if (!code || !/^\d{6}$/.test(code)) throw new DeliveryError('Saisis le code de remise à 6 chiffres communiqué par le vendeur.');
  const sourceMission = mission.transferFromMissionId ? await getMission(db, mission.transferFromMissionId) : null;
  if (sourceMission && (sourceMission.status !== 'transferred' || sourceMission.transferToMissionId !== id || (sourceMission.transferHandoverRequired === true && !sourceMission.transferHandoverConfirmedAt))) {
    throw new DeliveryError('Le premier livreur doit confirmer la remise du colis avant ta prise en charge.', 409);
  }
  const otpRef = db.ref(`${ROOT}/missions/${id}/pickupCode`);
  const otp = await read(db, `${ROOT}/missions/${id}/pickupCode`);
  if (!otp || otp.used === true || Number(otp.expiresAt || 0) < Date.now()) throw new DeliveryError('Demande au vendeur de générer un nouveau code de remise.', 409);
  if (Number(otp.attempts || 0) >= 5) throw new DeliveryError('Trop de tentatives. Contacte le support MSDN pour vérifier la remise.', 429);
  const candidate = await digest(`${otp.salt}|${id}|${mission.sellerUid}|${code}`);
  if (candidate !== otp.hash) {
    await otpRef.transaction(current => {
      if (!current || current.used === true || current.hash !== otp.hash) return;
      return { ...current, attempts: Math.min(5, Number(current.attempts || 0) + 1), lastAttemptAt: Date.now() };
    });
    await writeEvent(db, id, 'pickup_code_failed', uid);
    throw new DeliveryError('Code de remise incorrect. Vérifie avec le vendeur avant de réessayer.', 400, 'PICKUP_CODE_INVALID');
  }
  const now = Date.now();
  const consumed = await otpRef.transaction(current => {
    if (!current || current.used === true || current.hash !== otp.hash || Number(current.expiresAt || 0) < now || Number(current.attempts || 0) >= 5) return;
    return { ...current, used: true, verifiedAt: now, verifiedBy: uid };
  });
  if (!consumed.committed) throw new DeliveryError('Le code de remise a changé, a expiré ou a déjà été utilisé. Demande au vendeur de le renouveler.', 409);
  const patch = {
    [`missions/${id}/status`]: 'picked_up',
    [`missions/${id}/pickedUpAt`]: now,
    [`missions/${id}/updatedAt`]: now,
    [`orderMissionIndex/${mission.orderId}/status`]: 'picked_up',
    [`orderMissionIndex/${mission.orderId}/updatedAt`]: now,
  };
  if (sourceMission) patch[`missions/${sourceMission.id}/transferReceivedAt`] = now;
  await db.ref(ROOT).update(patch);
  if (sourceMission) await writeEvent(db, sourceMission.id, 'parcel_received_by_new_courier', uid, { newMissionId: id });
  await writeEvent(db, id, 'parcel_picked_up', uid, { pickupCodeVerified: true, sellerUid: mission.sellerUid });
  await notify(db, mission.buyerUid, 'Colis pris en charge', 'Le vendeur a remis le colis au livreur. Le transport vers ton adresse peut commencer.', '/shop/');
  await notify(db, mission.sellerUid, 'Colis remis au livreur', 'Le code de remise a été validé. Le livreur est officiellement responsable du transport.', '/shop/');
  return { ok: true, message: 'Remise vérifiée. Tu peux maintenant livrer le colis.' };
}

async function transferMission(db, uid, body) {
  const missionId = text(body.missionId, 180, 1);
  if (!missionId || !keyOk(missionId)) throw new DeliveryError('Mission invalide.');
  const mission = await getMission(db, missionId);
  if (![mission.sellerUid, mission.courierUid].includes(uid)) throw new DeliveryError('Seul le vendeur ou le livreur affecté peut demander un transfert.', 403);
  if (!['accepted', 'picked_up', 'in_transit'].includes(mission.status) || mission.transferToMissionId) throw new DeliveryError('Cette mission ne peut pas être transférée dans son état actuel.', 409);

  // Le serveur choisit lui-même le partenaire de remplacement : aucun UID de livreur
  // transmis par le vendeur ou le livreur n'est utilisé.
  const country = text(mission.country || 'Niger', 80, 2);
  const region = text(mission.region || '', 100, 0) || '';
  const city = text(mission.city, 80, 2);
  const zone = text(mission.zone, 120, 0) || '';
  if (!country || !city) throw new DeliveryError('Destination de livraison incomplète. Contacte le support MSDN.', 409);
  const now = Date.now();
  const courierRows = await read(db, `${ROOT}/couriers`) || {};
  const eligible = Object.entries(courierRows).filter(([candidateUid, courier]) => {
    if (!keyOk(candidateUid) || candidateUid === mission.courierUid || !courier) return false;
    if (courier.status !== 'approved' || courier.availability !== 'online') return false;
    if (mission.deliveryQuoteId) {
      const tariff = courierTariffFor(courier, { country, region, city, zone });
      return !!tariff && tariff.fee === Number(mission.courierFee);
    }
    return normalizedPlace(courier.country || 'Niger') === normalizedPlace(country) &&
      normalizedPlace(courier.city) === normalizedPlace(city) &&
      normalizedPlace(courier.region || '') === normalizedPlace(region);
  }).slice(0, 60);
  if (!eligible.length) throw new DeliveryError('Aucun autre livreur vérifié et disponible dans cette ville pour le moment. Réessaie plus tard ou contacte le support.', 409, 'NO_REPLACEMENT_COURIER');
  const loadRows = await Promise.all(eligible.map(async ([candidateUid]) => [candidateUid, await countCourierLoad(db, candidateUid)]));
  const selected = chooseAutomaticCourier({
    country, region, city, zone,
    couriers: Object.fromEntries(eligible),
    loadByUid: Object.fromEntries(loadRows),
    now,
    maxActive: AUTO_DISPATCH_MAX_ACTIVE,
    ...(mission.deliveryQuoteId ? { requireTariff: true, tariffFee: Number(mission.courierFee) } : {}),
  });
  if (!selected) throw new DeliveryError('Aucun livreur de remplacement ne respecte les critères de disponibilité, de tarif et de charge. Réessaie plus tard.', 409, 'NO_REPLACEMENT_COURIER');
  const courierUid = selected.uid;
  const newId = db.ref(`${ROOT}/missions`).push().key;
  const newMission = {
    id: newId, orderId: mission.orderId, sellerUid: mission.sellerUid, buyerUid: mission.buyerUid,
    courierUid, orderTitle: mission.orderTitle || 'Commande MSDN', amount: mission.amount || null,
    ...(mission.deliveryQuoteId ? { deliveryQuoteId: mission.deliveryQuoteId, courierFee: Number(mission.courierFee), currency: 'XOF' } : {}),
    country, region, city, zone: zone || String(selected.courier.zone || ''),
    status: 'offered', createdAt: now, updatedAt: now,
    expectedDeliveryAt: Number(mission.expectedDeliveryAt || (Number(mission.createdAt || now) + 48 * 60 * 60 * 1000)),
    deliveryWindowHours: Number(mission.deliveryWindowHours || 48),
    ...(mission.late === true ? { late: true, lateAt: mission.lateAt || now } : {}),
    pickupStoreName: mission.pickupStoreName || 'Boutique du vendeur',
    pickupStoreAddress: mission.pickupStoreAddress || '',
    pickupStorePhone: mission.pickupStorePhone || '',
    pickupStoreCity: mission.pickupStoreCity || city,
    transferFromMissionId: missionId, transferFromCourierUid: mission.courierUid,
    transferHandoverRequired: ['picked_up', 'in_transit'].includes(mission.status), transferRequestedBy: uid, transferRequestedAt: now,
    dispatchMethod: 'automatic_transfer',
    tracking: { active: false, consentGranted: false },
  };
  const indexRef = db.ref(`${ROOT}/orderMissionIndex/${mission.orderId}`);
  const previousIndex = await read(db, `${ROOT}/orderMissionIndex/${mission.orderId}`);
  if (!previousIndex || previousIndex.missionId !== missionId || previousIndex.status !== mission.status) {
    throw new DeliveryError('Cette mission a changé entre-temps. Actualise la page avant de réessayer.', 409, 'MISSION_STATE_CHANGED');
  }
  const claim = await indexRef.transaction(current => {
    if (!current || current.missionId !== missionId || current.status !== mission.status) return;
    return { missionId: newId, status: 'offered', sellerUid: mission.sellerUid, updatedAt: now };
  });
  if (!claim.committed) throw new DeliveryError('Cette mission a déjà été modifiée. Actualise la page.', 409, 'MISSION_STATE_CHANGED');
  try {
    await db.ref(ROOT).update({
      [`missions/${missionId}/status`]: 'transfer_pending',
      [`missions/${missionId}/transferOriginalStatus`]: mission.status,
      [`missions/${missionId}/transferToMissionId`]: newId,
      [`missions/${missionId}/transferInitiatedBy`]: uid,
      [`missions/${missionId}/transferRequestedAt`]: now,
      [`missions/${missionId}/transferHandoverRequired`]: ['picked_up', 'in_transit'].includes(mission.status),
      [`missions/${missionId}/tracking/active`]: false,
      [`missions/${missionId}/tracking/consentGranted`]: false,
      [`missions/${missionId}/tracking/stoppedAt`]: now,
      [`missions/${newId}`]: newMission,
      [`missionsByCourier/${courierUid}/${newId}`]: true,
      [`missionsByBuyer/${mission.buyerUid}/${newId}`]: true,
      [`missionsBySeller/${mission.sellerUid}/${newId}`]: true,
      [`couriers/${courierUid}/lastAssignedAt`]: now,
      [`couriers/${courierUid}/updatedAt`]: now,
    });
  } catch (error) {
    await indexRef.transaction(current => current?.missionId === newId ? previousIndex : undefined).catch(() => {});
    throw error;
  }
  await writeEvent(db, missionId, 'transfer_requested', uid, { newMissionId: newId, newCourierUid: courierUid, automatic: true });
  await writeEvent(db, newId, 'transfer_proposed_to_new_courier', uid, { transferFromMissionId: missionId, previousCourierUid: mission.courierUid, automatic: true });
  await audit(db, uid, 'delivery_transfer_requested', 'mission', missionId, { newMissionId: newId, courierUid, automatic: true });
  await notify(db, courierUid, 'Proposition de transfert', `MSDN t’a sélectionné automatiquement comme remplaçant pour une livraison à ${city}${zone ? ` · ${zone}` : ''}. Accepte d’abord la mission ; la remise sera ensuite confirmée.`, '/shop/livreur');
  await notify(db, mission.courierUid, 'Transfert demandé', 'MSDN recherche automatiquement un livreur vérifié de remplacement. Le suivi GPS a été arrêté.', '/shop/livreur');
  await notify(db, mission.buyerUid, 'Changement de livreur proposé', 'Un nouveau livreur vérifié a été sélectionné automatiquement. Il doit accepter avant la remise du colis.', '/shop/');
  await notify(db, mission.sellerUid, 'Transfert de livraison proposé', 'MSDN a sélectionné automatiquement un autre livreur vérifié.', '/shop/');
  return { ok: true, message: 'Un nouveau livreur a été sélectionné automatiquement. Il doit accepter puis confirmer la réception du colis.', missionId: newId, courierUid };
}

async function confirmHandover(db, uid, body) {
  const missionId = text(body.missionId, 180, 1);
  if (!missionId || !keyOk(missionId)) throw new DeliveryError('Mission de transfert invalide.');
  const mission = await getMission(db, missionId);
  if (mission.courierUid !== uid || mission.status !== 'transferred' || !mission.transferToMissionId || mission.transferHandoverRequired !== true) {
    throw new DeliveryError('Seul le premier livreur peut confirmer cette remise après acceptation du remplaçant.', 403);
  }
  if (mission.transferHandoverConfirmedAt) throw new DeliveryError('La remise entre livreurs est déjà confirmée.', 409);
  const replacement = await getMission(db, mission.transferToMissionId);
  if (replacement.status !== 'accepted' || replacement.transferFromMissionId !== missionId) throw new DeliveryError('Le nouveau livreur doit accepter avant la remise du colis.', 409);
  const now = Date.now();
  await db.ref(ROOT).update({
    [`missions/${missionId}/transferHandoverConfirmedAt`]: now,
    [`missions/${missionId}/transferHandoverConfirmedBy`]: uid,
    [`missions/${missionId}/updatedAt`]: now,
    [`missions/${replacement.id}/transferHandoverConfirmedAt`]: now,
    [`missions/${replacement.id}/updatedAt`]: now,
  });
  await writeEvent(db, missionId, 'parcel_handed_to_new_courier', uid, { newMissionId: replacement.id, newCourierUid: replacement.courierUid });
  await writeEvent(db, replacement.id, 'handover_confirmed_by_previous_courier', uid, { previousMissionId: missionId });
  await notify(db, replacement.courierUid, 'Remise du colis confirmée', 'Le livreur précédent a confirmé la remise. Tu peux maintenant confirmer la prise en charge.', '/utilisateur/');
  await notify(db, mission.sellerUid, 'Remise entre livreurs confirmée', 'Le premier livreur a confirmé la remise au nouveau livreur.', '/utilisateur/');
  await notify(db, mission.buyerUid, 'Transfert de colis confirmé', 'La remise du colis au nouveau livreur a été enregistrée.', '/utilisateur/');
  return { ok: true, message: 'Remise entre livreurs enregistrée.' };
}

async function startTracking(db, uid, body) {
  const id = text(body.missionId, 180, 1);
  const mission = id && keyOk(id) ? await getMission(db, id) : null;
  if (!mission || !canStartTracking(mission, uid, body.consent)) throw new DeliveryError('Le suivi peut démarrer après la prise en charge et uniquement avec ton consentement.', 409);
  const now = Date.now();
  await db.ref(ROOT).update({
    [`missions/${id}/tracking`]: { ...(mission.tracking || {}), active: true, consentGranted: true, consentAt: now, stoppedAt: null },
    [`missions/${id}/status`]: 'in_transit',
    [`missions/${id}/updatedAt`]: now,
    [`orderMissionIndex/${mission.orderId}/status`]: 'in_transit',
    [`orderMissionIndex/${mission.orderId}/updatedAt`]: now,
  });
  await writeEvent(db, id, 'gps_sharing_started', uid, { consent: true });
  await notify(db, mission.buyerUid, 'Suivi disponible', 'Le livreur a activé volontairement le partage de position pour cette livraison.', '/utilisateur/');
  return { ok: true, message: 'Partage GPS activé pour cette livraison.' };
}

async function updateLocation(db, uid, body) {
  const id = text(body.missionId, 180, 1);
  const lat = number(body.lat), lon = number(body.lon), accuracy = body.accuracy == null ? null : number(body.accuracy);
  if (!id || !keyOk(id) || !validCoordinates(lat, lon, accuracy)) throw new DeliveryError('Coordonnées GPS invalides.');
  const mission = await getMission(db, id);
  if (mission.courierUid !== uid || mission.tracking?.active !== true || mission.tracking?.consentGranted !== true || mission.status !== 'in_transit') {
    throw new DeliveryError('Le partage GPS n’est pas actif pour cette mission.', 403);
  }
  const now = Date.now();
  const previous = await read(db, `${ROOT}/locations/${id}/latest`);
  if (previous?.updatedAt && now - Number(previous.updatedAt) < 10_000) return { ok: true, skipped: true, message: 'Position actualisée récemment.' };
  const location = { lat, lon, accuracy, updatedAt: now };
  await db.ref(`${ROOT}/locations/${id}`).update({ latest: location });
  const historyPath = `${ROOT}/locations/${id}/history`;
  const pointRef = db.ref(historyPath).push();
  await pointRef.set(location);
  const history = await read(db, historyPath).catch(() => null);
  const keys = Object.keys(history || {}).sort();
  if (keys.length > 200) {
    const prune = Object.fromEntries(keys.slice(0, keys.length - 200).map(key => [key, null]));
    await db.ref(historyPath).update(prune);
  }
  return { ok: true, updatedAt: now };
}

async function stopTracking(db, uid, body) {
  const id = text(body.missionId, 180, 1);
  const mission = id && keyOk(id) ? await getMission(db, id) : null;
  if (!mission || mission.courierUid !== uid || mission.tracking?.active !== true) throw new DeliveryError('Aucun partage GPS actif pour cette mission.', 409);
  const now = Date.now();
  await db.ref(`${ROOT}/missions/${id}/tracking`).update({ active: false, consentGranted: false, stoppedAt: now });
  await writeEvent(db, id, 'gps_sharing_stopped', uid, { consentRevoked: true });
  await notify(db, mission.buyerUid, 'Suivi GPS interrompu', 'Le partage GPS a été arrêté. La dernière position connue reste horodatée.', '/utilisateur/');
  return { ok: true, message: 'Partage GPS arrêté. La dernière position connue est conservée avec son heure.' };
}

async function issueReceiptCode(db, uid, body) {
  const id = text(body.missionId, 180, 1);
  const mission = id && keyOk(id) ? await getMission(db, id) : null;
  if (!mission || !canIssueReceiptCode(mission, uid)) throw new DeliveryError('Le code sera disponible après la prise en charge du colis.', 409);
  const code = randomOtp();
  const salt = crypto.randomUUID();
  const expiresAt = Date.now() + 30 * 60 * 1000;
  const otpHash = await digest(`${salt}|${id}|${uid}|${code}`);
  await db.ref(`${ROOT}/missions/${id}/receiptCode`).set({ salt, hash: otpHash, expiresAt, attempts: 0, used: false, createdAt: Date.now() });
  await writeEvent(db, id, 'receipt_code_created', uid, { expiresAt });
  return { ok: true, code, expiresAt, message: 'Code valable 30 minutes. Communique-le au livreur uniquement au moment de la remise.' };
}

async function finishDeliveryConfirmation(db, uid, mission, id, verifiedAt, proofOptions = {}) {
  const now = Number(verifiedAt) || Date.now();
  const completedAt = Date.now();
  const [buyerProfile, courierProfile] = await Promise.all([read(db, `msdn/v3/users/${mission.buyerUid}`).catch(() => null), read(db, `${ROOT}/couriers/${mission.courierUid}`).catch(() => null)]);
  const proofMethod = String(proofOptions.method || 'buyer_otp');
  const evidenceIds = Array.isArray(proofOptions.evidenceIds) ? proofOptions.evidenceIds.filter(keyOk).slice(0, 5) : [];
  const proof = { method: proofMethod, verifiedAt: now, verifiedBy: proofOptions.verifiedBy || mission.buyerUid, confirmedByUid: uid, buyerName: String(proofOptions.buyerName || buyerProfile?.name || 'Acheteur').slice(0, 90), courierUid: mission.courierUid, courierName: String(courierProfile?.name || 'Livreur').slice(0, 90), evidenceIds };
  const patch = {
    [`${SHOP}/sellerOrders/${mission.sellerUid}/${mission.orderId}/status`]: 'delivered',
    [`${SHOP}/sellerOrders/${mission.sellerUid}/${mission.orderId}/buyerConfirmedAt`]: now,
    [`${SHOP}/sellerOrders/${mission.sellerUid}/${mission.orderId}/fulfillmentStatus`]: 'received',
    [`${SHOP}/buyerOrders/${mission.buyerUid}/${mission.orderId}/status`]: 'delivered',
    [`${SHOP}/buyerOrders/${mission.buyerUid}/${mission.orderId}/buyerConfirmedAt`]: now,
    [`${SHOP}/buyerOrders/${mission.buyerUid}/${mission.orderId}/fulfillmentStatus`]: 'received',
    [`${ROOT}/missions/${id}/status`]: 'delivered',
    [`${ROOT}/missions/${id}/deliveredAt`]: now,
    [`${ROOT}/missions/${id}/updatedAt`]: completedAt,
    [`${ROOT}/missions/${id}/tracking`]: { ...(mission.tracking || {}), active: false, consentGranted: false, stoppedAt: completedAt },
    [`${ROOT}/missions/${id}/proof`]: proof,
    [`${ROOT}/missions/${id}/late`]: false,
    [`${ROOT}/missions/${id}/receiptCode/used`]: true,
    [`${ROOT}/missions/${id}/receiptCode/completedAt`]: completedAt,
    [`${ROOT}/orderMissionIndex/${mission.orderId}/status`]: 'delivered',
    [`${ROOT}/orderMissionIndex/${mission.orderId}/updatedAt`]: completedAt,
  };
  // La commande, la preuve et le statut de livraison changent dans une mise à jour RTDB atomique.
  await db.ref().update(patch);
  await writeEvent(db, id, 'delivery_confirmed', uid, { method: proofMethod, evidenceIds });
  await notify(db, mission.buyerUid, 'Livraison confirmée', `La remise du colis a été confirmée (${proofMethod}).`, '/utilisateur/');
  await notify(db, mission.sellerUid, 'Commande remise', `La remise du colis a été confirmée (${proofMethod}).`, '/utilisateur/');
  await notify(db, mission.courierUid, 'Livraison terminée', 'La remise est enregistrée. Merci d’avoir utilisé MSDN DELIVERY.', '/livreur/');
  return { ok: true, message: 'Livraison confirmée et preuve horodatée enregistrée.', proof };
}

async function confirmDelivery(db, uid, body) {
  const id = text(body.missionId, 180, 1);
  const code = text(body.code, 6, 6);
  if (!id || !keyOk(id) || !code || !/^\d{6}$/.test(code)) throw new DeliveryError('Saisis le code de réception à 6 chiffres.');
  const mission = await getMission(db, id);
  if (mission.courierUid !== uid) throw new DeliveryError('Seul le livreur affecté peut confirmer la remise.', 403);
  const otpRef = db.ref(`${ROOT}/missions/${id}/receiptCode`);
  const otp = await read(db, `${ROOT}/missions/${id}/receiptCode`);
  // Reprise sûre si le code a été validé mais qu'une écriture RTDB a échoué ensuite.
  if (otp?.used === true && otp.verifiedBy === uid && otp.verifiedAt) {
    if (mission.status === 'delivered' && mission.proof?.method === 'buyer_otp') {
      return finishDeliveryConfirmation(db, uid, mission, id, otp.verifiedAt, { method: 'buyer_otp', verifiedBy: mission.buyerUid });
    }
    if (!['picked_up', 'in_transit', 'delivered'].includes(mission.status)) throw new DeliveryError('Statut de mission incompatible avec cette confirmation.', 409);
    return finishDeliveryConfirmation(db, uid, mission, id, otp.verifiedAt, { method: 'buyer_otp', verifiedBy: mission.buyerUid });
  }
  if (!['picked_up', 'in_transit'].includes(mission.status)) throw new DeliveryError('Le colis doit être pris en charge avant la confirmation.', 409);
  if (!otp || Number(otp.expiresAt) < Date.now()) throw new DeliveryError('Code absent ou expiré. Demande un nouveau code à l’acheteur.', 409);
  if (Number(otp.attempts || 0) >= 5) throw new DeliveryError('Trop de tentatives. Le support doit vérifier la remise.', 429);
  const candidate = await digest(`${otp.salt}|${id}|${mission.buyerUid}|${code}`);
  if (candidate !== otp.hash) {
    await otpRef.transaction(current => {
      if (!current || current.used === true || current.hash !== otp.hash) return;
      return { ...current, attempts: Math.min(5, Number(current.attempts || 0) + 1), lastAttemptAt: Date.now() };
    });
    await writeEvent(db, id, 'receipt_code_failed', uid);
    throw new DeliveryError('Code incorrect. Vérifie avec l’acheteur avant de réessayer.', 400, 'RECEIPT_CODE_INVALID');
  }
  const now = Date.now();
  const consumed = await otpRef.transaction(current => {
    if (!current || current.used === true || Number(current.expiresAt) < now || Number(current.attempts || 0) >= 5) return;
    return { ...current, used: true, verifiedAt: now, verifiedBy: uid };
  });
  if (!consumed.committed) {
    const latest = await read(db, `${ROOT}/missions/${id}/receiptCode`);
    if (latest?.used === true && latest.verifiedBy === uid && latest.verifiedAt) {
      return finishDeliveryConfirmation(db, uid, mission, id, latest.verifiedAt);
    }
    throw new DeliveryError('Le code a expiré ou a déjà été utilisé.', 409);
  }
  return finishDeliveryConfirmation(db, uid, mission, id, now, { method: 'buyer_otp', verifiedBy: mission.buyerUid });
}

async function openDispute(db, uid, body) {
  const id = text(body.missionId, 180, 1);
  const reason = text(body.reason, 100, 3);
  const details = text(body.details, 1000, 10);
  if (!id || !keyOk(id) || !DELIVERY_DISPUTE_TYPES.includes(reason) || !details) throw new DeliveryError('Choisis un motif reconnu et explique le problème en 10 caractères minimum.');
  const mission = await getMission(db, id);
  if (!canOpenDeliveryDispute(mission, uid)) throw new DeliveryError('Tu ne peux pas ouvrir un litige pour cette livraison.', 403);
  if (mission.disputeStatus === 'open') throw new DeliveryError('Un litige est déjà ouvert pour cette livraison.', 409);
  const disputeId = db.ref(`${ROOT}/disputes`).push().key;
  const now = Date.now();
  const evidenceIds = Array.isArray(body.evidenceIds) ? body.evidenceIds.filter(keyOk).slice(0, 3) : [];
  for (const evidenceId of evidenceIds) { const evidence = await read(db, `${ROOT}/evidence/${evidenceId}`); if (!evidence || evidence.missionId !== id || evidence.uploaderUid !== uid || evidence.purpose !== 'dispute_attachment') throw new DeliveryError('Une pièce jointe ne correspond pas à cette réclamation.', 403); }
  const dispute = { id: disputeId, missionId: id, orderId: mission.orderId, buyerUid: mission.buyerUid, sellerUid: mission.sellerUid, courierUid: mission.courierUid, openedBy: uid, reason, details, evidenceIds: Object.fromEntries(evidenceIds.map(evidenceId => [evidenceId, true])), replies: {}, status: 'new', createdAt: now, updatedAt: now };
  const patch = { [`disputes/${disputeId}`]: dispute, [`disputesByMission/${id}`]: disputeId, [`missions/${id}/disputeStatus`]: 'open', [`missions/${id}/disputeId`]: disputeId };
  for (const participant of [mission.buyerUid, mission.sellerUid, mission.courierUid]) patch[`disputesByUser/${participant}/${disputeId}`] = true;
  await db.ref(ROOT).update(patch);
  await writeEvent(db, id, 'delivery_dispute_opened', uid, { disputeId, reason, evidenceIds });
  await notifyFounder(db, { title: 'Litige de livraison à examiner', message: `Un litige a été ouvert pour la mission ${id}.`, url: '/fondateur/' }).catch(() => {});
  for (const participant of [mission.buyerUid, mission.sellerUid, mission.courierUid]) {
    if (participant !== uid) await notify(db, participant, 'Litige de livraison ouvert', 'Un participant a demandé une vérification de cette livraison.', '/utilisateur/');
  }
  return { ok: true, message: 'Litige transmis au support.', disputeId };
}

async function uploadEvidence(db, env, uid, body) {
  const missionId = text(body.missionId, 180, 1);
  const purpose = text(body.purpose, 40, 1);
  const dataUrl = text(body.dataUrl, 3_000_000, 100);
  if (!missionId || !keyOk(missionId) || !DELIVERY_EVIDENCE_PURPOSES.includes(purpose) || !dataUrl) throw new DeliveryError('Pièce justificative invalide.');
  const mission = await getMission(db, missionId);
  if (!canUploadDeliveryEvidence(mission, uid, purpose)) throw new DeliveryError('Tu ne peux pas joindre cette preuve à cette livraison.', 403);
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new DeliveryError('Format photo non accepté. Utilise JPG, PNG ou WebP.');
  const mime = match[1];
  let binary;
  try { binary = atob(match[2]); } catch { throw new DeliveryError('Encodage de la photo invalide.'); }
  if (binary.length < 100 || binary.length > 2 * 1024 * 1024) throw new DeliveryError('La photo doit peser entre 100 octets et 2 Mo.');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const isJpeg = mime === 'image/jpeg' && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = mime === 'image/png' && bytes.length >= 8 && [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((v,i) => bytes[i] === v);
  const isWebp = mime === 'image/webp' && bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP';
  if (!(isJpeg || isPng || isWebp)) throw new DeliveryError('Le contenu du fichier ne correspond pas à son format image.');
  if (!env.MSDN_DELIVERY_BUCKET || typeof env.MSDN_DELIVERY_BUCKET.put !== 'function') throw new DeliveryError('Le stockage privé des preuves n’est pas encore configuré (R2 MSDN_DELIVERY_BUCKET).', 503, 'DELIVERY_STORAGE_NOT_CONFIGURED');
  let dispute = null;
  let disputeId = '';
  if (body.disputeId !== undefined && body.disputeId !== null && body.disputeId !== '') {
    disputeId = text(body.disputeId, 180, 1);
    if (!disputeId || !keyOk(disputeId)) throw new DeliveryError('Référence de réclamation invalide.');
    dispute = await read(db, `${ROOT}/disputes/${disputeId}`);
    if (!dispute || dispute.missionId !== missionId || !canReplyToDispute(dispute, uid)) throw new DeliveryError('Cette réclamation n’est pas accessible.', 403);
  }
  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : 'webp';
  const evidenceId = db.ref(`${ROOT}/evidence`).push().key;
  const objectKey = `delivery/${missionId}/${evidenceId}.${ext}`;
  await env.MSDN_DELIVERY_BUCKET.put(objectKey, bytes, { httpMetadata: { contentType: mime, cacheControl: 'private, no-store' }, customMetadata: { missionId, uploaderUid: uid, purpose } });
  const now = Date.now();
  const record = { id: evidenceId, missionId, uploaderUid: uid, purpose, mime, size: bytes.length, objectKey, createdAt: now };
  const patch = { [`evidence/${evidenceId}`]: record, [`missions/${missionId}/evidenceIds/${evidenceId}`]: true };
  if (disputeId) patch[`disputes/${disputeId}/evidenceIds/${evidenceId}`] = true;
  try {
    await db.ref(ROOT).update(patch);
  } catch (error) {
    await env.MSDN_DELIVERY_BUCKET.delete(objectKey).catch(() => {});
    throw error;
  }
  await writeEvent(db, missionId, 'delivery_evidence_uploaded', uid, { evidenceId, purpose, mime, size: bytes.length });
  await audit(db, uid, 'delivery_evidence_uploaded', 'evidence', evidenceId, { missionId, purpose, size: bytes.length });
  return { ok: true, evidenceId, purpose, createdAt: now, size: bytes.length };
}
async function downloadEvidence(db, env, uid, body) {
  const evidenceId = text(body.evidenceId, 180, 1);
  if (!evidenceId || !keyOk(evidenceId)) return json({ ok: false, message: 'Pièce jointe introuvable.' }, 404);
  const evidence = await read(db, `${ROOT}/evidence/${evidenceId}`);
  if (!evidence) return json({ ok: false, message: 'Pièce jointe introuvable.' }, 404);
  const mission = await getMission(db, evidence.missionId);
  if (![mission.buyerUid, mission.sellerUid, mission.courierUid].includes(uid) && !isFounder(uid)) return json({ ok: false, message: 'Accès refusé.' }, 403);
  if (!env.MSDN_DELIVERY_BUCKET || typeof env.MSDN_DELIVERY_BUCKET.get !== 'function') return json({ ok: false, message: 'Stockage des preuves indisponible.' }, 503);
  const object = await env.MSDN_DELIVERY_BUCKET.get(evidence.objectKey);
  if (!object) return json({ ok: false, message: 'Fichier de preuve introuvable.' }, 404);
  return new Response(object.body, { status: 200, headers: { 'content-type': evidence.mime, 'content-length': String(evidence.size), 'cache-control': 'private, no-store', 'content-disposition': 'inline', 'x-content-type-options': 'nosniff' } });
}

async function verifyEvidenceForMission(db, missionId, uid, evidenceId, purpose) {
  if (!evidenceId) return null;
  if (!keyOk(evidenceId)) throw new DeliveryError('Référence de preuve invalide.');
  const evidence = await read(db, `${ROOT}/evidence/${evidenceId}`);
  if (!evidence || evidence.missionId !== missionId || evidence.uploaderUid !== uid || evidence.purpose !== purpose) {
    throw new DeliveryError('La preuve ne correspond pas à cette mission ou à ce compte.', 403);
  }
  return evidence;
}

async function buyerConfirmDelivery(db, uid, body) {
  const id = text(body.missionId, 180, 1);
  if (!id || !keyOk(id)) throw new DeliveryError('Mission invalide.');
  const mission = await getMission(db, id);
  if (mission.buyerUid !== uid) throw new DeliveryError('Seul l’acheteur peut confirmer directement la réception.', 403);
  if (!['picked_up', 'in_transit'].includes(mission.status)) throw new DeliveryError('La mission ne peut pas être confirmée dans son état actuel.', 409);
  const evidenceIds = [];
  const signature = await verifyEvidenceForMission(db, id, uid, text(body.signatureEvidenceId, 180), 'buyer_signature');
  const photo = await verifyEvidenceForMission(db, id, uid, text(body.photoEvidenceId, 180), 'buyer_photo');
  if (signature) evidenceIds.push(signature.id);
  if (photo) evidenceIds.push(photo.id);
  const buyerProfile = await read(db, `msdn/v3/users/${uid}`);
  const verifiedAt = Date.now();
  const method = signature ? 'buyer_signature' : photo ? 'buyer_photo_confirmation' : 'buyer_confirmation';
  return finishDeliveryConfirmation(db, uid, mission, id, verifiedAt, { method, verifiedBy: uid, buyerName: buyerProfile?.name || 'Acheteur', evidenceIds });
}

async function adminConfirmDeliveryWithPhoto(db, uid, body) {
  if (!isFounder(uid)) throw new DeliveryError('Accès réservé au Fondateur principal.', 403, 'FOUNDER_ONLY');
  const missionId = text(body.missionId, 180, 1);
  const evidenceId = text(body.evidenceId, 180, 1);
  const note = text(body.note, 1000, 10);
  if (!missionId || !keyOk(missionId) || !evidenceId || !keyOk(evidenceId) || !note) throw new DeliveryError('Mission, photo et justification de vérification obligatoires.');
  const mission = await getMission(db, missionId);
  if (!['picked_up', 'in_transit'].includes(mission.status)) throw new DeliveryError('Cette mission ne peut plus être confirmée dans son état actuel.', 409);
  const evidence = await read(db, `${ROOT}/evidence/${evidenceId}`);
  if (!evidence || evidence.missionId !== missionId || evidence.uploaderUid !== mission.courierUid || evidence.purpose !== 'delivery_photo') {
    throw new DeliveryError('La photo doit être une preuve de remise envoyée par le livreur affecté.', 403);
  }
  const reviewedAt = Date.now();
  const result = await finishDeliveryConfirmation(db, uid, mission, missionId, reviewedAt, { method: 'founder_photo_review', verifiedBy: uid, evidenceIds: [evidenceId] });
  await db.ref(`${ROOT}/evidence/${evidenceId}`).update({ reviewedAt, reviewedBy: uid, reviewNote: note });
  await audit(db, uid, 'delivery_confirmed_after_photo_review', 'mission', missionId, { evidenceId, note });
  await writeEvent(db, missionId, 'delivery_photo_reviewed_by_founder', uid, { evidenceId, note });
  return { ...result, message: 'Réception validée après examen de la photo par le Fondateur.' };
}

async function replyDispute(db, uid, body) {
  const disputeId = text(body.disputeId, 180, 1);
  const message = text(body.message, 1200, 2);
  if (!disputeId || !keyOk(disputeId) || !message) throw new DeliveryError('Écris un message de 2 à 1 200 caractères.');
  const dispute = await read(db, `${ROOT}/disputes/${disputeId}`);
  if (!canReplyToDispute(dispute, uid)) throw new DeliveryError('Cette réclamation est fermée ou ne concerne pas ton compte.', 403);
  const evidenceIds = Array.isArray(body.evidenceIds) ? body.evidenceIds.filter(keyOk).slice(0, 3) : [];
  for (const id of evidenceIds) {
    const evidence = await read(db, `${ROOT}/evidence/${id}`);
    if (!evidence || evidence.missionId !== dispute.missionId || evidence.uploaderUid !== uid || evidence.purpose !== 'dispute_attachment') throw new DeliveryError('Une pièce jointe ne correspond pas à cette réclamation.', 403);
  }
  const replyId = db.ref(`${ROOT}/disputes/${disputeId}/replies`).push().key;
  const now = Date.now();
  const reply = { id: replyId, uid, message, evidenceIds, createdAt: now };
  const patch = { [`disputes/${disputeId}/replies/${replyId}`]: reply, [`disputes/${disputeId}/updatedAt`]: now };
  if (dispute.status === 'new') patch[`disputes/${disputeId}/status`] = 'in_review';
  await db.ref(ROOT).update(patch);
  await writeEvent(db, dispute.missionId, 'delivery_dispute_reply', uid, { disputeId, replyId, evidenceIds });
  for (const participant of [dispute.buyerUid, dispute.sellerUid, dispute.courierUid]) if (participant !== uid) await notify(db, participant, 'Nouvelle réponse sur une réclamation', 'Un participant a ajouté une réponse ou une pièce justificative.', '/livreur/');
  await notifyFounder(db, { title: 'Réponse à une réclamation', message: `Une nouvelle réponse est disponible pour le litige ${disputeId}.`, url: '/fondateur/' }).catch(() => {});
  return { ok: true, message: 'Réponse ajoutée à la réclamation.' };
}

async function adminReviewDispute(db, uid, body) {
  if (!isFounder(uid)) throw new DeliveryError('Accès réservé au Fondateur principal.', 403, 'FOUNDER_ONLY');
  const disputeId = text(body.disputeId, 180, 1);
  const status = text(body.status, 40, 1);
  if (!disputeId || !keyOk(disputeId) || !['in_review', 'awaiting_evidence'].includes(status)) throw new DeliveryError('Statut de suivi de réclamation invalide.');
  const dispute = await read(db, `${ROOT}/disputes/${disputeId}`);
  if (!dispute || !['new', 'in_review', 'awaiting_evidence'].includes(dispute.status)) throw new DeliveryError('Réclamation introuvable ou déjà clôturée.', 404);
  const now = Date.now();
  await db.ref(`${ROOT}/disputes/${disputeId}`).update({ status, reviewedBy: uid, reviewedAt: now, updatedAt: now, reviewNote: text(body.note, 500) || '' });
  await audit(db, uid, 'delivery_dispute_status_changed', 'dispute', disputeId, { status, note: text(body.note, 500) || '' });
  for (const participant of [dispute.buyerUid, dispute.sellerUid, dispute.courierUid]) await notify(db, participant, 'Réclamation en cours d’examen', status === 'awaiting_evidence' ? 'Le support attend des informations ou preuves complémentaires.' : 'Le Fondateur examine maintenant les éléments de la réclamation.');
  return { ok: true, message: 'Statut de la réclamation mis à jour.' };
}

export async function runDeliveryMaintenance() {
  const app = adminApp();
  const db = getDatabase(app);
  const now = Date.now();
  const cursorRef = db.ref(`${ROOT}/maintenanceCursor`);
  const cursor = String(await read(db, `${ROOT}/maintenanceCursor`) || '');
  let query = db.ref(`${ROOT}/missions`).orderByKey();
  if (cursor) query = query.startAt(cursor);
  const snapshot = await query.limitToFirst(502).get();
  const allRows = Object.entries(snapshot.val() || {}).filter(([key]) => !cursor || key > cursor);
  const hasMore = allRows.length > 500;
  const selected = allRows.slice(0, 500);
  const rows = selected.map(([id, row]) => ({ ...(row || {}), id: row?.id || id })).filter(active);
  let newlyLate = 0;
  let reminders = 0;
  for (const mission of rows) {
    const deadline = Number(mission.expectedDeliveryAt || (Number(mission.createdAt || now) + 48 * 60 * 60 * 1000));
    if (!Number.isFinite(deadline) || now <= deadline) continue;
    if (mission.late !== true) {
      await db.ref(`${ROOT}/missions/${mission.id}`).update({ late: true, lateAt: now, updatedAt: now });
      await writeEvent(db, mission.id, 'delivery_marked_late', 'system', { expectedDeliveryAt: deadline, detectedAt: now });
      await audit(db, 'system', 'delivery_marked_late', 'mission', mission.id, { expectedDeliveryAt: deadline, detectedAt: now });
      for (const participant of [mission.sellerUid, mission.buyerUid, mission.courierUid]) await notify(db, participant, 'Livraison en retard', `La livraison ${mission.orderTitle || mission.orderId} dépasse son échéance prévue. Consulte MSDN DELIVERY pour le suivi.`, '/livreur/');
      await notifyFounder(db, { title: 'Alerte : livraison en retard', message: `La mission ${mission.id} a dépassé son échéance.`, url: '/fondateur/' }).catch(() => {});
      newlyLate++;
    } else if (now - Number(mission.lateAt || deadline) >= 24 * 60 * 60 * 1000 && !mission.lateReminderAt) {
      await db.ref(`${ROOT}/missions/${mission.id}/lateReminderAt`).set(now);
      await audit(db, 'system', 'delivery_late_reminder_sent', 'mission', mission.id, { reminderAt: now });
      for (const participant of [mission.sellerUid, mission.buyerUid, mission.courierUid]) await notify(db, participant, 'Rappel : livraison toujours en retard', 'La livraison n’est pas encore terminée. Contacte les participants ou ouvre une réclamation si nécessaire.', '/livreur/');
      await notifyFounder(db, { title: 'Rappel de livraison en retard', message: `La mission ${mission.id} est toujours en retard après 24 heures.`, url: '/fondateur/' }).catch(() => {});
      reminders++;
    }
  }
  await cursorRef.set(hasMore && selected.length ? selected[selected.length - 1][0] : null);
  // Distribution automatique : chaque passage cron parcourt un lot tournant de boutiques et
  // propose la mission au livreur vérifié le plus adapté (pays/ville, puis zone, charge, ancienneté).
  const sellerOrdersRoot = await read(db, `${SHOP}/sellerOrders`) || {};
  const sellerIds = Object.keys(sellerOrdersRoot).filter(keyOk).sort();
  const dispatchCursor = String(await read(db, `${ROOT}/autoDispatchSellerCursor`) || '');
  const nextSellerIds = sellerIds.filter(id => !dispatchCursor || id > dispatchCursor);
  const dispatchBatch = (nextSellerIds.length ? nextSellerIds : sellerIds).slice(0, 25);
  let autoOffered = 0;
  let waitingForCourier = 0;
  for (const sellerUid of dispatchBatch) {
    const sellerOrders = sellerOrdersRoot[sellerUid] || {};
    const candidates = Object.entries(sellerOrders).map(([id, order]) => ({ id, order: order || {} }))
      .filter(row => isPaidPhysicalOrder(row.order, sellerUid))
      .sort((a, b) => Number(b.order.createdAt || 0) - Number(a.order.createdAt || 0))
      .slice(0, 30);
    for (const row of candidates) {
      try {
        const result = await autoAssignOrder(db, sellerUid, row.id);
        if (result.status === 'offered') autoOffered++;
        if (result.status === 'no_courier' || result.status === 'courier_capacity_full' || result.status === 'missing_destination') waitingForCourier++;
      } catch (error) {
        console.warn('automatic delivery dispatch failed', String(error?.code || error?.message || 'error').slice(0, 80));
      }
    }
  }
  await db.ref(`${ROOT}/autoDispatchSellerCursor`).set(dispatchBatch.length ? dispatchBatch[dispatchBatch.length - 1] : null);
  return { scanned: rows.length, newlyLate, reminders, autoOffered, waitingForCourier, nextBatch: hasMore || sellerIds.length > dispatchBatch.length };
}

async function adminOverview(db, actorUid = "") {
  const [couriers, missions, disputes, auditLogs] = await Promise.all([
    read(db, `${ROOT}/couriers`), read(db, `${ROOT}/missions`), read(db, `${ROOT}/disputes`), read(db, `${ROOT}/auditLogs`),
  ]);
  const courierRows = await Promise.all(Object.entries(couriers || {}).map(async ([uid, row]) => {
    const referenced = row?.kyc?.evidenceIds || {};
    const kycEvidence = await Promise.all(Object.entries(referenced).map(async ([purpose, evidenceId]) => {
      if (!keyOk(evidenceId)) return null;
      const item = await read(db, `${ROOT}/kycEvidence/${uid}/${evidenceId}`).catch(() => null);
      return item && item.courierUid === uid && item.purpose === purpose
        ? { id: item.id, purpose: item.purpose, mime: item.mime, size: item.size, createdAt: item.createdAt }
        : null;
    }));
    return { ...row, uid, kycEvidence: kycEvidence.filter(Boolean) };
  }));
  const missionRows = Object.entries(missions || {}).filter(([, row]) => !!row).map(([id, row]) => ({ ...row, id: row.id || id }));
  const dashboardMissions = await Promise.all([...missionRows].sort((a, b) => Number(b.updatedAt || b.createdAt) - Number(a.updatedAt || a.createdAt)).slice(0, 100).map(async row => {
    const evidenceIds = Object.keys(row.evidenceIds || {}).slice(-30);
    const evidenceDetails = await Promise.all(evidenceIds.map(async evidenceId => {
      const evidence = await read(db, `${ROOT}/evidence/${evidenceId}`).catch(() => null);
      return evidence ? { id: evidenceId, purpose: evidence.purpose, mime: evidence.mime, size: evidence.size, createdAt: evidence.createdAt, uploaderUid: evidence.uploaderUid } : null;
    }));
    const terminal = ['delivered', 'transferred', 'cancelled'].includes(String(row.status || ''));
    const location = !terminal && row.tracking?.consentAt ? await read(db, `${ROOT}/locations/${row.id}/latest`).catch(() => null) : null;
    const tracking = { ...(row.tracking || {}), latest: location ? { lat: location.lat, lon: location.lon, accuracy: location.accuracy ?? null, updatedAt: location.updatedAt } : null };
    return { ...row, tracking, evidenceDetails: evidenceDetails.filter(Boolean) };
  }));
  const disputeRows = Object.values(disputes || {}).filter(Boolean);
  const uniqueOrderCount = rows => new Set(rows.map(row => String(row.orderId || row.id))).size;
  const inProgressRows = missionRows.filter(x => ['accepted', 'picked_up', 'in_transit', 'transfer_pending'].includes(x.status));
  const completedRows = missionRows.filter(x => x.status === 'delivered');
  const lateRows = missionRows.filter(x => active(x) && (x.late === true || isMissionLate(x)));
  return {
    ok: true,
    currentUid: String(actorUid || ""),
    stats: {
      couriers: courierRows.length,
      pendingCouriers: courierRows.filter(x => x.status === 'pending').length,
      onlineCouriers: courierRows.filter(x => x.status === 'approved' && x.availability === 'online').length,
      totalDeliveries: uniqueOrderCount(missionRows),
      totalMissionRecords: missionRows.length,
      activeDeliveries: uniqueOrderCount(missionRows.filter(active)),
      inProgressDeliveries: uniqueOrderCount(inProgressRows),
      completedDeliveries: uniqueOrderCount(completedRows),
      lateDeliveries: uniqueOrderCount(lateRows),
      notReceived: disputeRows.filter(x => x.reason === 'not_received' && ['new', 'in_review', 'awaiting_evidence'].includes(x.status)).length,
      openDisputes: disputeRows.filter(x => ['new', 'in_review', 'awaiting_evidence'].includes(x.status)).length,
    },
    couriers: courierRows.sort((a, b) => Number(b.appliedAt || 0) - Number(a.appliedAt || 0)).slice(0, 100),
    missions: dashboardMissions,
    disputes: disputeRows.sort((a, b) => Number(b.updatedAt || b.createdAt) - Number(a.updatedAt || a.createdAt)).slice(0, 100),
    auditLogs: Object.values(auditLogs || {}).filter(Boolean).sort((a, b) => Number(b.createdAt) - Number(a.createdAt)).slice(0, 100),
  };
}

async function adminAction(db, env, uid, body) {
  if (!isFounder(uid)) {
    throw new DeliveryError('Action réservée au Fondateur principal.', 403, 'FOUNDER_ONLY');
  }
  const action = String(body.adminAction || '');
  const now = Date.now();
  if (['approve_courier', 'reject_courier', 'suspend_courier', 'restore_courier'].includes(action)) {
    const targetUid = text(body.uid, 128, 5);
    if (!targetUid || !keyOk(targetUid)) throw new DeliveryError('Le profil sélectionné est incomplet. Actualise la liste des livreurs puis réessaie.');
    if (targetUid === uid) throw new DeliveryError('Tu ne peux pas valider ou modifier ton propre profil livreur.');
    const current = await read(db, `${ROOT}/couriers/${targetUid}`);
    if (!current) throw new DeliveryError('Demande livreur introuvable.', 404);
    const status = action === 'approve_courier' ? 'approved' : action === 'reject_courier' ? 'rejected' : action === 'suspend_courier' ? 'suspended' : 'approved';
    const note = text(body.note, 300) || '';
    if (action === 'approve_courier') {
      const kyc = current.kyc || {};
      const requiredPurposes = ['identity_front', 'identity_back', 'selfie_identity', ...(kyc.transportType === 'motorized' ? ['driver_permit'] : [])];
      for (const purpose of requiredPurposes) {
        const evidenceId = String(kyc.evidenceIds?.[purpose] || '');
        if (!evidenceId || !keyOk(evidenceId)) throw new DeliveryError('Approbation bloquée : les justificatifs obligatoires du livreur ne sont pas complets.', 409);
        const evidence = await read(db, `${ROOT}/kycEvidence/${targetUid}/${evidenceId}`);
        if (!evidence || evidence.courierUid !== targetUid || evidence.purpose !== purpose) throw new DeliveryError('Approbation bloquée : un justificatif obligatoire est introuvable.', 409);
        if (!env.MSDN_DELIVERY_BUCKET || typeof env.MSDN_DELIVERY_BUCKET.get !== 'function' || !await env.MSDN_DELIVERY_BUCKET.get(evidence.objectKey)) throw new DeliveryError('Approbation bloquée : un fichier justificatif manque dans le stockage privé.', 409);
      }
      if (!current.kyc || !['cni', 'passport', 'consular'].includes(String(current.kyc.identityType || ''))) throw new DeliveryError('Approbation bloquée : la pièce d’identité n’a pas été déclarée.', 409);
      await db.ref(`${ROOT}/couriers/${targetUid}`).update({ identityVerified: true, identityVerifiedAt: now, identityVerifiedBy: uid, 'kyc/status': 'verified', 'kyc/reviewedAt': now, 'kyc/reviewedBy': uid });
    }
    await db.ref(`${ROOT}/couriers/${targetUid}`).update({ status, availability: 'offline', reviewedAt: now, reviewedBy: uid, reviewNote: note, updatedAt: now });
    await audit(db, uid, action, 'courier', targetUid, { status, note });
    await notify(db, targetUid, 'Mise à jour de ta demande livreur', action === 'approve_courier' ? 'Ton profil MSDN DELIVERY est vérifié. Tu peux activer ta disponibilité.' : action === 'restore_courier' ? 'Ton profil livreur a été réactivé.' : `Ton profil livreur est désormais ${courierStatusLabel(status)}.${note ? ` Note : ${note}` : ''}`);
    return { ok: true, message: action === 'approve_courier' ? 'Livreur vérifié.' : 'Statut du livreur mis à jour.' };
  }
  if (action === 'resolve_dispute') {
    const disputeId = text(body.disputeId, 180, 1);
    const decision = text(body.decision, 40, 2);
    const note = text(body.note, 1000, 10);
    if (!disputeId || !keyOk(disputeId) || !['resolved_buyer', 'resolved_seller', 'closed_no_finding'].includes(decision) || !note) {
      throw new DeliveryError('Décision ou justification invalide.');
    }
    const dispute = await read(db, `${ROOT}/disputes/${disputeId}`);
    if (!dispute) throw new DeliveryError('Litige introuvable.', 404);
    if (!['new', 'in_review', 'awaiting_evidence'].includes(dispute.status)) throw new DeliveryError('Cette réclamation a déjà été clôturée.', 409);
    const status = decision === 'resolved_buyer' ? 'resolved_buyer' : decision === 'resolved_seller' ? 'resolved_seller' : 'closed_no_finding';
    await db.ref(`${ROOT}/disputes/${disputeId}`).update({ status, decision, decisionNote: note, resolvedAt: now, resolvedBy: uid, updatedAt: now });
    await db.ref(`${ROOT}/missions/${dispute.missionId}/disputeStatus`).set('closed');
    await audit(db, uid, 'resolve_dispute', 'dispute', disputeId, { decision, note });
    for (const participant of [dispute.buyerUid, dispute.sellerUid, dispute.courierUid]) await notify(db, participant, 'Litige mis à jour', `Le support a rendu sa décision : ${note.slice(0, 180)}`, '/livreur/');
    return { ok: true, message: 'Décision enregistrée et journalisée.' };
  }
  throw new DeliveryError('Action Fondateur inconnue.', 404);
}

export async function publicCourierHandler(request, env = {}) {
  if (request.method !== 'GET') return json({ ok: false, message: 'Méthode non autorisée.' }, 405);
  const url = new URL(request.url);
  const uid = text(url.searchParams.get('uid'), 128, 5);
  if (!uid || !keyOk(uid)) return json({ ok: false, message: 'Profil introuvable.' }, 404);
  try {
    const app = adminApp();
    const db = getDatabase(app);
    const courier = await read(db, `${ROOT}/couriers/${uid}`);
    if (!courier || courier.status !== 'approved' || courier.identityVerified !== true) return json({ ok: false, message: 'Ce profil livreur n’est pas public ou n’est pas vérifié.' }, 404);
    const user = await read(db, `msdn/v3/users/${uid}`);
    const stats = courier.publicStats || {};
    const missionIndex = await read(db, `${ROOT}/missionsByCourier/${uid}`) || {};
    const missionIds = Object.keys(missionIndex).slice(-500).filter(keyOk);
    const courierMissions = await Promise.all(missionIds.map(id => read(db, `${ROOT}/missions/${id}`).catch(() => null)));
    const completedDeliveries = courierMissions.filter(item => item && item.status === 'delivered').length;
    const failedDeliveries = courierMissions.filter(item => item && ['cancelled', 'failed'].includes(String(item.status || ''))).length;
    const totalClosed = completedDeliveries + failedDeliveries;
    const reviewsTree = await read(db, `${ROOT}/courierReviews`) || {};
    const allVerifiedReviews = Object.values(reviewsTree).flatMap(group => Object.values(group || {})).filter(row => row && row.courierUid === uid && row.verifiedDelivery === true && Number.isInteger(Number(row.rating)) && Number(row.rating) >= 1 && Number(row.rating) <= 5)
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    const reviews = allVerifiedReviews.slice(0, 40)
      .map(row => ({ rating: Number(row.rating), comment: String(row.comment || '').slice(0, 800), reviewerRole: row.reviewerRole === 'seller' ? 'Vendeur' : 'Acheteur', createdAt: row.createdAt }));
    const ratingsCount = allVerifiedReviews.length;
    const ratingsAverage = ratingsCount ? Math.round(allVerifiedReviews.reduce((sum, row) => sum + Number(row.rating), 0) / ratingsCount * 100) / 100 : 0;
    const payload = {
      ok: true,
      profile: { uid, name: String(courier.name || user?.name || 'Livreur vérifié').slice(0, 90), country: String(courier.country || '').slice(0, 80), region: String(courier.region || '').slice(0, 100), city: String(courier.city || '').slice(0, 80), zone: String(courier.zone || '').slice(0, 120), verified: true, verifiedAt: courier.reviewedAt || courier.kyc?.verifiedAt || null, avatarUrl: /^https:\/\//.test(String(user?.photoURL || user?.avatarUrl || '')) ? String(user.photoURL || user.avatarUrl).slice(0, 1000) : '' },
      stats: { ratingAverage: ratingsAverage, ratingCount: ratingsCount, completedDeliveries, successRate: totalClosed ? Math.round(completedDeliveries / totalClosed * 1000) / 10 : 100 },
      reviews,
    };
    return json(payload, 200);
  } catch (error) {
    console.warn('public courier profile unavailable', String(error?.code || error?.name || 'error').slice(0, 80));
    return json({ ok: false, message: 'Profil momentanément indisponible.' }, 503);
  }
}

export default async function handler(request, env = {}) {
  if (request.method !== 'POST') return json({ message: 'Méthode non autorisée.' }, 405);
  const authorization = String(request.headers.get('authorization') || '');
  const token = authorization.match(/^Bearer\s+(\S+)$/i)?.[1] || '';
  if (!token) return json({ message: 'Authentification requise.' }, 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ message: 'Corps de requête invalide.' }, 400);
  let app, user, db, profile;
  try {
    app = adminApp();
    user = await getAuth(app).verifyIdToken(token, true);
    db = getDatabase(app);
    profile = await read(db, `msdn/v3/users/${user.uid}`);
    if (profile?.banned === true) return json({ message: 'Compte MSDN indisponible.' }, 403);
    if (!profile) {
      if (user.email_verified !== true || !['overview', 'apply_courier', 'upload_courier_kyc'].includes(String(body.action || ''))) {
        return json({ message: 'Vérifie ton adresse e-mail avant de créer ton espace livreur.' }, 403);
      }
      profile = {
        uid: user.uid,
        name: String(user.name || user.email?.split('@')[0] || 'Partenaire').slice(0, 90),
        email: String(user.email || '').slice(0, 180),
        deliveryOnly: true,
        createdAt: Date.now(),
      };
      await db.ref(`msdn/v3/users/${user.uid}`).set(profile);
    }
    if (user.email_verified !== true) return json({ message: 'Vérifie ton adresse e-mail pour utiliser l’espace livreur.' }, 403);
  } catch (error) {
    console.warn('delivery auth/config', String(error?.code || error?.name || 'error').slice(0, 80));
    return json({ message: 'Session invalide ou service MSDN temporairement indisponible.' }, 401);
  }
  try {
    const action = String(body.action || '');
    let result;
    if (action === 'mark_notification_read') {
      const noticeId = text(body.notificationId, 180, 5);
      if (!noticeId || !keyOk(noticeId)) throw new DeliveryError('Notification introuvable.');
      const noticeRef = db.ref(`${ROOT}/notifications/${user.uid}/${noticeId}`);
      const noticeSnap = await noticeRef.get();
      if (!noticeSnap.exists()) throw new DeliveryError('Cette notification n’existe plus.', 404);
      await noticeRef.update({ read: true, readAt: Date.now() });
      result = { ok: true };
    }
    else if (action === 'overview') result = await overview(db, user.uid, profile);
    else if (action === 'submit_courier_review') result = await submitCourierReview(db, user.uid, body);
    else if (action === 'apply_courier') result = await applyCourier(db, env, user.uid, body, profile, user);
    else if (action === 'upload_courier_kyc') result = await uploadCourierKyc(db, env, user.uid, body);
    else if (action === 'download_courier_kyc') return await downloadCourierKyc(db, env, user.uid, body);
    else if (action === 'update_profile') result = await updateCourierProfile(db, user.uid, body, profile);
    else if (action === 'availability') result = await setAvailability(db, user.uid, body);
    else if (action === 'update_tariffs') result = await updateCourierTariffs(db, user.uid, body);
    else if (action === 'quote') result = await quoteDelivery(db, user.uid, body);
    else if (action === 'assign') result = await assignMission(db, user.uid, body);
    else if (action === 'respond') result = await respondMission(db, user.uid, body);
    else if (action === 'issue_pickup_code') result = await issuePickupCode(db, user.uid, body);
    else if (action === 'pickup') result = await pickupMission(db, user.uid, body);
    else if (action === 'transfer') result = await transferMission(db, user.uid, body);
    else if (action === 'confirm_handover') result = await confirmHandover(db, user.uid, body);
    else if (action === 'start_tracking') result = await startTracking(db, user.uid, body);
    else if (action === 'location') result = await updateLocation(db, user.uid, body);
    else if (action === 'stop_tracking') result = await stopTracking(db, user.uid, body);
    else if (action === 'issue_code') result = await issueReceiptCode(db, user.uid, body);
    else if (action === 'confirm_delivery') result = await confirmDelivery(db, user.uid, body);
    else if (action === 'upload_evidence') result = await uploadEvidence(db, env, user.uid, body);
    else if (action === 'download_evidence') return await downloadEvidence(db, env, user.uid, body);
    else if (action === 'buyer_confirm_delivery') result = await buyerConfirmDelivery(db, user.uid, body);
    else if (action === 'admin_confirm_delivery_photo') result = await adminConfirmDeliveryWithPhoto(db, user.uid, body);
    else if (action === 'open_dispute') result = await openDispute(db, user.uid, body);
    else if (action === 'reply_dispute') result = await replyDispute(db, user.uid, body);
    else if (action === 'admin_review_dispute') result = await adminReviewDispute(db, user.uid, body);
    else if (action === 'admin_overview') {
      if (!isFounder(user.uid)) throw new DeliveryError('Accès réservé au Fondateur principal.', 403);
      result = await adminOverview(db, user.uid);
    } else if (action === 'admin_action') result = await adminAction(db, env, user.uid, body);
    else throw new DeliveryError('Action inconnue.', 404);
    return json(result);
  } catch (error) {
    if (error instanceof DeliveryError) return json({ ok: false, code: error.code, message: error.message }, error.status);
    console.error('delivery operation failed', String(error?.code || error?.name || 'error').slice(0, 80));
    return json({ ok: false, message: 'Cette opération est momentanément indisponible.' }, 500);
  }
}
