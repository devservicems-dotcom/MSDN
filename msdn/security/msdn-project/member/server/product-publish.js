// Publication d'un produit Marketplace : écriture côté serveur (Admin SDK), indépendante des règles client.
// Conditions : compte non bloqué, Pass VIP actif, champs validés.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";

const ROOT = "msdn/v3";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const clean = (v, max) => String(v ?? "").trim().slice(0, max);
const httpsOrEmpty = (u) => (/^https:\/\/.+/i.test(String(u || "").trim()) ? String(u).trim().slice(0, 500) : "");
function resolveProductType(explicit, category, title, description) {
  const cleanText = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const kind = cleanText(explicit).trim(), cat = cleanText(category), all = cat + " " + cleanText(title) + " " + cleanText(description);
  const physicalCategory = /\b(vetements?|habillement|chaussures?|chaussettes?|pantalons?|jeans?|robes?|chemises?|vestes?|sweats?|capuches?|gants?|sacs?|textiles?|cosmetiques?|parfums?|bijoux|electroniques?|telephones?|produits physiques?)\b/.test(cat);
  const physicalTitle = /\b(pantalon|cargo|chaussettes?|chaussures?|baskets?|sneakers?|robe|chemise|veste|sweat|hoodie|gants?|t-shirt|tee shirt)\b/.test(all);
  if ((physicalCategory || physicalTitle) && (!kind || kind === "service" || kind === "produit")) return "physique";
  return ["fichier", "formation", "service", "physique"].includes(kind) ? kind : /\b(e-?book|livre numerique)\b/.test(all) ? "fichier" : "service";
}

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Configuration Firebase serveur manquante.");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const auth = req.headers.get("authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token) return json({ message: "Connexion requise." }, 401);
    const app = adminApp();
    const identity = await getAuth(app).verifyIdToken(token, true);
    const uid = identity.uid;
    const db = getDatabase(app);
    const profile = (await db.ref(`${ROOT}/users/${uid}`).get()).val() || {};
    if (profile.banned === true || profile.status === "blocked") return json({ message: "Compte bloqué." }, 403);
    const plan = String(profile.planId || profile.planName || profile.plan || "").toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");
    if (!(profile.planStatus === "active" && /vip/.test(plan))) return json({ code: "VIP_REQUIRED", message: "Le Pass VIP actif est requis pour ajouter ou publier un produit Marketplace. Avec Starter, tu peux consulter la Marketplace et acheter auprès des vendeurs." }, 402);

    const body = await req.json().catch(() => ({}));
    const id = clean(body.id, 120);
    const title = clean(body.title, 120), category = clean(body.category, 60), description = clean(body.description, 2000);
    const price = Number(body.price);
    const productType = resolveProductType(body.type, category, title, description);
    const whatsapp = String(body.whatsapp || "").replace(/\D/g, "");
    if (!/^[A-Za-z0-9_-]{6,120}$/.test(id)) return json({ message: "Identifiant produit invalide." }, 422);
    if (!title || !category || !description) return json({ message: "Complète les informations du produit." }, 422);
    if (!Number.isSafeInteger(price) || price < 0) return json({ message: "Le prix doit être un entier positif ou nul." }, 422);
    if (whatsapp.length < 8 || whatsapp.length > 15) return json({ message: "Numéro WhatsApp invalide : indicatif pays inclus." }, 422);
    const productUrl = httpsOrEmpty(body.productUrl), image = httpsOrEmpty(body.image);
    if (String(body.productUrl || "").trim() && !productUrl) return json({ message: "Le lien d’achat doit commencer par https://." }, 422);

    const existing = (await db.ref(`${ROOT}/publicMarketplace/${id}`).get()).val();
    if (existing && existing.sellerUid !== uid) return json({ message: "Cet identifiant appartient déjà à un autre vendeur." }, 409);

    const now = Date.now();
    const sellerName = clean(profile.name || identity.name || "Vendeur MSDN", 120);
    const product = {
      id, sourceRequestId: id, ownerUid: uid, sellerUid: uid, sellerName, whatsapp, title, category, description, price, image, productUrl,
      type: productType, productType, audience: "users", status: "published", active: true, createdAt: now, publishedAt: now, publishedBy: uid,
    };
    const request = { uid, id, productId: id, title, category, description, price, image, productUrl, whatsapp, sellerName, type: productType, status: "approved", createdAt: now, publishedAt: now };
    await db.ref().update({
      [`${ROOT}/publicConfig/marketplace/${id}`]: product,
      [`${ROOT}/publicMarketplace/${id}`]: product,
      [`${ROOT}/shop/publicMarketplace/${id}`]: product,
      [`${ROOT}/productRequests/${uid}/${id}`]: request,
    });
    return json({ ok: true, id, message: "Produit publié dans la Marketplace." });
  } catch (e) {
    console.error("product-publish", String(e?.message || e).slice(0, 200));
    return json({ message: "Publication impossible pour le moment. Réessaie dans un instant." }, 500);
  }
}
