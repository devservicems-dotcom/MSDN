import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { saveLanding } from '../server/founder/landing-settings.mjs';

function mockDb() {
  const writes = [];
  return { writes, ref(path = '') { return { update: async value => writes.push({ path, value }) }; } };
}
const db = mockDb();
const result = await saveLanding(db, 'founder_uid_123', {
  title: 'Rejoignez MSDN',
  text: 'Construisons le réseau numérique.',
  heroImage: 'https://res.cloudinary.com/demo/image/upload/team.jpg',
  ctaLabel: 'Rejoindre',
  ctaUrl: '/fondateur/',
  footerLinks: [{ label: 'À propos', url: '/#apropos' }, { label: 'Contact', url: 'mailto:help@example.com' }]
});
assert.equal(result.links, 2);
assert.equal(db.writes.length, 1);
assert.equal(db.writes[0].value['msdn/v3/publicSettings/landing'].title, 'Rejoignez MSDN');
assert.deepEqual(db.writes[0].value['msdn/v3/publicSettings/landing'], db.writes[0].value['publicSettings/landing']);
await assert.rejects(() => saveLanding(mockDb(), 'founder_uid_123', { title: 'X', text: 'Y', footerLinks: [{ label: 'Bad', url: 'javascript:alert(1)' }] }), /Lien de bas de page/);
await assert.rejects(() => saveLanding(mockDb(), 'founder_uid_123', { title: '', text: 'Y' }), /titre/);
// Plusieurs photos : ordre conservé, doublons retirés, première photo reprise dans heroImage.
const multi = mockDb();
const many = await saveLanding(multi, 'founder_uid_123', { title: 'T', text: 'D', heroImages: ['https://res.cloudinary.com/demo/a.jpg', 'https://res.cloudinary.com/demo/b.jpg', 'https://res.cloudinary.com/demo/a.jpg'] });
assert.equal(many.photos, 2);
const savedLanding = multi.writes[0].value['publicSettings/landing'];
assert.deepEqual(savedLanding.heroImages, ['https://res.cloudinary.com/demo/a.jpg', 'https://res.cloudinary.com/demo/b.jpg']);
assert.equal(savedLanding.heroImage, 'https://res.cloudinary.com/demo/a.jpg');
// Supprimer toutes les photos vide la liste.
const none = mockDb();
await saveLanding(none, 'founder_uid_123', { title: 'T', text: 'D', heroImages: [] });
assert.deepEqual(none.writes[0].value['publicSettings/landing'].heroImages, []);
assert.equal(none.writes[0].value['publicSettings/landing'].heroImage, '');
// L'ancien champ unique reste accepté.
assert.deepEqual(db.writes[0].value['publicSettings/landing'].heroImages, ['https://res.cloudinary.com/demo/image/upload/team.jpg']);
await assert.rejects(() => saveLanding(mockDb(), 'founder_uid_123', { title: 'T', text: 'D', heroImages: Array.from({ length: 11 }, (_, i) => 'https://res.cloudinary.com/demo/' + i + '.jpg') }), /10 photos/);
await assert.rejects(() => saveLanding(mockDb(), 'founder_uid_123', { title: 'T', text: 'D', heroImages: ['http://exemple.com/a.jpg'] }), /Photo 1/);
const founderUi = readFileSync(new URL('../public/fondateur/assets/js/app.js', import.meta.url), 'utf8');
const memberUi = readFileSync(new URL('../../member/public/utilisateur/app.js', import.meta.url), 'utf8');
const memberCss = readFileSync(new URL('../../member/public/utilisateur/styles.css', import.meta.url), 'utf8');
const founderHtml = readFileSync(new URL('../public/fondateur/index.html', import.meta.url), 'utf8');
const founderCss = readFileSync(new URL('../public/fondateur/assets/css/msdn-v2-founder.css', import.meta.url), 'utf8');
assert.match(founderUi, /landingPhotoRemove[\s\S]*?form\.requestSubmit\(\)/, 'la suppression doit enregistrer immédiatement le formulaire');
assert.match(founderUi, /heroImages = f\.getAll\('heroImages'\)/, 'les photos restantes doivent être les seules envoyées');
assert.doesNotMatch(memberUi, /data-landing-pause|landing-pause|data-land="(?:login|signup)"/, 'les contrôles pause/connexion/inscription ne doivent pas apparaître sur l’accueil public');
assert.match(memberUi, /setInterval\(\(\)=>\{if\(document\.hidden\)return;document\.querySelectorAll\('\[data-landing-slider\]'\)/, 'le carrousel doit avancer automatiquement sans dépendre du réglage Android de réduction des animations');
assert.match(memberCss, /height:auto!important;max-height:none!important;object-fit:contain!important/, 'les photos doivent rester entières et sans limite de hauteur');
assert.match(founderHtml, /topbar-brand-label[^>]*>Centre Fondateur[\s\S]*?<small>Thème<\/small>[\s\S]*?<small>Actualiser<\/small>[\s\S]*?topbar-account-label[^>]*>Compte/, 'l’en-tête mobile doit expliquer clairement les commandes');
assert.match(founderCss, /topbar-brand-label[\s\S]*?topbar-account-label/, 'l’en-tête doit montrer son fil d’Ariane et les libellés sur mobile');
console.log('Founder landing settings: validation, URL safety and legacy/versioned sync OK.');
