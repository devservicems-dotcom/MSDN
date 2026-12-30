import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../public/utilisateur/app.js');
const html = read('../public/utilisateur/index.html');
const cleanup = read('../server/status-cleanup.js');
const deletion = read('../server/status-delete.js');
const publication = read('../server/status-publish.js');
const cloudCore = read('../server/_cloud-core.js');
const worker = read('../src/worker.js');

// Navigation/pages: professional text posts and ephemeral photo/video statuses are separate features.
assert.ok(app.includes("if(page==='Statut Pro')return proStatusHtml()"));
assert.ok(app.includes('function proStatusHtml()'));
assert.ok(app.includes('function statusPageHtml()'));
assert.ok(app.includes("if(page==='Annonces'||page==='Publicité')return adsPage()"));

// Professional posts must not be duplicated in ordinary Annonces or consume the three-ad limit.
assert.ok(app.includes("const memberPosts=(cache.memberAds||[]).filter(a=>a&&a.kind!=='pro_status')"));
assert.ok(app.includes('const mine=memberPosts.filter(a=>a.uid===user.uid).length'));
assert.ok(app.includes("kind:'pro_status'") && app.includes("expiresAt:now+statusHours('pro')*3600000"));

// Expired professional posts are cleaned from memberAnnouncements; ordinary ads are untouched.
assert.ok(cleanup.includes('memberAnnouncements'));
assert.ok(cleanup.includes('item.kind !== "pro_status"'));
assert.ok(cleanup.includes('announcementsRemoved'));
assert.ok(cleanup.includes('STATUS_TTL_MS = 24 * 60 * 60 * 1000'));

// Manual status deletion must remove its Cloudinary media before removing the Firebase row.
assert.ok(deletion.includes('destroyCloudMedia') && deletion.includes('status-cleanup.js'));
assert.ok(deletion.includes('await destroyCloudMedia(mediaUrl, accounts)'));
assert.ok(deletion.includes('if (!deleted)'));
assert.ok(deletion.includes('await statusRef.remove()'));
assert.ok(worker.includes("'status-delete': h_status_delete"));

// Publication endpoint accepts only a Cloudinary object in the dedicated folder with consistent media type.
assert.ok(publication.includes('mediaMatch'));
assert.ok(publication.includes('res\\.cloudinary\\.com'));
assert.ok(publication.includes('msdn\\/statuts'));
assert.ok(publication.includes('videoExtension'));
assert.ok(cloudCore.includes('Suppression automatique après 24 h'));

// Cache invalidation and no accidental duplicate named functions in the app module.
assert.ok(/app\.js\?v=\d{8}[\w-]*/.test(html));
const names = [...app.matchAll(/(?:^|\n)\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]);
assert.equal(new Set(names).size, names.length, 'Déclarations de fonctions dupliquées dans app.js.');

console.log('Audit complémentaire membre OK : séparation des flux, expiration, Cloudinary, navigation et cache.');
