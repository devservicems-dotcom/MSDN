import fs from 'node:fs';
const ui=fs.readFileSync(new URL('../public/utilisateur/app.js',import.meta.url),'utf8');
const cloud=fs.readFileSync(new URL('../server/_cloud-core.js',import.meta.url),'utf8');
const rules=fs.readFileSync(new URL('../database.rules.json',import.meta.url),'utf8');
for(const [label,ok] of [
 ['member e-book cover import',ui.includes('name="coverFile" type="file"')],
 ['member e-book PDF import',ui.includes('name="pdfFile" type="file"')],
 ['member e-book Cloudinary image upload',ui.includes("cloudSign(token,{purpose:'ebook',kind:'image'})")],
 ['member e-book Cloudinary PDF upload',ui.includes("cloudSign(token,{purpose:'ebook',kind:'pdf'})")],
 ['raw PDF uploads are signed',cloud.includes('b?.kind === "pdf"')&&cloud.includes('formats = kind === "raw" ? "pdf"')],
 ['paid local PDFs allowed by database rules',rules.includes("newData.child('price').val() > 0 && (newData.child('fileUrl').isString()")],
 ['new paid e-books expose only the two MSDN methods',ui.includes('paymentProvider=price>0?\'komipay\':\'free\'')&&ui.includes('value="moneyfusion"')&&!ui.includes('carte Visa / Mastercard')&&ui.includes('MS Digital Network · Mobile Money')]
]) if(!ok) throw new Error(`Missing ${label}`);
console.log('E-book local import smoke test and two-method policy OK.');
