import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { saveSocialLink, removeSocialLink } from '../server/founder/social-links.mjs';

const ui = readFileSync(new URL('../public/fondateur/assets/js/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/fondateur/index.html', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
const operations = readFileSync(new URL('../server/founder/msdn-operations.mjs', import.meta.url), 'utf8');

assert.match(ui, /async function saveSocialLinkForm\(form\)/);
assert.match(ui, /#social-link-form button\[type="submit"\]/);
assert.match(ui, /setBusy\(btn,true,'Enregistrement…'\)/);
assert.match(ui, /await uploadAppLogo\(await cropToSquare\(file\),'content','publicSocialLinks'\)/);
assert.match(ui, /Le logo est trop lourd\. Choisis une image de 8 Mo maximum\./);
assert.match(ui, /linkedin:'LinkedIn'/);
assert.match(ui, /threads:'Threads'/);
assert.match(html, /assets\/js\/app\.js\?v=[^"']+/);
assert.match(worker, /h_founder_msdn_operations/);
assert.match(operations, /import \{ saveSocialLink, removeSocialLink \} from '\.\/social-links\.mjs'/);

const records = new Map();
const db = {
  ref(path = '') {
    return {
      push() { return { key: 'socialTestKey123' }; },
      async update(patch) {
        for (const [relativePath, value] of Object.entries(patch)) {
          if (value === null) records.delete(relativePath);
          else records.set(relativePath, structuredClone(value));
        }
      },
      async once(event) {
        assert.equal(event, 'value');
        return { val: () => structuredClone(records.get(path) ?? null) };
      },
    };
  },
};

const saved = await saveSocialLink(db, 'founder-test-uid', {
  platform: 'linkedin', name: 'Page MSDN', url: 'https://www.linkedin.com/company/msdn',
  logo: 'https://cdn.example.com/msdn.png', active: true, audience: 'all',
});
assert.equal(saved.id, 'socialTestKey123');
assert.equal(records.get(`msdn/v3/publicSocialLinks/${saved.id}`).url, 'https://www.linkedin.com/company/msdn');
assert.deepEqual(
  records.get(`msdn/v3/publicSocialLinks/${saved.id}`),
  records.get(`publicSocialLinks/${saved.id}`),
  'Le chemin de données Membres doit être une copie identique du chemin Fondateur.'
);
const createdAt = records.get(`msdn/v3/publicSocialLinks/${saved.id}`).createdAt;

const updated = await saveSocialLink(db, 'founder-test-uid', {
  id: saved.id, platform: 'threads', name: 'MSDN Threads', url: 'https://www.threads.net/@msdn', active: false,
});
assert.equal(updated.id, saved.id);
assert.equal(records.get(`msdn/v3/publicSocialLinks/${saved.id}`).active, false);
assert.equal(records.get(`msdn/v3/publicSocialLinks/${saved.id}`).createdAt, createdAt, 'La date de création est conservée lors de la modification.');
assert.equal(records.get(`publicSocialLinks/${saved.id}`).platform, 'threads');

await assert.rejects(
  saveSocialLink(db, 'founder-test-uid', { platform: 'youtube', name: 'Invalid', url: 'http://example.com' }),
  /seul un lien HTTPS valide est accepté/
);
await assert.rejects(
  saveSocialLink(db, 'founder-test-uid', { platform: 'myspace', name: 'Invalid', url: 'https://example.com' }),
  /Plateforme inconnue/
);

const removed = await removeSocialLink(db, 'founder-test-uid', { id: saved.id });
assert.equal(removed.id, saved.id);
assert.equal(records.has(`msdn/v3/publicSocialLinks/${saved.id}`), false);
assert.equal(records.has(`publicSocialLinks/${saved.id}`), false);

console.log('Test social-link-save OK : création, mise à jour, HTTPS, plateformes, conservation de createdAt et suppression synchronisée.');
