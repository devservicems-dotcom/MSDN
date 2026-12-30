// Publication d'un e-book : écriture côté serveur (Admin SDK), indépendante des règles client.
// Conditions : compte non bloqué, Pass VIP actif, couverture et PDF Cloudinary en https, champs validés.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";

const ROOT = "msdn/v3";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const clean = (v, max) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
// Couverture et PDF : uniquement les fichiers hébergés sur Cloudinary (l'application envoie ses fichiers là-bas).
const cloudinaryUrl = (u) => { const v = String(u || "").trim(); try { const x = new URL(v); return x.protocol === "https:" && x.hostname === "res.cloudinary.com" && v.length <= 600 ? x.href : ""; } catch { return ""; } };
const httpsUrl = (u) => (/^https:\/\/.+/i.test(String(u || "").trim()) ? String(u).trim().slice(0, 600) : "");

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
    const plan = String(profile.planId || profile.planName || "").toLowerCase();
    if (!(profile.planStatus === "active" && /vip/.test(plan))) return json({ message: "Le Pass VIP actif est requis pour publier un e-book." }, 402);

    const body = await req.json().catch(() => ({}));
    const id = clean(body.id, 120);
    const title = clean(body.title, 120), author = clean(body.author, 120), category = clean(body.category, 60), description = clean(body.description, 2000);
    const price = Number(body.price);
    const contentSource = clean(body.contentSource, 40) || "MSDN";
    const accessLevel = clean(body.accessLevel, 20) || "public";
    const requestedProvider = clean(body.paymentProvider, 20).toLowerCase();
    const paymentProvider = price === 0 ? "free" : (requestedProvider === "komipay" || requestedProvider === "msdn" ? "komipay" : "");
    const image = cloudinaryUrl(body.image), fileUrl = cloudinaryUrl(body.fileUrl), chariowUrl = httpsUrl(body.chariowUrl);
    if (!/^[A-Za-z0-9_-]{6,120}$/.test(id)) return json({ message: "Identifiant e-book invalide." }, 422);
    if (!title || !author || !category || !description) return json({ message: "Complète les champs obligatoires." }, 422);
    if (!Number.isSafeInteger(price) || price < 0) return json({ message: "Le prix doit être un entier positif ou nul." }, 422);
    if (!image) return json({ message: "La couverture n’a pas été reçue ou n’est pas hébergée sur MSDN. Réessaie le téléchargement de l’image." }, 422);
    if (!fileUrl) return json({ message: "Le PDF n’a pas été reçu ou n’est pas hébergé sur MSDN. Réessaie le téléchargement du fichier." }, 422);
    if (price > 0 && !paymentProvider) return json({ message: "Les e-books payants utilisent les moyens de paiement MSDN activés (KomiPay ou MoneyFusion)." }, 422);
    if (chariowUrl) return json({ message: "Les liens de paiement Chariow ne sont plus acceptés pour les nouveaux e-books MSDN." }, 422);

    const existing = (await db.ref(`${ROOT}/publicEbooks/${id}`).get()).val();
    if (existing && existing.sellerUid !== uid) return json({ message: "Cet identifiant appartient déjà à un autre auteur." }, 409);

    const now = Date.now();
    const book = {
      id, title, author, category, description, price, image, fileUrl, url: fileUrl, chariowUrl, paymentProvider, contentSource, accessLevel,
      ownerUid: uid, sellerUid: uid, sellerName: clean(profile.name || identity.name || "", 120), audience: "users",
      active: true, published: true, status: "published", createdAt: now, publishedAt: now,
    };
    const publicBook = { ...book };
    // Ne jamais exposer le PDF payant/VIP dans les nœuds lisibles par les membres.
    if (price > 0 || accessLevel.toLowerCase() === "vip") {
      delete publicBook.fileUrl;
      delete publicBook.url;
    }
    await db.ref().update({
      [`${ROOT}/publicConfig/ebooks/${id}`]: publicBook,
      [`${ROOT}/publicEbooks/${id}`]: publicBook,
      [`${ROOT}/privateEbooks/${id}`]: { id, fileUrl, ownerUid: uid, paymentProvider, createdAt: now, updatedAt: now },
    });
    const message = price <= 0
      ? "E-book gratuit publié. Le téléchargement est disponible sur la boutique."
      : paymentProvider === "chariow"
        ? "E-book publié. Les clients paieront sur le checkout Chariow du vendeur."
        : "E-book publié sur MS Digital Network. Les clients paieront via carte Visa/Mastercard avec KomiPay ou via MoneyFusion ; les recettes sont encaissées par MS Digital Network.";
    return json({ ok: true, id, paymentProvider, message });
  } catch (e) {
    console.error("ebook-publish", String(e?.message || e).slice(0, 200));
    return json({ message: "Publication impossible pour le moment. Réessaie dans un instant." }, 500);
  }
}
