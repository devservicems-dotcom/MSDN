import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { isPaidPhysicalOrder } from '../server/_delivery-logic.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (file) => readFile(resolve(here, file), 'utf8');
const [cart, payments, settlement, seller, tracking, courierUi, delivery] = await Promise.all([
  read('../../../../shop/MS_DIGITAL_SHOP/src/components/shop/CartView.tsx'),
  read('../../../../shop/MS_DIGITAL_SHOP/src/lib/shop-payments.server.ts'),
  read('../../../../shop/MS_DIGITAL_SHOP/src/lib/payment-settlement.ts'),
  read('../../../../shop/MS_DIGITAL_SHOP/src/components/shop/SellerSpace.tsx'),
  read('../../../../shop/MS_DIGITAL_SHOP/src/components/shop/OrderTracking.tsx'),
  read('../../../../shop/MS_DIGITAL_SHOP/src/components/shop/CourierPortal.tsx'),
  read('../server/delivery.js'),
]);

assert.match(cart, /Je récupère moi-même/);
assert.match(cart, /Trouver un livreur/);
assert.match(cart, /deliveryMode === "courier"/);
assert.match(cart, /deliveryMode === "pickup"/);
assert.match(payments, /deliveryMode: z\.enum\(\["courier", "pickup"\]\)/);
assert.match(payments, /pickupPhysical/);
assert.match(settlement, /payment\.deliveryMode === "pickup" \? 0 : cartShipping\(items\)/);
assert.match(seller, /SellerPickupCode orderId=\{o\.id\}/);
assert.match(tracking, /issue_pickup_code/);
assert.match(tracking, /Code à communiquer au livreur/);
assert.match(courierUi, /Code de remise du vendeur/);
assert.match(courierUi, /Identité du profil MSDN/);
assert.match(delivery, /uid, memberUid: uid, name, phone/);
assert.match(delivery, /row\.courierContact =/);
assert.match(delivery, /courierProfile\.phone/);
assert.match(delivery, /async function issuePickupCode/);
assert.match(delivery, /mission\.sellerUid !== uid/);
assert.match(delivery, /async function pickupMission/);
assert.match(delivery, /current\.hash !== otp\.hash/);
assert.match(delivery, /verifiedBy: uid/);
assert.match(delivery, /pickupStoreAddress/);

const baseOrder = { sellerUid: 'seller1', status: 'paid', items: [{ type: 'physique' }] };
assert.equal(isPaidPhysicalOrder({ ...baseOrder, deliveryMode: 'pickup' }, 'seller1'), false, 'un retrait client ne doit pas déclencher de mission');
assert.equal(isPaidPhysicalOrder({ ...baseOrder, deliveryMode: 'courier' }, 'seller1'), true, 'une livraison payée doit être éligible');
assert.equal(isPaidPhysicalOrder(baseOrder, 'seller1'), true, 'les commandes historiques sans mode gardent la livraison par défaut');
assert.equal(isPaidPhysicalOrder({ ...baseOrder, status: 'pending_payment' }, 'seller1'), false, 'un paiement non confirmé ne doit pas déclencher la livraison');
assert.equal(isPaidPhysicalOrder({ ...baseOrder, items: [{ type: 'ebook' }] }, 'seller1'), false, 'un produit numérique ne doit pas déclencher de livreur');

console.log('MS CHOP checkout + identité livreur + remise du colis : assertions réussies.');
