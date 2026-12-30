// MS CHOP — consultation hors connexion et notifications (Web Push).
// Réseau d'abord pour les pages : les mises à jour arrivent normalement ; la copie ne sert que sans réseau.
const PAGES = "mschop-pages-v1";
const ASSETS = "mschop-assets-v1";
const IMAGES = "mschop-images-v1";
const SHELL = "/shop/";

async function put(cacheName, request, response, max) {
  if (!response || !(response.ok || response.type === "opaque")) return;
  const cache = await caches.open(cacheName);
  await cache.put(request, response);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((key) => cache.delete(key)));
}

async function precache() {
  const response = await fetch(SHELL, { cache: "reload" });
  if (!response.ok) return;
  const html = await response.clone().text();
  await put(PAGES, SHELL, response, 60);
  const urls = [...new Set(html.match(/\/shop\/(?:assets|vendor|icons)\/[^"'\s)<>]+/g) || [])];
  await Promise.all(urls.map((url) => fetch(url).then((r) => put(ASSETS, url, r, 250)).catch(() => {})));
}

self.addEventListener("install", (event) => event.waitUntil(precache().catch(() => {}).then(() => self.skipWaiting())));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// La page envoie les fichiers déjà chargés avant l'activation du service worker.
self.addEventListener("message", (event) => {
  const urls = event.data && event.data.type === "cache-assets" ? event.data.urls : [];
  event.waitUntil(
    Promise.all(
      (urls || [])
        .filter((url) => String(url).startsWith(self.location.origin + "/shop/assets/"))
        .map((url) => fetch(url).then((r) => put(ASSETS, url, r, 250)).catch(() => {})),
    ),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const same = url.origin === self.location.origin;
  const catalogue = same && url.pathname === "/shop/api/public/shop-product" && url.search === "";
  if (same && url.pathname.startsWith("/shop/api/") && !catalogue) return;

  if (catalogue || (request.mode === "navigate" && same && url.pathname.startsWith("/shop"))) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Les adresses avec paramètres (paiement, achat) ne sont jamais conservées.
          if (!url.search) event.waitUntil(put(PAGES, request, response.clone(), 60));
          return response;
        })
        .catch(async () => (await caches.match(request)) || (!catalogue && (await caches.match(SHELL))) || Response.error()),
    );
    return;
  }

  if (same && /^\/shop\/(assets|vendor|icons|logos|media)\//.test(url.pathname) && !request.headers.has("range")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            event.waitUntil(put(ASSETS, request, response.clone(), 250));
            return response;
          }),
      ),
    );
    return;
  }

  // Photos publiques des produits (jamais les fichiers payants, qui sont « authenticated »).
  const picture =
    request.destination === "image" && url.hostname === "res.cloudinary.com" && url.pathname.includes("/image/upload/");
  const font = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (picture || font) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            event.waitUntil(put(IMAGES, request, response.clone(), 200));
            return response;
          }),
      ),
    );
  }
});

self.addEventListener("push", (event) => {
  let data = { title: "MS Digital Shop", body: "", url: "/shop/?vue=notifications", tag: "" };
  try {
    data = Object.assign(data, event.data ? event.data.json() : {});
  } catch {
    // Message illisible : on affiche le titre par défaut.
  }
  event.waitUntil(
    self.registration.showNotification(String(data.title).slice(0, 120), {
      body: String(data.body || "").slice(0, 240),
      icon: "/shop/icons/icon-192.png",
      badge: "/shop/icons/badge-96.png",
      tag: "msds-" + String(data.tag || data.title || "notice").slice(0, 80),
      renotify: true,
      timestamp: Date.now(),
      vibrate: [120, 60, 120],
      data: { url: data.url || "/shop/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.url) || "/shop/";
  let target = "/shop/";
  try {
    const parsed = new URL(raw, self.location.origin);
    if (parsed.origin === self.location.origin && parsed.pathname.startsWith("/shop")) {
      target = parsed.href;
    }
  } catch {
    // Lien invalide : retour à l'accueil de la boutique.
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (new URL(client.url).pathname.startsWith("/shop") && "focus" in client) {
          if (client.navigate) {
            client.navigate(target);
          }
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
