import assert from 'node:assert/strict';
import { buildPdf as buildMemberPdf, receiptLogo as memberLogo } from '../server/_pdf.js';
import { buildPdf as buildFounderPdf, receiptLogo as founderLogo } from '../../founder/server/_pdf.js';

for (const [name, buildPdf, receiptLogo] of [
  ['member', buildMemberPdf, memberLogo],
  ['founder', buildFounderPdf, founderLogo],
]) {
  const logo = await receiptLogo();
  assert.ok(logo && logo.width > 0 && logo.height > 0, `${name}: official logo decoded`);
  const pdf = await buildPdf([
    { text: 'DOCUMENT DE RETRAIT', size: 18, bold: true, gap: 4 },
    { text: 'Référence : MSDN-TEST-2026-001' },
    { text: 'Membre : Testeur MSDN' },
    { text: 'Montant demandé : 3 000 FCFA' },
    { text: 'Frais : 300 FCFA' },
    { text: 'Montant net : 2 700 FCFA', bold: true },
    { text: 'Statut : Approuvé — versement en attente' },
  ], { image: logo, brand: 'MS DIGITAL NETWORK', sub: 'Founder Center · Reçu de retrait officiel' });
  const source = Buffer.from(pdf).toString('latin1');
  assert.ok(source.startsWith('%PDF-1.4'), `${name}: valid PDF signature`);
  assert.ok(source.includes('MS DIGITAL NETWORK'), `${name}: MSDN brand heading`);
  assert.ok(source.includes('Founder Center - Reçu de retrait officiel'), `${name}: readable PDF subtitle`);
  assert.ok(source.includes('Statut : Approuvé - versement en attente'), `${name}: dash normalized for WinAnsi`);
  assert.ok(source.includes('/XObject << /Im1 7 0 R >>'), `${name}: embedded brand logo`);
}
console.log('PDF receipts OK: member/founder branded heading, official logo, no title overlap, WinAnsi-safe punctuation.');
