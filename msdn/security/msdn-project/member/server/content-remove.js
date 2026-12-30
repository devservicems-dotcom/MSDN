// Gestion sécurisée des publications personnelles (pause / reprise / retrait).
// Soft-delete : les achats et historiques restent intacts.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";

const ROOT = "msdn/v3";
const FOUNDER_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Configuration Firebase serveur manquante.");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
export default async function handler(req) {
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const header = req.headers.get("authorization") || "", token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return json({ ok: false, message: "Connexion requise." }, 401);
    const app = adminApp(), identity = await getAuth(app).verifyIdToken(token, true), uid = identity.uid;
    const body = await req.json().catch(() => ({}));
    const type = String(body.type || ""), id = String(body.id || "").trim(), action = String(body.action || "remove");
    if (!["ebook", "product"].includes(type) || !/^[A-Za-z0-9_-]{6,160}$/.test(id)) return json({ ok: false, message: "Contenu invalide." }, 422);
    if (!["remove", "set-active"].includes(action)) return json({ ok: false, message: "Action invalide." }, 422);
    if (action === "set-active" && typeof body.active !== "boolean") return json({ ok: false, message: "État de publication invalide." }, 422);

    const db = getDatabase(app);
    // Les fiches récentes sont dans msdn/v3 ; quelques contenus Chariow et anciennes fiches
    // sont encore stockés à la racine. On met à jour toutes les copies existantes.
    const paths = type === "ebook"
      ? [`${ROOT}/publicEbooks/${id}`, `${ROOT}/publicConfig/ebooks/${id}`, `publicEbooks/${id}`, `publicConfig/ebooks/${id}`]
      : [`${ROOT}/publicMarketplace/${id}`, `${ROOT}/publicConfig/marketplace/${id}`, `${ROOT}/shop/publicMarketplace/${id}`, `publicMarketplace/${id}`, `publicConfig/marketplace/${id}`];
    const snapshots = await Promise.all(paths.map(path => db.ref(path).get()));
    const entries = snapshots.map((snapshot, index) => ({ path: paths[index], snapshot, item: snapshot.val() })).filter(entry => entry.snapshot.exists() && entry.item && typeof entry.item === "object");
    if (!entries.length) return json({ ok: false, message: "Publication introuvable ou déjà retirée." }, 404);
    const ownerOf = item => String(item.ownerUid || item.sellerUid || item.uid || item.userUid || item.createdByUid || item.createdBy || "").trim();
    const primaryOwner = entries.map(entry => ownerOf(entry.item)).find(Boolean) || "";
    if (!primaryOwner) return json({ ok: false, message: "Cette ancienne publication ne contient pas de propriétaire vérifiable. Demande à l’équipe MSDN de la corriger." }, 409);
    if (uid !== FOUNDER_UID && primaryOwner !== uid) return json({ ok: false, message: "Tu ne peux gérer que tes propres publications." }, 403);
    const conflictingCopy = entries.find(entry => ownerOf(entry.item) && ownerOf(entry.item) !== primaryOwner);
    if (conflictingCopy) return json({ ok: false, message: "Les copies de cette publication ne correspondent pas au même propriétaire. Contacte l’équipe MSDN avant de modifier ce contenu." }, 409);

    const now = Date.now();
    let patch, message;
    if (action === "set-active") {
      if (entries.some(entry => String(entry.item.status || "").toLowerCase() === "removed")) return json({ ok: false, message: "Cette publication a été retirée. Elle ne peut plus être réactivée." }, 409);
      const active = body.active;
      patch = { status: active ? "published" : "paused", active, published: active, updatedAt: now };
      message = active ? "Publication réactivée et visible dans MSDN." : "Publication désactivée. Elle n’apparaît plus aux autres membres.";
    } else {
      patch = { status: "removed", active: false, published: false, removedAt: now, removedBy: uid, updatedAt: now };
      message = type === "ebook" ? "E-book retiré de la bibliothèque. L’historique des achats est conservé." : "Produit retiré de la Marketplace. L’historique des commandes est conservé.";
    }
    const updates = {};
    for (const entry of entries) {
      for (const [key, value] of Object.entries(patch)) updates[`${entry.path}/${key}`] = value;
    }
    if (type === "product" && action === "remove") {
      const shopProductPath = `${ROOT}/shop/products/${id}`;
      const shopProductSnapshot = await db.ref(shopProductPath).get();
      const shopProduct = shopProductSnapshot.val();
      if (shopProduct && typeof shopProduct === "object") {
        const shopOwner = ownerOf(shopProduct);
        if (shopOwner && shopOwner !== primaryOwner) return json({ ok: false, message: "La fiche MS CHOP associée appartient à un autre vendeur. Contacte l’assistance." }, 409);
        updates[`${shopProductPath}/active`] = false;
        updates[`${shopProductPath}/status`] = "removed";
        updates[`${shopProductPath}/removedAt`] = now;
        updates[`${shopProductPath}/removedBy`] = uid;
        updates[`${shopProductPath}/destinations/shop`] = false;
        updates[`${shopProductPath}/destinations/marketplace`] = false;
        updates[`${shopProductPath}/destinations/ebooks`] = false;
        updates[`${shopProductPath}/updatedAt`] = now;
      }
      const requestPaths = [`${ROOT}/productRequests/${primaryOwner}/${id}`, `productRequests/${primaryOwner}/${id}`];
      const requestSnaps = await Promise.all(requestPaths.map(path => db.ref(path).get()));
      requestSnaps.forEach((snapshot, index) => {
        if (snapshot.exists()) updates[`${requestPaths[index]}/status`] = "removed";
      });
    }
    await db.ref().update(updates);
    return json({ ok: true, type, id, action, active: action === "set-active" ? body.active : false, updatedCopies: entries.length, message });
  } catch (error) {
    console.error("content-remove", String(error?.message || error).slice(0, 200));
    return json({ ok: false, message: "Modification impossible pour le moment. Réessaie." }, 500);
  }
}
