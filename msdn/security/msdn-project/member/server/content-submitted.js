// Alerte après publication d'un e-book ou d'un produit par un membre : le fondateur est prévenu pour modérer,
// le membre reçoit une confirmation. La publication elle-même est faite par l'espace membre (règles de la base) ;
// ici on vérifie que l'enregistrement existe bien et appartient à l'appelant, pour éviter toute fausse alerte.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { notifyMember, notifyFounder } from "./_notify.js";
const DB_ROOT = "msdn/v3";
const ID_RE = /^[A-Za-z0-9_-]{4,120}$/;
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const body = await req.json().catch(() => ({}));
    const kind = body.kind === "ebook" ? "ebook" : body.kind === "product" ? "product" : "";
    const id = String(body.id || "");
    if (!kind || !ID_RE.test(id)) return json({ ok: false, message: "Publication invalide." }, 400);
    const db = getDatabase(app);
    const path = kind === "ebook" ? `${DB_ROOT}/publicConfig/ebooks/${id}` : `${DB_ROOT}/publicMarketplace/${id}`;
    const record = (await db.ref(path).get()).val();
    if (!record || typeof record !== "object") return json({ ok: false, message: "Publication introuvable." }, 404);
    if (record.ownerUid !== user.uid && record.sellerUid !== user.uid) return json({ ok: false, message: "Cette publication ne t'appartient pas." }, 403);
    // Une seule alerte par publication, même si le bouton est pressé deux fois.
    const marker = await db.ref(`${DB_ROOT}/contentNotices/${id}`).transaction((cur) => (cur === null ? { at: Date.now(), by: user.uid } : undefined));
    if (!marker.committed) return json({ ok: true, duplicate: true });
    const title = String(record.title || "Sans titre").slice(0, 120);
    const seller = String(record.sellerName || "Un membre").slice(0, 80);
    const label = kind === "ebook" ? "e-book" : "produit";
    await notifyFounder(db, { title: `Nouveau ${label} à modérer`, message: `${seller} a publié « ${title} ».`, url: "/" }).catch(() => {});
    await notifyMember(db, user.uid, { title: `${kind === "ebook" ? "E-book" : "Produit"} publié`, message: `« ${title} » est visible dans l’espace membre.`, url: "/utilisateur/" }).catch(() => {});
    return json({ ok: true });
  } catch (e) {
    return json({ ok: false, message: "Alerte indisponible pour le moment." }, 500);
  }
}
