// Interface privée: aucune requête interceptée, aucun cache hors ligne.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
