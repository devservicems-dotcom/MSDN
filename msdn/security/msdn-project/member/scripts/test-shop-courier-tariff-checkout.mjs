import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const read = (path) => readFile(resolve(here, path), 'utf8');
const [portal, cart, payments, settlement, mail, delivery] = await Promise.all([
  read('../../../../shop/MS_DIGITAL_SHOP/src/components/shop/CourierPortal.tsx'),
  read('../../../../shop/MS_DIGITAL_SHOP/src/components/shop/CartView.tsx'),
  read('../../../../shop/MS_DIGITAL_SHOP/src/lib/shop-payments.server.ts'),
  read('../../../../shop/MS_DIGITAL_SHOP/src/lib/payment-settlement.ts'),
  read('../../../../shop/MS_DIGITAL_SHOP/src/lib/shop-mail.server.ts'),
  read('../server/delivery.js'),
]);
assert.match(portal, /Mes tarifs de livraison/);
assert.match(portal, /update_tariffs/);
assert.match(portal, /Tous les quartiers/);
assert.match(portal, /tarif convenu/i);
assert.match(cart, /action: "quote"/);
assert.match(cart, /deliveryQuoteId: deliveryQuote\?\.quoteId/);
assert.match(cart, /Tarif livreur \(à régler à réception\)/);
assert.match(cart, /Coût total estimé/);
assert.match(payments, /deliveryQuoteSchema/);
assert.match(payments, /courierFee: checkout\.deliveryQuote\.fee/);
assert.match(settlement, /payment\.courierFee/);
assert.match(mail, /Tarif livreur à régler à la réception/);
assert.match(delivery, /quotedCourierUid: selected\.uid/);
assert.match(delivery, /tariff\.fee === Number\(quote\.fee\)/);
assert.match(delivery, /tariffFee: Number\(mission\.courierFee\)/);
console.log('MS CHOP : grille tarifaire du livreur, devis acheteur et séparation du paiement boutique vérifiés.');
