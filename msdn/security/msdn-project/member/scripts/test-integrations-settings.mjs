import fs from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const read = path => fs.readFileSync(new URL(path, root), 'utf8');
const worker = read('src/worker.js');
const app = read('public/utilisateur/app.js');
const drive = read('server/drive-connect.js');
const telegram = read('server/telegram-connect.js');
const webhook = read('server/telegram-webhook.js');

assert.match(worker, /'drive-connect'\s*:/);
assert.match(worker, /'telegram-connect'\s*:/);
assert.match(worker, /'telegram-webhook'\s*:/);
assert.match(drive, /verifyIdToken\(token,\s*true\)/);
assert.match(drive, /driveOAuthStates/);
assert.match(drive, /SETTINGS_ENCRYPTION_KEY/);
assert.match(drive, /googleDrive/);
assert.match(telegram, /email_verified\s*!==\s*true/);
assert.match(telegram, /telegramLinkCodes/);
assert.match(telegram, /expiresAt:\s*Date\.now\(\)\s*\+\s*10\s*\*\s*60\s*\*\s*1000/);
assert.match(webhook, /x-telegram-bot-api-secret-token/);
assert.match(webhook, /TELEGRAM_WEBHOOK_SECRET/);
// No fake controls are advertised in the client: the API is backend-only until a deliberate UI integration is built.
assert.doesNotMatch(app, /msdnIntegrationsMarkup|data-msdn-integration/);
console.log('Drive/Telegram : routes API présentes et protections vérifiées. Limite connue : aucune interface membre ne pilote encore ces intégrations.');
