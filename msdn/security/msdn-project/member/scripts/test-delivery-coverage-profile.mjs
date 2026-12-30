import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  canEditCourierProfile,
  chooseAutomaticCourier,
  courierStatusLabel,
  courierTariffFor,
} from '../server/_delivery-logic.js';

// 1. Grilles historiques (sans pays) : comportement inchangé.
const legacy = { status: 'approved', availability: 'online', country: 'Niger', city: 'Niamey', zone: 'Yantala', tariffs: [{ city: 'Niamey', zone: 'Yantala', fee: 1000 }] };
assert.equal(courierTariffFor(legacy, { country: 'Niger', city: 'Niamey', zone: 'Yantala' })?.fee, 1000);
assert.equal(courierTariffFor(legacy, { country: 'Bénin', city: 'Niamey', zone: 'Yantala' }), null, 'une ligne sans pays ne couvre que le pays du profil');

// 2. Un livreur peut desservir un autre pays uniquement avec une ligne de tarif explicite.
const multi = { ...legacy, tariffs: [...legacy.tariffs, { country: 'Bénin', city: 'Cotonou', zone: 'Tous les quartiers', fee: 2500 }] };
assert.equal(courierTariffFor(multi, { country: 'benin', city: 'Cotonou', zone: 'Akpakpa' })?.fee, 2500);
assert.equal(courierTariffFor(multi, { country: 'Niger', city: 'Cotonou', zone: 'Akpakpa' }), null, 'le tarif Bénin ne doit pas servir une ville homonyme du Niger');
assert.equal(courierTariffFor(multi, { country: 'Togo', city: 'Cotonou', zone: 'Akpakpa' }), null);

// 2b. La région est une dimension de ciblage exacte ; un tarif explicite autorise une autre région.
const regional = {
  ...legacy,
  region: 'Zinder',
  tariffs: [
    { country: 'Niger', region: 'Niamey', city: 'Niamey', zone: 'Yantala', fee: 1500 },
  ],
};
assert.equal(courierTariffFor(regional, { country: 'Niger', region: 'Niamey', city: 'Niamey', zone: 'Yantala' })?.fee, 1500);
assert.equal(courierTariffFor(regional, { country: 'Niger', region: 'Zinder', city: 'Niamey', zone: 'Yantala' }), null, 'un tarif régional ne doit pas couvrir une autre région');
assert.equal(courierTariffFor(legacy, { country: 'Niger', region: 'Zinder', city: 'Niamey', zone: 'Yantala' }), null, 'un ancien tarif sans région reste limité à la région du profil');

// 3. Attribution automatique : pays étranger = tarif explicite obligatoire.
const pick = (couriers, place, extra = {}) => chooseAutomaticCourier({ ...place, couriers, ...extra });
assert.equal(pick({ a: multi }, { country: 'Bénin', city: 'Cotonou', zone: 'Akpakpa' }, { requireTariff: true })?.uid, 'a');
assert.equal(pick({ a: legacy }, { country: 'Bénin', city: 'Niamey', zone: 'Yantala' }), null, 'sans tarif pour ce pays, le livreur est écarté');
assert.equal(pick({ a: legacy }, { country: 'Niger', city: 'Niamey', zone: 'Yantala' })?.uid, 'a');
assert.equal(pick({ a: { ...multi, availability: 'offline' } }, { country: 'Bénin', city: 'Cotonou', zone: 'Akpakpa' }), null, 'un livreur hors ligne ne reçoit rien');
assert.equal(pick({ a: { ...multi, status: 'pending' } }, { country: 'Bénin', city: 'Cotonou', zone: 'Akpakpa' }), null, 'un profil non approuvé ne reçoit rien');

// 4. Libellés : aucun code technique dans les messages.
assert.equal(courierStatusLabel('rejected'), 'non retenu');
assert.equal(courierStatusLabel('suspended'), 'suspendu');
assert.equal(courierStatusLabel('whatever'), 'à examiner');

// 5. Profil : modifiable par le livreur seulement s'il est en attente ou approuvé.
assert.equal(canEditCourierProfile({ status: 'approved' }), true);
assert.equal(canEditCourierProfile({ status: 'pending' }), true);
assert.equal(canEditCourierProfile({ status: 'suspended' }), false);
assert.equal(canEditCourierProfile({ status: 'rejected' }), false);
assert.equal(canEditCourierProfile(null), false);

// 6. Serveur : la mise à jour du profil ne peut jamais toucher au statut ni à la disponibilité.
const server = await readFile(new URL('../server/delivery.js', import.meta.url), 'utf8');
const fn = server.slice(server.indexOf('async function updateCourierProfile'), server.indexOf('async function setAvailability'));
assert.match(fn, /canEditCourierProfile\(courier\)/);
assert.match(fn, /\.update\(\{ phone, country, region, city, zone, profileUpdatedAt: now, updatedAt: now \}\)/);
assert.doesNotMatch(fn, /status|availability|reviewedBy/, 'updateCourierProfile ne doit écrire ni statut ni disponibilité');
assert.match(server, /action === 'update_profile'\) result = await updateCourierProfile\(db, user\.uid, body, profile\)/, "le profil modifié est toujours celui du jeton vérifié");
assert.match(server, /if \(targetUid === uid\) throw new DeliveryError\('Tu ne peux pas valider ou modifier ton propre profil livreur\.'\)/, 'auto-validation toujours bloquée côté serveur');
assert.doesNotMatch(server, /Statut de ton profil : \$\{status\}/, 'plus de code de statut brut dans la notification');
assert.match(server, /courierStatusLabel\(status\)/);

console.log('MSDN DELIVERY : zones multi-pays, mise à jour du profil sans élévation de statut et libellés lisibles vérifiés.');
