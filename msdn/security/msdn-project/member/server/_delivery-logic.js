// Règles métier pures de MSDN DELIVERY. Aucune lecture ou écriture Firebase ici.
export const ACTIVE_MISSION_STATUSES = Object.freeze(['offered', 'accepted', 'picked_up', 'in_transit', 'transfer_pending']);
export const MISSION_STATUSES = Object.freeze([
  'offered', 'accepted', 'declined', 'picked_up', 'in_transit', 'transfer_pending', 'transferred', 'delivered', 'cancelled',
]);

export function isPhysicalOrder(order) {
  return Array.isArray(order?.items) && order.items.some(item => String(item?.type || '').toLowerCase() === 'physique');
}

export function isPaidPhysicalOrder(order, sellerUid) {
  return !!order
    && String(order.sellerUid || '') === String(sellerUid || '')
    && String(order.status || '').toLowerCase() === 'paid'
    && isPhysicalOrder(order)
    && String(order.deliveryMode || 'courier') !== 'pickup'
    && !order.buyerConfirmedAt;
}

export function canOfferMission(order, sellerUid, courier) {
  return isPaidPhysicalOrder(order, sellerUid)
    && courier?.status === 'approved'
    && courier?.availability === 'online';
}

export function canAcceptMission(mission, courierUid) {
  return !!mission
    && mission.courierUid === courierUid
    && mission.status === 'offered';
}

export function canStartTracking(mission, courierUid, consent) {
  return !!mission
    && mission.courierUid === courierUid
    && ['picked_up', 'in_transit'].includes(mission.status)
    && consent === true;
}

export function validCoordinates(lat, lon, accuracy) {
  const latitude = Number(lat);
  const longitude = Number(lon);
  const precision = accuracy === undefined || accuracy === null ? null : Number(accuracy);
  return Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90
    && longitude >= -180 && longitude <= 180
    && (precision === null || (Number.isFinite(precision) && precision >= 0 && precision <= 10000));
}

export function canIssueReceiptCode(mission, buyerUid) {
  return !!mission
    && mission.buyerUid === buyerUid
    && ['picked_up', 'in_transit'].includes(mission.status);
}

export function canOpenDeliveryDispute(mission, uid) {
  return !!mission && [mission.buyerUid, mission.sellerUid, mission.courierUid].includes(uid);
}

export function publicCourierProfile(profile) {
  if (!profile || profile.status !== 'approved' || profile.availability !== 'online') return null;
  return {
    uid: String(profile.uid || ''),
    name: String(profile.name || 'Livreur').slice(0, 90),
    city: String(profile.city || '').slice(0, 80),
    zone: String(profile.zone || '').slice(0, 120),
    availability: 'online',
  };
}


export const DELIVERY_DISPUTE_TYPES = Object.freeze(['not_received', 'damaged', 'wrong_delivery', 'other']);
export const DELIVERY_EVIDENCE_PURPOSES = Object.freeze(['delivery_photo', 'buyer_signature', 'buyer_photo', 'dispute_attachment']);

export function isMissionLate(mission, now = Date.now()) {
  if (!mission || !ACTIVE_MISSION_STATUSES.includes(String(mission.status || ''))) return false;
  const deadline = Number(mission.expectedDeliveryAt || (Number(mission.createdAt || 0) + 48 * 60 * 60 * 1000));
  return Number.isFinite(deadline) && deadline > 0 && now > deadline;
}

export function canUploadDeliveryEvidence(mission, uid, purpose) {
  if (!mission || !DELIVERY_EVIDENCE_PURPOSES.includes(purpose)) return false;
  if (purpose === 'delivery_photo') return mission.courierUid === uid && ['picked_up', 'in_transit'].includes(mission.status);
  if (purpose === 'buyer_signature' || purpose === 'buyer_photo') return mission.buyerUid === uid && ['picked_up', 'in_transit'].includes(mission.status);
  return [mission.buyerUid, mission.sellerUid, mission.courierUid].includes(uid);
}

export function canReplyToDispute(dispute, uid) {
  return !!dispute && ['new', 'in_review', 'awaiting_evidence'].includes(String(dispute.status || ''))
    && [dispute.buyerUid, dispute.sellerUid, dispute.courierUid].includes(uid);
}

export function normalizeDeliveryPlace(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’ʼ]/g, "'").trim().toLowerCase().replace(/\s+/g, ' ');
}

// Compatibilité avec les profils livreurs historiques qui utilisent une liste textuelle de zones.
function courierServesZone(courierZones, requestedZone) {
  const requested = normalizeDeliveryPlace(requestedZone);
  if (!requested) return false;
  const listed = String(courierZones || '').split(/[,;|/\n]+/u).map(normalizeDeliveryPlace).filter(Boolean);
  const wholeCity = new Set(['tous les quartiers', 'toutes les zones', 'toute la ville', 'all', '*']);
  return listed.includes(requested) || listed.some(zone => wholeCity.has(zone));
}

// Tarifs publiés par un livreur. Chaque ligne couvre une ville et un quartier précis,
// ou toute la ville avec un quartier générique. Le serveur ignore les lignes mal formées.
const WHOLE_CITY_ZONES = new Set(['tous les quartiers', 'toutes les zones', 'toute la ville', 'all', '*']);

export function courierTariffFor(courier, { country, region, city, zone } = {}) {
  const destinationCountry = normalizeDeliveryPlace(country);
  const destinationRegion = normalizeDeliveryPlace(region);
  const destinationCity = normalizeDeliveryPlace(city);
  const destinationZone = normalizeDeliveryPlace(zone);
  if (!destinationCountry || !destinationCity || !destinationZone || !Array.isArray(courier?.tariffs)) return null;
  const homeCountry = normalizeDeliveryPlace(courier.country || 'Niger');
  const candidates = courier.tariffs.flatMap((row) => {
    const fee = Number(row?.fee);
    if (!row || row.active === false || !Number.isSafeInteger(fee) || fee < 100 || fee > 500000) return [];
    // Une ligne sans pays couvre le pays du profil (grilles historiques) ; une ligne avec pays
    // permet au livreur de desservir explicitement un autre pays.
    if ((normalizeDeliveryPlace(row.country) || homeCountry) !== destinationCountry) return [];
    // New tariffs match the requested administrative region. Legacy rows without a
    // region remain usable only inside the courier's own home region.
    const tariffRegion = normalizeDeliveryPlace(row.region);
    if (tariffRegion ? tariffRegion !== destinationRegion : normalizeDeliveryPlace(courier.region) !== destinationRegion) return [];
    if (normalizeDeliveryPlace(row.city) !== destinationCity) return [];
    const tariffZone = normalizeDeliveryPlace(row.zone);
    const exact = tariffZone === destinationZone;
    const wholeCity = WHOLE_CITY_ZONES.has(tariffZone);
    if (!exact && !wholeCity) return [];
    return [{ fee, zone: String(row.zone || '').slice(0, 120), zoneMatch: exact ? 0 : 1, updatedAt: Number(row.updatedAt || 0) }];
  });
  candidates.sort((a, b) => a.fee - b.fee || a.zoneMatch - b.zoneMatch || b.updatedAt - a.updatedAt);
  return candidates[0] || null;
}

// Choisit uniquement un livreur approuvé et en ligne. Les commandes avec devis
// exigent un tarif correspondant au montant accepté par l'acheteur.
export function chooseAutomaticCourier({ country, region, city, zone, couriers, loadByUid = {}, declinedCouriers = {}, now = Date.now(), maxActive = 3, requireTariff = false, tariffFee = null }) {
  const countryKey = normalizeDeliveryPlace(country);
  const regionKey = normalizeDeliveryPlace(region);
  const cityKey = normalizeDeliveryPlace(city);
  const zoneKey = normalizeDeliveryPlace(zone);
  if (!countryKey || !cityKey) return null;
  const candidates = Object.entries(couriers || {}).flatMap(([uid, courier]) => {
    if (!uid || !courier || courier.status !== 'approved' || courier.availability !== 'online') return [];
    const declinedAt = Number(declinedCouriers?.[uid] || 0);
    if (declinedAt > 0 && now - declinedAt < 24 * 60 * 60 * 1000) return [];
    const load = Math.max(0, Number(loadByUid[uid] || 0));
    if (load >= maxActive) return [];
    const courierRegion = normalizeDeliveryPlace(courier.region);
    const tariff = courierTariffFor(courier, { country, region, city, zone });
    // Le profil peut être dans une autre région/pays si le livreur a publié un tarif explicite pour la destination.
    if (regionKey && courierRegion !== regionKey && !tariff) return [];
    if (!tariff && normalizeDeliveryPlace(courier.country || 'Niger') !== countryKey) return [];
    if (requireTariff && !tariff) return [];
    if (tariffFee !== null && (!tariff || tariff.fee !== Number(tariffFee))) return [];
    const sameCity = normalizeDeliveryPlace(courier.city) === cityKey;
    const zoneMatch = tariff ? tariff.zoneMatch : (courierServesZone(courier.zone, zone) ? 0 : 1);
    // An explicit rate table may serve more than the courier's home city.
    if (!sameCity && !tariff) return [];
    return [{ uid, courier, tariff, tariffFee: tariff?.fee ?? null, zoneMatch, load, lastAssignedAt: Number(courier.lastAssignedAt || 0) }];
  });
  const zoneEligible = zoneKey ? candidates.filter(candidate => candidate.zoneMatch === 0 || (candidate.tariff && candidate.tariff.zoneMatch === 1)) : candidates;
  zoneEligible.sort((a, b) => {
    if (requireTariff || tariffFee !== null) return Number(a.tariffFee) - Number(b.tariffFee) || a.zoneMatch - b.zoneMatch || a.load - b.load || a.lastAssignedAt - b.lastAssignedAt || a.uid.localeCompare(b.uid);
    return a.zoneMatch - b.zoneMatch || a.load - b.load || a.lastAssignedAt - b.lastAssignedAt || a.uid.localeCompare(b.uid);
  });
  return zoneEligible[0] || null;
}

// Libellés français des statuts de profil livreur : jamais de code technique dans un message.
export const COURIER_STATUS_LABELS = Object.freeze({
  pending: 'en cours de vérification',
  approved: 'vérifié',
  rejected: 'non retenu',
  suspended: 'suspendu',
});

export function courierStatusLabel(status) {
  return COURIER_STATUS_LABELS[String(status || '')] || 'à examiner';
}

// Un livreur peut corriger son contact et sa zone, jamais son statut de vérification.
export function canEditCourierProfile(courier) {
  return !!courier && ['pending', 'approved'].includes(String(courier.status || ''));
}
