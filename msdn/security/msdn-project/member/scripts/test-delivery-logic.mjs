import assert from 'node:assert/strict';
import {
  ACTIVE_MISSION_STATUSES,
  MISSION_STATUSES,
  isPhysicalOrder,
  isPaidPhysicalOrder,
  canOfferMission,
  canAcceptMission,
  canStartTracking,
  validCoordinates,
  canIssueReceiptCode,
  canOpenDeliveryDispute,
  publicCourierProfile,
  DELIVERY_DISPUTE_TYPES,
  DELIVERY_EVIDENCE_PURPOSES,
  isMissionLate,
  canUploadDeliveryEvidence,
  canReplyToDispute,
  chooseAutomaticCourier,
  courierTariffFor,
} from '../server/_delivery-logic.js';

const paidPhysical = { sellerUid: 'seller_1', buyerUid: 'buyer_1', status: 'paid', items: [{ type: 'physique', title: 'Sac' }] };
const approvedCourier = { uid: 'courier_1', status: 'approved', availability: 'online', name: 'Livreur', city: 'Zinder', zone: 'Centre' };
const mission = { id: 'mission_1', sellerUid: 'seller_1', buyerUid: 'buyer_1', courierUid: 'courier_1', status: 'picked_up' };

assert.deepEqual(ACTIVE_MISSION_STATUSES, ['offered', 'accepted', 'picked_up', 'in_transit', 'transfer_pending']);
assert.ok(MISSION_STATUSES.includes('transfer_pending'));
assert.ok(MISSION_STATUSES.includes('transferred'));
assert.ok(MISSION_STATUSES.includes('delivered'));
assert.equal(isPhysicalOrder(paidPhysical), true);
assert.equal(isPhysicalOrder({ items: [{ type: 'ebook' }] }), false);
assert.equal(isPaidPhysicalOrder(paidPhysical, 'seller_1'), true);
assert.equal(isPaidPhysicalOrder({ ...paidPhysical, status: 'pending' }, 'seller_1'), false);
assert.equal(isPaidPhysicalOrder(paidPhysical, 'attacker'), false);
assert.equal(isPaidPhysicalOrder({ ...paidPhysical, buyerConfirmedAt: 123 }, 'seller_1'), false);
assert.equal(canOfferMission(paidPhysical, 'seller_1', approvedCourier), true);
assert.equal(canOfferMission(paidPhysical, 'seller_1', { ...approvedCourier, availability: 'offline' }), false);
assert.equal(canOfferMission(paidPhysical, 'seller_1', { ...approvedCourier, status: 'pending' }), false);
assert.equal(canAcceptMission({ ...mission, status: 'offered' }, 'courier_1'), true);
assert.equal(canAcceptMission({ ...mission, status: 'offered' }, 'other_courier'), false);
assert.equal(canAcceptMission({ ...mission, status: 'accepted' }, 'courier_1'), false);
assert.equal(canStartTracking(mission, 'courier_1', true), true);
assert.equal(canStartTracking(mission, 'courier_1', false), false);
assert.equal(canStartTracking(mission, 'other_courier', true), false);
assert.equal(canStartTracking({ ...mission, status: 'accepted' }, 'courier_1', true), false);
assert.equal(validCoordinates(13.8, 8.99, 12), true);
assert.equal(validCoordinates(91, 8.99, 12), false);
assert.equal(validCoordinates(13.8, 181, 12), false);
assert.equal(validCoordinates(13.8, 8.99, -1), false);
assert.equal(validCoordinates(13.8, 8.99, 10001), false);
assert.equal(canIssueReceiptCode(mission, 'buyer_1'), true);
assert.equal(canIssueReceiptCode(mission, 'seller_1'), false);
assert.equal(canIssueReceiptCode({ ...mission, status: 'accepted' }, 'buyer_1'), false);
assert.equal(canOpenDeliveryDispute(mission, 'seller_1'), true);
assert.equal(canOpenDeliveryDispute(mission, 'stranger'), false);
assert.deepEqual(publicCourierProfile(approvedCourier), {
  uid: 'courier_1', name: 'Livreur', city: 'Zinder', zone: 'Centre', availability: 'online'
});
assert.equal(publicCourierProfile({ ...approvedCourier, status: 'pending' }), null);
assert.equal(publicCourierProfile({ ...approvedCourier, availability: 'offline' }), null);
assert.deepEqual(DELIVERY_DISPUTE_TYPES, ['not_received', 'damaged', 'wrong_delivery', 'other']);
assert.deepEqual(DELIVERY_EVIDENCE_PURPOSES, ['delivery_photo', 'buyer_signature', 'buyer_photo', 'dispute_attachment']);
assert.equal(isMissionLate({ ...mission, expectedDeliveryAt: 1000 }, 1001), true);
assert.equal(isMissionLate({ ...mission, expectedDeliveryAt: 1000 }, 999), false);
assert.equal(isMissionLate({ ...mission, status: 'delivered', expectedDeliveryAt: 1000 }, 1001), false);
assert.equal(isMissionLate({ ...mission, expectedDeliveryAt: undefined, createdAt: 1000 }, 1000 + 48 * 60 * 60 * 1000 + 1), true);
assert.equal(canUploadDeliveryEvidence(mission, 'courier_1', 'delivery_photo'), true);
assert.equal(canUploadDeliveryEvidence(mission, 'other_courier', 'delivery_photo'), false);
assert.equal(canUploadDeliveryEvidence(mission, 'buyer_1', 'buyer_signature'), true);
assert.equal(canUploadDeliveryEvidence(mission, 'courier_1', 'buyer_signature'), false);
assert.equal(canUploadDeliveryEvidence(mission, 'seller_1', 'dispute_attachment'), true);
assert.equal(canUploadDeliveryEvidence(mission, 'stranger', 'dispute_attachment'), false);
const dispute = { buyerUid: 'buyer_1', sellerUid: 'seller_1', courierUid: 'courier_1', status: 'new' };
assert.equal(canReplyToDispute(dispute, 'buyer_1'), true);
assert.equal(canReplyToDispute({ ...dispute, status: 'resolved_buyer' }, 'buyer_1'), false);
assert.equal(canReplyToDispute(dispute, 'stranger'), false);
const autoCouriers = {
  same_zone: { country: 'Niger', city: 'Niamey', zone: 'Yantala', status: 'approved', availability: 'online', lastAssignedAt: 100 },
  other_zone: { country: 'Niger', city: 'Niamey', zone: 'Kirkissoye', status: 'approved', availability: 'online', lastAssignedAt: 50 },
  multi_zone: { country: 'Niger', city: 'Niamey', zone: 'Yantala, Kirkissoye', status: 'approved', availability: 'online', lastAssignedAt: 200 },
  offline: { country: 'Niger', city: 'Niamey', zone: 'Yantala', status: 'approved', availability: 'offline' },
  pending: { country: 'Niger', city: 'Niamey', zone: 'Yantala', status: 'pending', availability: 'online' },
  other_city: { country: 'Niger', city: 'Zinder', zone: 'Centre', status: 'approved', availability: 'online' },
};
assert.equal(chooseAutomaticCourier({ country: 'Niger', city: 'Niamey', zone: 'Yantala', couriers: autoCouriers, now: 100000 }).uid, 'same_zone');
assert.equal(chooseAutomaticCourier({ country: 'Niger', city: 'Niamey', zone: 'Kirkissoye', couriers: { multi_zone: { country: 'Niger', city: 'Niamey', zone: 'Yantala, Kirkissoye', status: 'approved', availability: 'online' }, other_zone: autoCouriers.other_zone }, now: 100000 }).uid, 'multi_zone');
assert.equal(chooseAutomaticCourier({ country: 'Niger', city: 'Niamey', zone: 'Yantala', couriers: autoCouriers, loadByUid: { same_zone: 3 }, now: 100000 }).uid, 'multi_zone');
assert.equal(chooseAutomaticCourier({ country: 'Niger', city: 'Niamey', zone: 'Yantala', couriers: autoCouriers, declinedCouriers: { same_zone: 99000 }, now: 100000 }).uid, 'multi_zone');
assert.equal(chooseAutomaticCourier({ country: 'Niger', city: 'Niamey', zone: 'Yantala', couriers: { old: { country: '', city: 'Niamey', zone: 'Yantala', status: 'approved', availability: 'online' } }, now: 100000 }).uid, 'old');
assert.equal(chooseAutomaticCourier({ country: 'Niger', city: 'Niamey', zone: 'Goudel', couriers: autoCouriers, now: 100000 }), null);
assert.equal(chooseAutomaticCourier({ country: 'Niger', city: 'Niamey', zone: 'Kirkissoye', couriers: { multi_zone: autoCouriers.multi_zone }, now: 100000 }).uid, 'multi_zone');
assert.equal(chooseAutomaticCourier({ country: 'Niger', city: 'Niamey', zone: 'Goudel', couriers: { all_city: { country: 'Niger', city: 'Niamey', zone: 'Tous les quartiers', status: 'approved', availability: 'online' } }, now: 100000 }).uid, 'all_city');

const tariffCourier = {
  country: 'Niger', city: 'Niamey', status: 'approved', availability: 'online',
  tariffs: [
    { city: 'Niamey', zone: 'Yantala', fee: 1800, active: true },
    { city: 'Niamey', zone: 'Tous les quartiers', fee: 1500, active: true },
    { city: 'Zinder', zone: 'Centre', fee: 2200, active: true },
    { city: 'Niamey', zone: 'Goudel', fee: -50, active: true },
  ],
};
assert.equal(courierTariffFor(tariffCourier, { country: 'Niger', city: 'Niamey', zone: 'Yantala' }).fee, 1500, 'la grille ville entière doit pouvoir couvrir un quartier');
assert.equal(courierTariffFor(tariffCourier, { country: 'Niger', city: 'Zinder', zone: 'Centre' }).fee, 2200, 'un livreur peut publier un tarif pour une autre ville');
assert.equal(courierTariffFor(tariffCourier, { country: 'Niger', city: 'Niamey', zone: 'Goudel' }).fee, 1500, 'un prix invalide ne doit jamais être retenu');
assert.equal(courierTariffFor(tariffCourier, { country: 'Nigeria', city: 'Niamey', zone: 'Yantala' }), null, 'le pays doit correspondre');
assert.equal(courierTariffFor(tariffCourier, { country: 'Niger', city: 'Niamey', zone: '' }), null, 'une destination sans quartier ne reçoit pas de devis');
const pricedCouriers = {
  expensive: { ...tariffCourier, tariffs: [{ city: 'Niamey', zone: 'Yantala', fee: 2500 }] },
  cheapest: { ...tariffCourier, tariffs: [{ city: 'Niamey', zone: 'Yantala', fee: 1200 }] },
  offline: { ...tariffCourier, availability: 'offline', tariffs: [{ city: 'Niamey', zone: 'Yantala', fee: 500 }] },
  pending: { ...tariffCourier, status: 'pending', tariffs: [{ city: 'Niamey', zone: 'Yantala', fee: 300 }] },
};
const quotedCourier = chooseAutomaticCourier({ country: 'Niger', city: 'Niamey', zone: 'Yantala', couriers: pricedCouriers, requireTariff: true, now: 100000 });
assert.equal(quotedCourier.uid, 'cheapest', 'MSDN doit automatiquement choisir le tarif admissible le moins cher');
assert.equal(chooseAutomaticCourier({ country: 'Niger', city: 'Niamey', zone: 'Yantala', couriers: pricedCouriers, requireTariff: true, tariffFee: 2500, now: 100000 }).uid, 'expensive', 'un devis accepté doit préserver le prix affiché');

console.log('MSDN DELIVERY V2+ : règles, tarifs par ville/quartier et attribution automatique vérifiés.');
