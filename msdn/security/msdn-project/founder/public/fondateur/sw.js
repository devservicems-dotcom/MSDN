// MS Digital Network — service worker Fondateur (notifications Web Push uniquement).
// Pas de cache de pages ni de fichiers : aucune donnée périmée n'est servie.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = { title: 'MS Digital Network', body: '', url: '/' };
  try { data = Object.assign(data, event.data ? event.data.json() : {}); } catch {}
  const title = String(data.title || 'MS Digital Network').slice(0, 120);
  event.waitUntil(self.registration.showNotification(title, {
    body: String(data.body || '').slice(0, 240),
    icon: '/favicon.png',
    badge: '/favicon.png',
    tag: 'msdn-fondateur-' + String(data.tag || (title + '|' + String(data.body || '').slice(0, 80))).replace(/[^A-Za-z0-9_|.-]/g, '_').slice(0, 120),
    renotify: false,
    data: { url: data.url || '/' },
    actions: [{ action: 'discover', title: 'Découvrir' }]
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.url) || '/';
  let target = '/';
  try {
    const parsed = new URL(raw, self.location.origin);
    if (parsed.origin === self.location.origin) target = parsed.href;
  } catch {}
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const client of list) {
      if ('focus' in client) { if (client.navigate) client.navigate(target); return client.focus(); }
    }
    return self.clients.openWindow(target);
  }));
});
