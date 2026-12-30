import fs from 'node:fs';
import assert from 'node:assert/strict';
const app=fs.readFileSync('public/fondateur/assets/js/app.js','utf8');
const html=fs.readFileSync('public/fondateur/index.html','utf8');
assert.match(app,/if \(!content\.innerHTML\.trim\(\)\) content\.innerHTML = '<div class=/,'Founder must keep previous page visible while loading the next page');
assert.match(html,/app\.js\?v=\d{8}-[\w-]+/,'Founder cache version should be refreshed');
console.log('MSDN V69 founder no-flash navigation checks: OK');
