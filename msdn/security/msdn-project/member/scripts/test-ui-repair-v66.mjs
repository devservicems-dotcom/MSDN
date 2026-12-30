import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.resolve(import.meta.dirname, '..');
const memberHtml = fs.readFileSync(path.join(root, 'public/utilisateur/index.html'), 'utf8');
const memberCss = fs.readFileSync(path.join(root, 'public/utilisateur/ui-repair-v66.css'), 'utf8');
const founderHtmlPath = path.resolve(root, '../founder/public/fondateur/index.html');
const founderHtml = fs.readFileSync(founderHtmlPath, 'utf8');
const founderCss = fs.readFileSync(path.resolve(root, '../founder/public/fondateur/assets/css/ui-repair-v63.css'), 'utf8');

for (const selector of [
  '.status-upload input[type="file"]',
  '.side-scrim',
  '.msdn-create-overlay',
  '.formation-card .mc-title',
  '.vcard .vc-title',
  '.dm-item',
  '.ws-card',
  '.public .promo-pack',
  '.msdn-create-sheet',
  '.status-sheet'
]) assert.ok(memberCss.includes(selector), `Missing member repair selector: ${selector}`);

assert.ok(memberHtml.includes('ui-repair-v66.css?v=20261123-ui-repair-v66'), 'Member repair stylesheet is not linked with cache version');
assert.ok(founderHtml.includes('ui-repair-v63.css?v=20261123-ui-repair-v63'), 'Founder repair stylesheet is not linked with cache version');
assert.ok(founderCss.includes('#mobile-overlay') && founderCss.includes('z-index: 1102'), 'Founder mobile drawer stacking repair missing');
assert.ok(memberCss.includes('z-index: 1202') && memberCss.includes('z-index: 1201'), 'Member drawer stacking repair missing');
assert.ok(memberCss.includes('backdrop-filter: none !important'), 'Member blur override missing');
console.log('UI repair V66/V63: OK — linked stylesheets, contrast targets, file input and drawer layers verified.');
