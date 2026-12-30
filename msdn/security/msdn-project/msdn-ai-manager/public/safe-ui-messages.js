/* MSDN safe interface messages: technical diagnostics stay in console/server logs. */
(()=>{
 'use strict';
 const rules=[
  [/\b(?:Firebase|Cloudinary|Cloudflare|Firestore|Realtime Database|PostgreSQL|MySQL|MongoDB)\b.{0,100}\b(?:error|exception|failed|failure|denied|refused|unavailable|timeout|not found)\b/i,'Le service est temporairement indisponible. Réessayez dans quelques instants.'],
  [/\b(?:database|base de données)\b.{0,100}\b(?:connection|connexion|failed|error|refused|timeout|impossible)\b/i,'Impossible d’enregistrer les informations pour le moment. Réessayez.'],
  [/\b(?:TypeError|ReferenceError|SyntaxError|RangeError|Uncaught|UnhandledPromiseRejection)\b/i,'Une erreur technique est survenue. Réessayez.'],
  [/\b(?:undefined|null)\b.{0,50}\b(?:variable|property|propert|is not|cannot read)\b/i,'Certaines informations sont indisponibles. Actualisez la page et réessayez.'],
  [/\b(?:HTTP|API)\s*(?:4\d\d|5\d\d)\b.{0,80}/i,'Le service ne répond pas correctement. Réessayez dans quelques instants.'],
  [/\b(?:permission[_ -]?denied|auth\/|storage\/|functions\/)\b.{0,100}/i,'Vous n’avez pas accès à cette opération ou votre session doit être renouvelée.'],
  [/\b(?:stack trace|at\s+[\w$.]+\s*\(|node_modules\/|wrangler\/)\b.{0,160}/i,'Une erreur technique est survenue. Réessayez.']
 ];
 const safe=s=>{if(typeof s!=='string'||!s.trim())return s;let out=s;for(const [re,msg] of rules){if(re.test(out))return msg;}return out;};
 const scan=root=>{
  if(!root)return;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;
  while((n=walker.nextNode())){const p=n.parentElement;if(!p||/^(SCRIPT|STYLE|CODE|PRE|TEXTAREA)$/i.test(p.tagName)||p.closest('[data-msdn-technical-log]'))continue;const v=safe(n.nodeValue);if(v!==n.nodeValue)n.nodeValue=v;}
  if(root.querySelectorAll){root.querySelectorAll('[title],[aria-label],[placeholder],[data-error]').forEach(el=>{for(const a of ['title','aria-label','placeholder','data-error']){const v=el.getAttribute(a);if(v){const next=safe(v);if(next!==v)el.setAttribute(a,next);}}});}
 };
 const start=()=>{scan(document.body);const observer=new MutationObserver(records=>{for(const r of records){if(r.type==='characterData'){const p=r.target.parentElement;if(p&&!/^(SCRIPT|STYLE|CODE|PRE|TEXTAREA)$/i.test(p.tagName)){const v=safe(r.target.nodeValue);if(v!==r.target.nodeValue)r.target.nodeValue=v;}}else for(const node of r.addedNodes){if(node.nodeType===Node.TEXT_NODE){const v=safe(node.nodeValue);if(v!==node.nodeValue)node.nodeValue=v;}else if(node.nodeType===Node.ELEMENT_NODE)scan(node);}}});observer.observe(document.body,{subtree:true,childList:true,characterData:true});};
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
 window.msdnSafeInterfaceMessage=safe;
})();
