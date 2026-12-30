// Règle du Fondateur : la carte bancaire n'est proposée nulle part dans l'espace Membres,
// ni à l'écran ni côté serveur, quel que soit le réglage du compte de paiement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const app = read('public/utilisateur/app.js');
// Aucun bouton, aucune option ni aucun choix par défaut « carte ».
assert.doesNotMatch(app, /data-payment-method="bank_card"/, 'bouton carte dans le formulaire des Pass');
assert.doesNotMatch(app, /data-pm="bank_card"/, 'bouton carte dans le formulaire des campagnes');
assert.doesNotMatch(app, /<option value="bank_card"/, 'option carte dans une liste');
assert.doesNotMatch(app, /activeMethod='bank_card'|campaignMethod='bank_card'|selectCampaignMethod\('bank_card'\)|selectMethod\('bank_card'/, 'la carte ne doit plus être le choix par défaut');
assert.doesNotMatch(app, /Payer par carte Visa \/ Mastercard<\/button>/);
for (const page of ['public/produit/index.html', 'public/utilisateur/portail-paiement.html']) {
  const html = read(page);
  assert.doesNotMatch(html, /<option value="bank_card"|data-provider-card="komipay"|data-provider="komipay"/, page + ' propose encore la carte');
}
// Côté serveur : refus même si l'ancien réglage d'activation est présent.
const guest = read('server/_guest-market.js');
assert.match(guest, /if \(m\.card\) return false;/, 'le paiement invité par carte doit être refusé');
const initiate = read('server/payment-initiate.js');
assert.match(initiate, /if \(code === "bank_card"\) return false;/);
assert.match(initiate, /CARD_NOT_ACCEPTED/);
assert.match(read('server/guest-checkout.js'), /CARD_NOT_ACCEPTED/);
// La page d'accueil publique ne cite ni carte ni société de paiement.
assert.doesNotMatch(read('public/index.html'), /carte bancaire|visa|mastercard|komipay|moneyfusion/i);
console.log('Carte bancaire retirée : écrans, pages publiques et serveur vérifiés.');

// Vrais logos des moyens de paiement et recherche par photo du marché.
{
  const fs2 = await import('node:fs');
  const root = new URL('../public/utilisateur/', import.meta.url);
  const appJs = fs2.readFileSync(new URL('app.js', root), 'utf8');
  const followJs = fs2.readFileSync(new URL('paiement.js', root), 'utf8');
  const portal = fs2.readFileSync(new URL('portail-paiement.html', root), 'utf8');
  for (const name of ['airtel-money', 'mtn-momo', 'moov-money', 'orange-money', 'wave', 'mixx-by-yas', 'mynita', 'amanata', 'usdt-tether', 'bitcoin-crypto']) {
    assert.ok(fs2.existsSync(new URL('logos/' + name + '.webp', root)), 'Logo manquant : ' + name);
  }
  for (const gone of ['visa.svg', 'mastercard.svg']) assert.ok(!fs2.existsSync(new URL('logos/' + gone, root)), gone + ' doit être supprimé');
  for (const [label, text] of [['app.js', appJs], ['paiement.js', followJs], ['portail-paiement.html', portal]]) {
    const used = [...text.matchAll(/logos\/([a-z-]+)\.(svg|webp)/g)];
    assert.ok(used.length > 0, label + ' doit afficher des logos');
    for (const m of used) assert.ok(m[2] === 'webp' && fs2.existsSync(new URL('logos/' + m[1] + '.webp', root)), label + ' : logo introuvable ' + m[0]);
  }
  assert.doesNotMatch(followJs, /Visa|Mastercard|PAIEMENT PAR CARTE/);
  assert.doesNotMatch(appJs, /CARTE OU MONEYFUSION|Carte Visa\/Mastercard|carte Visa \/ Mastercard/);
  assert.match(appJs, /id="mkPhoto" type="file" accept="image\/\*"/);
  assert.match(appJs, /mode:'photo',image/);
  console.log('Vrais logos de paiement et recherche par photo : OK.');
}
