import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const storage = await readFile(resolve(root, 'src/lib/cloudflare/storage.server.ts'), 'utf8');
const helper = await readFile(resolve(root, 'src/lib/cloudflare/msdn-storage.server.ts'), 'utf8');
const env = await readFile(resolve(root, 'src/lib/cloudflare/env.server.ts'), 'utf8');
const migration = await readFile(resolve(root, 'migrations/0004_msdn_secondary_storage.sql'), 'utf8');

assert.match(env, /MSDN_STORAGE_API_URL\?: string/);
assert.match(env, /MSDN_STORAGE_API_TOKEN\?: string/);
assert.match(helper, /mirrorToMsdnR2/);
assert.match(helper, /fallbackToMsdnR2/);
assert.match(helper, /downloadFromMsdnR2/);
assert.match(helper, /deleteFromMsdnR2/);
assert.match(helper, /idempotency-key/);
assert.match(storage, /fallbackToMsdnR2/);
assert.match(storage, /mirrorToMsdnR2/);
assert.match(storage, /downloadFromMsdnR2/);
assert.match(storage, /cleanupPreviousSecondary/);
assert.match(storage, /R2 primary download failed/);
assert.match(migration, /ADD COLUMN msdn_storage_id TEXT/i);
console.log('MSDN secondary storage source tests: OK');
