// Téléchargement contrôlé des e-books MSDN : vérifie le Pass VIP ou l'achat KomiPay côté serveur.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";

const ROOT = "msdn/v3";
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
function appInstance() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Configuration Firebase serveur manquante.");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
function safeCloudinaryUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && url.hostname === "res.cloudinary.com" ? url.href : "";
  } catch { return ""; }
}
function safeFilename(value) {
  return String(value || "ebook-msdn").normalize("NFKD").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 80) || "ebook-msdn";
}
async function streamPdf(fileUrl, title) {
  const upstream = await fetch(fileUrl, { signal: AbortSignal.timeout(20000), redirect: "follow" });
  if (upstream.url && safeCloudinaryUrl(upstream.url) !== upstream.url) return json({ message: "Le PDF est momentanément indisponible." }, 502);
  if (!upstream.ok || !upstream.body) return json({ message: "Le PDF est momentanément indisponible." }, 502);
  const headers = new Headers({
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="${safeFilename(title)}.pdf"`,
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  });
  const length = upstream.headers.get("content-length");
  if (length) headers.set("content-length", length);
  return new Response(upstream.body, { status: 200, headers });
}
export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const authHeader = req.headers.get("authorization") || "", token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) return json({ message: "Connexion requise." }, 401);
    const app = appInstance();
    let user;
    try { user = await getAuth(app).verifyIdToken(token, true); }
    catch { return json({ message: "Session expirée. Reconnecte-toi." }, 401); }
    if (user.email_verified !== true) return json({ message: "Adresse e-mail non vérifiée." }, 403);
    const body = await req.json().catch(() => ({}));
    const ebookId = String(body.ebookId || "").trim();
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(ebookId)) return json({ message: "E-book invalide." }, 400);
    const db = getDatabase(app);
    const profile = (await db.ref(`${ROOT}/users/${user.uid}`).get()).val() || {};
    if (profile.banned === true || profile.status === "blocked") return json({ message: "Compte bloqué." }, 403);
    let ebook = null;
    for (const path of [`${ROOT}/publicConfig/ebooks/${ebookId}`, `${ROOT}/publicEbooks/${ebookId}`]) {
      const snap = await db.ref(path).get();
      if (snap.exists()) { ebook = snap.val(); break; }
    }
    if (!ebook || ebook.active === false || ebook.published === false || ebook.status === "removed") return json({ message: "Cet e-book n'est plus disponible." }, 404);
    const price = Math.max(0, Number(ebook.price) || 0);
    const level = String(ebook.accessLevel || "public").toLowerCase();
    if (price > 0) {
      if (String(ebook.paymentProvider || "").toLowerCase() === "chariow" || ebook.chariowUrl) return json({ message: "Le téléchargement de cet e-book est fourni par Chariow après achat." }, 409);
      const purchase = (await db.ref(`${ROOT}/users/${user.uid}/ebookPurchases/${ebookId}`).get()).val();
      if (purchase?.status !== "paid") return json({ message: "Achat non confirmé. Termine le paiement avant de télécharger." }, 403);
    } else if (level === "vip") {
      const plan = String(profile.planId || profile.planName || "").toLowerCase();
      if (profile.planStatus !== "active" || !/vip/.test(plan)) return json({ message: "Un Pass VIP actif est requis pour télécharger cette ressource." }, 403);
    }
    const privateFile = (await db.ref(`${ROOT}/privateEbooks/${ebookId}`).get()).val() || {};
    const fileUrl = safeCloudinaryUrl(privateFile.fileUrl || ebook.fileUrl || ebook.downloadUrl);
    if (!fileUrl) return json({ message: "Le fichier PDF n'est pas disponible." }, 404);
    return await streamPdf(fileUrl, ebook.title);
  } catch (error) {
    console.error("ebook-download", String(error?.message || error).slice(0, 160));
    return json({ message: "Téléchargement impossible pour le moment. Réessaie plus tard." }, 500);
  }
}
