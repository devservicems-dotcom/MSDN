// Abonnements : reprise du paiement existant sans doublon + moyens de paiement affichés seulement s'ils sont actifs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const app = read('../public/utilisateur/app.js'), pay = read('../public/utilisateur/paiement.js');
const recover = read('../server/payment-recover.js'), initiate = read('../server/payment-initiate.js');

// Le bouton « Reprendre / suivre mon paiement » est un lien vers le suivi de la commande EXISTANTE (référence + prestataire).
assert.match(app, /pending\?`<a class="btn primary wide" href="\/utilisateur\/paiement\?reference=\$\{encodeURIComponent\(pendingRef\)\}&provider=/);
assert.doesNotMatch(app, /Reprendre \/ suivre mon paiement<\/button>/, 'la reprise ne doit pas être un bouton qui relance payment-initiate');
// La page de suivi retrouve la commande par référence côté serveur, pour l'utilisateur connecté uniquement.
assert.match(pay, /async function recoverByReference\(\)/);
assert.match(pay, /body:JSON\.stringify\(\{referenceExterne: reference\}\)/);
assert.match(recover, /paymentOrders\/\$\{user\.uid\}\/\$\{explicitReference\}/, 'la commande est lue sous le compte du demandeur');
assert.match(recover, /value\.userUid !== user\.uid && value\.uid !== user\.uid\) return json\(\{ message: "Accès refusé\." \}, 403\)/);
assert.doesNotMatch(recover, /\.push\(|paymentOrders[^\n]*\.set\(/, 'la récupération ne crée aucune commande');
assert.match(recover, /moneyfusionRedirectAllowed\(order\.redirectUrl\)/, 'seul le lien MoneyFusion officiel d’origine est renvoyé');
// Le lien d'origine n'est proposé que si la commande est encore en attente ; les états finaux n'ouvrent jamais le paiement.
assert.match(pay, /const redirect = \['paid','failed','expired','rejected','refused','cancelled','canceled'\]\.includes\(status\) \? '' : safeRedirect/);
assert.match(pay, /Session de paiement expirée/);
assert.match(pay, /Créer un nouveau paiement/);
assert.match(pay, /window\.confirm\('Cette commande est terminée sans paiement confirmé\./, 'nouvelle tentative seulement après confirmation');
assert.match(pay, /state === 'paid'\s*\? '<a class="btn primary" href="\/utilisateur\/\?page=Abonnement">Voir mon abonnement<\/a>'/);
assert.match(app, /\['Abonnement','Portefeuille','Support'\]\.includes\(dp\)/);

// Moyens de paiement des cartes d'abonnement : pilotés par la réponse serveur checkMethods.
assert.match(app, /function planPayLogosHtml\(\)/);
assert.match(app, /if\(m\.nita_transfert===true\)items\.push\(logo\('mynita','MyNITA via KomiPay'\)\)/);
assert.match(app, /if\(m\.amana_transfert===true\)items\.push\(logo\('amanata','AmanaTa via KomiPay'\)\)/);
assert.match(app, /if\(m\.moneyfusion===true\)items\.push/);
assert.doesNotMatch(app, /disponibilité vérifiée avant paiement/, 'plus de logos affichés sans vérification');
for (const f of ['mynita', 'amanata', 'airtel-money', 'mtn-momo', 'moov-money', 'orange-money', 'wave', 'mixx-by-yas']) assert.ok(fs.existsSync(new URL(`../public/utilisateur/logos/${f}.webp`, import.meta.url)), `logo ${f}`);
// Serveur : codes de méthode, restriction +227 et refus d'un moyen non configuré ou désactivé.
assert.match(initiate, /nita_transfert: \{ label: "MyNITA", sta: true \}/);
assert.match(initiate, /amana_transfert: \{ label: "AmanaTa", sta: true \}/);
assert.match(initiate, /method\.sta && !\/\^\\\+227\\d\{8\}\$\/\.test\(payerPhone\)/);
assert.match(initiate, /code: "METHOD_DISABLED"/);
assert.match(initiate, /methodEnabled\(code, credentialsReady\) && entry\?\.active !== false/);
console.log('Test abonnements OK : reprise par référence sans doublon, états finaux sans réouverture, MyNITA/AmanaTa via KomiPay (+227) affichés seulement si actifs.');
