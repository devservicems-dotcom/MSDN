import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(p,'utf8');
const publicHtml=read('public/index.html');
const memberHtml=read('public/utilisateur/index.html');
const homeCss=read('public/public-contrast-home-v74.css');
const contrastCss=read('public/public-contrast-v73.css');
const memberTheme=read('public/utilisateur/ui-theme-v70.css');
const memberPolish=read('public/utilisateur/ui-polish-v71.css');
const app=read('public/utilisateur/app.js');
assert.match(publicHtml,/localStorage\.getItem\("msdn-theme"\)/,'Public homepage must reuse the saved member theme');
assert.match(publicHtml,/(public-contrast-home-v74|home-optimized)\.css\?v=/,'Public homepage theme layer must be linked');
assert.match(memberHtml,/public-contrast-v73\.css\?v=/,'Member public/auth pages must load contrast refinement');
for(const theme of ['light','dark']){
  assert.ok(homeCss.includes(`:root[data-msdn-theme="${theme}"]`),`Homepage ${theme} palette missing`);
  assert.ok(memberTheme.includes(`html[data-msdn-theme="${theme}"]`),`Member app ${theme} layer missing`);
  assert.ok(memberPolish.includes(`html[data-msdn-theme="${theme}"]`),`Member polish ${theme} layer missing`);
}
assert.match(contrastCss,/html:not\(\[data-msdn-theme="dark"\]\)/,'Public pages must have a deterministic light-mode contrast layer');
assert.match(app,/function badgeVerified\(\)\{return partnerIsActive\(\)\}/,'Verified badge approval rule must not be weakened');
assert.match(app,/function shareMediaFallback\(/,'Android media sharing fallback missing');
assert.match(app,/appRoot\.insertBefore\(scrim,appRoot\.firstChild\)/,'Mobile drawer stacking fix missing');
assert.doesNotMatch(app,/removeAttribute\('data-msdn-theme'\)/,'Logout must not erase the saved active theme from the page');
console.log('Public/member light-dark theme completeness: OK');
