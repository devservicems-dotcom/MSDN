// MS Digital Network — service worker msdn-v145-withdraw-logos-2026-11-29
// Réseau d'abord, aucun cache persistant (revalidation à chaque ouverture) : toute nouvelle version déployée remplace l'ancienne.

self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
// Notifications du téléphone (Web Push)
self.addEventListener('push',e=>{let d={title:'MS Digital Network',body:'',url:'/utilisateur/'};try{d=Object.assign(d,e.data?e.data.json():{})}catch{}e.waitUntil(self.registration.showNotification(String(d.title).slice(0,120),{body:String(d.body||'').slice(0,240),icon:'/icons/icon-192.png',badge:'/icons/badge-96.png',data:{url:d.url||'/utilisateur/'},actions:[{action:'discover',title:'Découvrir'}],timestamp:Number(d.timestamp)||Date.now(),renotify:true,vibrate:[120,60,120],tag:'msdn-'+String(d.tag||d.title||'notification').slice(0,80)}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const raw=(e.notification.data&&e.notification.data.url)||'/utilisateur/';let target='/utilisateur/';try{const parsed=new URL(raw,self.location.origin);if(parsed.origin===self.location.origin && parsed.pathname.startsWith('/utilisateur/'))target=parsed.href}catch{}e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{for(const c of list){if('focus' in c){c.navigate&&c.navigate(target);return c.focus()}}return self.clients.openWindow(target)}))});
