// Connexion Chariow personnelle : chaque vendeur connecte sa clé API.
// Les clés sont chiffrées côté serveur et les produits publiés sont partagés
// dans les chemins Firebase réellement écoutés par l'application membre.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { saveSecret, readSecret, deleteSecret, canStoreSecrets, secretStatus } from "./_secret-store.js";
import { getDatabase } from "./_cloudflare-database.js";

const FOUNDER_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
const BASE = "https://api.chariow.com/v1";
const SECRET_PREFIX = "chariowUsers/";
const CATEGORIES = {
  creative_arts: "Arts créatifs",
  technology: "Technologie",
  business_and_finance: "Business et finance",
  personal_development: "Développement personnel",
  education_and_learning: "Éducation et formation",
  entertainment: "Divertissement",
  health_and_wellness: "Santé et bien-être",
  literature_and_publishing: "Littérature et édition",
  media_and_communication: "Médias et communication",
  miscellaneous: "Autres",
};
const TYPES = {
  downloadable: "E-book / fichier",
  course: "Formation",
  license: "Licence",
  service: "Service",
  bundle: "Pack",
  coaching: "Coaching",
};

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré.");
  let serviceAccount;
  try { serviceAccount = JSON.parse(raw); }
  catch { throw new Error("Configuration du compte de service Firebase invalide."); }
  return initializeApp({ credential: cert(serviceAccount), databaseURL: databaseURL.trim() });
}

function httpsUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return "";
    return url.href.slice(0, 700);
  } catch { return ""; }
}

function storeUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  return httpsUrl(/^https:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`);
}

function safeKey(value) {
  return String(value || "").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 120) || "product";
}

function plainText(value, max = 3000) {
  return String(value || "")
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|h[1-6]|li|ul|ol|blockquote)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
    .replace(/\s+\n/g, "\n").replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ").trim().slice(0, max);
}

function normalizeProduct(product, publicStoreUrl) {
  const id = String(product?.id || "").trim().slice(0, 120);
  const slug = String(product?.slug || "").trim().slice(0, 120);
  const pricing = product?.pricing || {};
  const current = pricing.current_price || pricing.effective || pricing.price || {};
  const isFree = product?.is_free === true || pricing.type === "free";
  const rawPrice = Number(current?.value);
  const price = isFree ? 0 : (Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : null);
  const currency = String(current?.currency || "").trim().toUpperCase().slice(0, 6);
  const formatted = String(current?.formatted || "").trim().slice(0, 40);
  const type = String(product?.type || "").toLowerCase().slice(0, 50);
  const pricingType = String(pricing?.type || "").toLowerCase();
  const status = String(product?.status || "").toLowerCase();
  const published = product?.is_published === true || status === "published";

  // La réponse documentée List Products ne garantit pas un permalink par produit.
  // On accepte un lien direct uniquement si Chariow le renvoie explicitement.
  const productUrl = httpsUrl(
    product?.url || product?.public_url || product?.product_url ||
    product?.checkout_url || product?.links?.public || product?.seo?.url
  );
  const image = httpsUrl(product?.pictures?.cover) || httpsUrl(product?.pictures?.thumbnail);
  // Tenter le checkout pour tous les types sauf ceux explicitement non pris en charge par Chariow.
  // Si Chariow refuse un type, le handler checkout renvoie la boutique publique du vendeur.
  const unsupportedTypes = new Set(["service", "coaching"]);
  const buyable = Boolean(id && !["what_you_want", "pay_what_you_want"].includes(pricingType) && !unsupportedTypes.has(type));
  const categoryValue = String(product?.category?.value || "");
  const categoryLabel = String(product?.category?.label || "");
  const priceLabel = isFree ? "Gratuit" : pricingType === "what_you_want" ? "Prix libre" : formatted || (price === null ? "Voir sur Chariow" : `${price.toLocaleString("fr-FR")} ${currency}`.trim());

  return {
    id,
    slug,
    title: String(product?.name || "Produit numérique").trim().slice(0, 120),
    description: plainText(product?.description),
    category: String(CATEGORIES[categoryValue] || TYPES[type] || categoryLabel || "Produit numérique").slice(0, 80),
    type,
    price,
    priceLabel,
    currency,
    isFree,
    image,
    // Ne jamais fabriquer un lien produit avec /slug : le checkout REST est la voie fiable.
    productUrl,
    storeUrl: publicStoreUrl,
    buyable,
    published,
  };
}

function apiErrorMessage(status, payload) {
  const detail = String(payload?.message || "").trim();
  if (status === 401) return "Chariow a refusé cette clé API (401). Vérifie qu'elle est correcte et qu'elle n'a pas été révoquée.";
  if (status === 403) {
    const scopes = Array.isArray(payload?.errors) ? payload.errors.join(" ") : detail;
    return `Droits API insuffisants (403). Active store.read et products.read pour synchroniser la boutique, checkout.write pour lancer les paiements et sales.read pour les confirmer${scopes ? ` — ${scopes}` : ""}.`;
  }
  if (status === 429) return "Limite de requêtes Chariow atteinte. Attends une minute puis relance la synchronisation.";
  return detail ? `Chariow : ${detail}` : `Chariow a répondu avec l'erreur HTTP ${status}.`;
}

async function apiGet(path, key) {
  const response = await fetch(`${BASE}${path}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(apiErrorMessage(response.status, data));
    error.status = response.status;
    throw error;
  }
  return data;
}

async function listProducts(key) {
  const products = [];
  let cursor = "";
  for (let page = 0; page < 10; page++) {
    const query = new URLSearchParams({ per_page: "100" });
    if (cursor) query.set("cursor", cursor);
    const response = await apiGet(`/products?${query.toString()}`, key);
    // Format officiel : { data: [...], pagination: {...} }.
    // Les deux formes historiques sont conservées en compatibilité.
    const box = response?.data;
    const rows = Array.isArray(box) ? box : Array.isArray(box?.data) ? box.data : [];
    products.push(...rows);
    const pagination = response?.pagination || box?.pagination || {};
    const next = String(pagination.next_cursor || "");
    const hasMore = pagination.has_more_pages ?? pagination.has_more ?? Boolean(next);
    if (!hasMore || !next || next === cursor) break;
    cursor = next;
  }
  return products.slice(0, 1000);
}

async function publishCatalog(app, uid, displayName, store, rows) {
  const db = getDatabase(app);
  const updates = {};
  const visible = {};
  const now = Date.now();

  for (const source of rows.slice(0, 1000)) {
    const product = normalizeProduct(source, store.url);
    if (!product.id || !product.title || !product.published) continue;

    const id = `ch_${safeKey(uid)}_${safeKey(product.id)}`;
    const book = {
      id,
      apiId: product.id,
      slug: product.slug,
      title: product.title,
      author: displayName || "Vendeur Chariow",
      sellerName: displayName || "Vendeur Chariow",
      sellerUid: uid,
      ownerUid: uid,
      sellerType: "chariow",
      paymentProvider: "chariow",
      category: product.category,
      description: product.description,
      price: product.price,
      priceLabel: product.priceLabel,
      currency: product.currency,
      isFree: product.isFree,
      image: product.image,
      chariowUrl: product.productUrl,
      chariowStoreUrl: product.storeUrl,
      buyable: product.buyable,
      productType: product.type,
      audience: "users",
      accessLevel: "public",
      active: true,
      published: true,
      status: "published",
      contentSource: "Chariow",
      updatedAt: now,
    };

    visible[id] = book;
    // Chemins racine : ce sont ceux qu'écoute l'application membre.
    updates[`publicEbooks/${id}`] = book;
    updates[`publicConfig/ebooks/${id}`] = book;
    // Compatibilité avec les anciennes routes / fonctions MSDN v3.
    updates[`msdn/v3/publicEbooks/${id}`] = book;
    updates[`msdn/v3/publicConfig/ebooks/${id}`] = book;
  }

  const ownerPath = `msdn/v3/chariowCatalogByOwner/${uid}`;
  const old = (await db.ref(ownerPath).get()).val() || {};
  for (const [oldId, oldBook] of Object.entries(old)) {
    if (visible[oldId]) continue;
    const archived = { ...(oldBook || {}), active: false, published: false, status: "archived", updatedAt: now };
    updates[`publicEbooks/${oldId}`] = archived;
    updates[`publicConfig/ebooks/${oldId}`] = archived;
    updates[`msdn/v3/publicEbooks/${oldId}`] = archived;
    updates[`msdn/v3/publicConfig/ebooks/${oldId}`] = archived;
  }

  if (Object.keys(updates).length) await db.ref().update(updates);
  await db.ref(ownerPath).set(visible);
  return Object.keys(visible).length;
}

async function readAndValidateStore(key) {
  const storeResponse = await apiGet("/store", key);
  const store = storeResponse?.data || storeResponse || {};
  if (!store || typeof store !== "object") throw new Error("Chariow n'a pas renvoyé les informations de la boutique.");
  return {
    id: String(store.id || "").slice(0, 120),
    name: String(store.name || "Ma boutique Chariow").slice(0, 120),
    url: storeUrl(store.url),
    status: String(store.status || "").slice(0, 40),
  };
}

export default async function handler(request) {
  if (request.method !== "GET" && request.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return json({ ok: false, message: "Authentification requise." }, 401);

    const user = await getAuth(app).verifyIdToken(token, true);
    const uid = user.uid;
    const secretName = `${SECRET_PREFIX}${uid}`;
    const isFounder = uid === FOUNDER_UID;
    const canSave = await canStoreSecrets();
    const db = getDatabase(app);

    if (request.method === "GET") {
      const personal = await secretStatus(app, secretName);
      const centralKey = isFounder ? String(process.env.CHARIOW_API_KEY || "").trim() : "";
      const index = (await db.ref(`msdn/v3/chariowCatalogByOwner/${uid}`).get()).val() || {};
      const publishedCount = Object.values(index).filter(item => item && item.published === true && item.active !== false).length;
      return json({
        ok: true,
        mode: "personal",
        stored: personal.stored || Boolean(centralKey),
        personalStored: personal.stored,
        last4: personal.last4 || (centralKey ? centralKey.slice(-4) : ""),
        usingCentral: !personal.stored && Boolean(centralKey),
        publishedCount,
        storeReady: canSave,
        canEdit: canSave,
      });
    }

    const body = await request.json().catch(() => ({}));
    if (body.action === "delete") {
      await deleteSecret(app, secretName);
      const previous = (await db.ref(`msdn/v3/chariowCatalogByOwner/${uid}`).get()).val() || {};
      const updates = {};
      const now = Date.now();
      for (const [id, item] of Object.entries(previous)) {
        const archived = { ...(item || {}), active: false, published: false, status: "archived", updatedAt: now };
        updates[`publicEbooks/${id}`] = archived;
        updates[`publicConfig/ebooks/${id}`] = archived;
        updates[`msdn/v3/publicEbooks/${id}`] = archived;
        updates[`msdn/v3/publicConfig/ebooks/${id}`] = archived;
      }
      if (Object.keys(updates).length) await db.ref().update(updates);
      await db.ref(`msdn/v3/chariowCatalogByOwner/${uid}`).remove();
      return json({ ok: true, stored: false, publishedCount: 0 });
    }

    if (body.action !== "save" && body.action !== "sync") return json({ ok: false, message: "Action inconnue." }, 400);
    if (!isFounder) {
      const versionedProfile = await db.ref(`msdn/v3/users/${uid}`).get();
      const profile = versionedProfile.exists() ? versionedProfile.val() || {} : (await db.ref(`users/${uid}`).get()).val() || {};
      const plan = String(profile.planId || profile.planName || profile.plan || "").toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");
      if (!(profile.planStatus === "active" && /vip/.test(plan))) {
        return json({ ok: false, code: "VIP_REQUIRED", message: "Le Pass VIP actif est requis pour connecter ou synchroniser Chariow et publier ses e-books. Le Pass Starter permet de consulter et d’acheter, pas de publier." }, 402);
      }
    }
    if (!canSave) return json({ ok: false, message: "Configuration serveur incomplète : ajoute SETTINGS_ENCRYPTION_KEY comme secret Cloudflare (32 caractères minimum)." }, 503);

    let apiKey = "";
    if (body.action === "save") {
      apiKey = String(body.apiKey || "").trim();
      if (!/^[A-Za-z0-9_.-]{20,220}$/.test(apiKey)) {
        return json({ ok: false, message: "Clé API Chariow invalide. Vérifie la clé copiée depuis Paramètres → Développeur → Clés API." }, 400);
      }
    } else {
      apiKey = await readSecret(app, secretName) || (isFounder ? String(process.env.CHARIOW_API_KEY || "").trim() : "");
      if (!apiKey) return json({ ok: false, message: "Aucune clé Chariow enregistrée. Ajoute d'abord ta clé API." }, 409);
    }

    try {
      const store = await readAndValidateStore(apiKey);
      const sourceProducts = await listProducts(apiKey);
      // L'API est validée avant l'enregistrement : une clé refusée ne remplace jamais l'ancienne.
      if (body.action === "save") await saveSecret(app, secretName, apiKey);
      const publishedCount = await publishCatalog(app, uid, user.name || user.email || "Vendeur MSDN", store, sourceProducts);
      return json({
        ok: true,
        stored: true,
        last4: apiKey.slice(-4),
        publishedCount,
        sourceProducts: sourceProducts.length,
        storeName: store.name,
        storeUrl: store.url,
        message: sourceProducts.length === 0
          ? "Clé enregistrée. La boutique ne contient aucun produit renvoyé par l'API pour le moment."
          : publishedCount === 0
            ? "Clé enregistrée. Aucun produit publié et exploitable n'a été trouvé ; vérifie leur statut dans Chariow."
            : `${publishedCount} produit(s) publié(s) dans la bibliothèque MSDN.`,
      });
    } catch (error) {
      if (error?.status) return json({ ok: false, message: String(error.message || "Erreur Chariow").slice(0, 300), code: `CHARIOW_${error.status}` }, error.status === 429 ? 429 : 422);
      throw error;
    }
  } catch (error) {
    console.error("my-chariow", error?.message || error);
    return json({ ok: false, message: "Connexion Chariow indisponible. Vérifie Firebase et les journaux du Worker.", code: "CHARIOW_SYNC_ERROR" }, 500);
  }
}
