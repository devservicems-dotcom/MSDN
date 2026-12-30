// Géographie mondiale des livraisons : catalogue ISO complet et rapprochement des zones.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GLOBAL_GEOGRAPHY } from '../public/utilisateur/global-geography.js';
import { chooseAutomaticCourier, normalizeDeliveryPlace } from '../server/_delivery-logic.js';

assert.equal(GLOBAL_GEOGRAPHY.countries.length, 249, '249 pays et territoires (ISO 3166-1)');
assert.equal(Object.values(GLOBAL_GEOGRAPHY.regions).reduce((n, r) => n + r.length, 0), 5046, '5 046 subdivisions (ISO 3166-2)');
const niger = GLOBAL_GEOGRAPHY.countries.find((c) => c.code === 'NE');
assert.equal(niger.name, 'Niger');
assert.equal(GLOBAL_GEOGRAPHY.regions.NE.length, 8);
assert.equal(normalizeDeliveryPlace('Côte d’Ivoire'), normalizeDeliveryPlace("cote d'ivoire"));

const couriers = { c1: { status: 'approved', availability: 'online', country: 'Niger', region: 'Niamey', city: 'Niamey', zone: 'Plateau', tariffs: [{ country: 'Niger', region: 'Niamey', city: 'Niamey', zone: 'Plateau', fee: 1000 }] } };
const pick = (zone) => chooseAutomaticCourier({ country: 'Niger', region: 'Niamey', city: 'niamey', zone, couriers, requireTariff: true });
assert.equal(pick('plateau')?.uid, 'c1');
assert.equal(pick('Yantala'), null, 'un quartier sans tarif publié n’est pas attribué');

const shop = JSON.parse(readFileSync('../../../shop/MS_DIGITAL_SHOP/src/lib/global-geography.json', 'utf8'));
assert.equal(shop.countries.length, 249, 'MS CHOP utilise le même catalogue');
console.log('Test géographie mondiale OK.');
