// Résolution des liens courts MS CHOP : /s/<slug> et /s/p-<productId>.
// La destination est toujours construite sur l'origine officielle, jamais depuis une URL fournie.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";

const ROOT = "msdn/v3/shop";
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "");
  const databaseURL = String(process.env.FIREBASE_DATABASE_URL || "");
  if (!raw || !databaseURL) throw new Error("Firebase serveur non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}

function notFound() {
  return new Response("Lien MS CHOP introuvable ou indisponible.", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

export default async function shopShortLink(request) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...JSON_HEADERS, allow: "GET, HEAD" } });
  }
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/s\/([A-Za-z0-9_-]{1,180})\/?$/);
  if (!match) return notFound();
  const slug = match[1];
  try {
    const db = getDatabase(adminApp());
    let destination = "";

    // Product links are stable, opaque IDs prefixed with p-; the public product view
    // performs its own visibility check before rendering or allowing a purchase.
    if (slug.startsWith("p_")) {
      const productId = slug.slice(2);
      if (!/^[A-Za-z0-9_-]{6,160}$/.test(productId)) return notFound();
      const product = (await db.ref(`${ROOT}/products/${productId}`).get()).val();
      if (!product || product.active === false || product.status === "removed" || product.status === "blocked" || product.destinations?.shop === false) return notFound();
      const storeId = String(product.storeId || product.sellerUid || product.ownerUid || "");
      if (!storeId) return notFound();
      const store = (await db.ref(`${ROOT}/stores/${storeId}`).get()).val();
      if (!store || store.status === "paused" || !(store.status === "published" || store.status === "active" || store.active === true)) return notFound();
      destination = `/shop/?produit=${encodeURIComponent(productId)}`;
    } else {
      if (!slugPattern.test(slug)) return notFound();
      const stores = (await db.ref(`${ROOT}/stores`).get()).val();
      if (!stores || typeof stores !== "object") return notFound();
      const found = Object.entries(stores).find(([, value]) => {
        if (!value || typeof value !== "object") return false;
        const row = value;
        return String(row.slug || "").toLowerCase() === slug &&
          row.status !== "paused" &&
          (row.status === "published" || row.status === "active" || row.active === true);
      });
      if (!found) return notFound();
      destination = `/shop/?boutique=${encodeURIComponent(found[0])}`;
    }

    return new Response(null, { status: 302, headers: { location: new URL(destination, url.origin).href, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  } catch (error) {
    console.error("shop short link", String(error?.message || error).slice(0, 160));
    return new Response("Lien temporairement indisponible. Réessayez plus tard.", {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "retry-after": "60" },
    });
  }
}
