// Téléchargement invité après paiement KomiPay confirmé : la référence de commande sert de jeton.
import { _adminApp, getDatabase, json } from "./_guest-market.js";

function safeCloudinaryUrl(value) {
  try { const u = new URL(String(value || "")); return u.protocol === "https:" && u.hostname === "res.cloudinary.com" ? u.href : ""; }
  catch { return ""; }
}
function filename(value) {
  return String(value || "ebook-msdn").normalize("NFKD").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 80) || "ebook-msdn";
}
export default async function handler(req) {
  if (req.method !== "GET") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const reference = new URL(req.url).searchParams.get("reference") || "";
    if (!/^MSDN-guest-[A-Za-z0-9_-]{8,120}$/.test(reference)) return json({ message: "Référence invalide." }, 400);
    const db = getDatabase(_adminApp());
    const order = (await db.ref(`msdn/v3/guestOrders/${reference}`).get()).val();
    if (!order || order.status !== "paid") return json({ message: "Le paiement n'est pas confirmé." }, 403);
    const fileUrl = safeCloudinaryUrl(order.fileUrl);
    if (!fileUrl) return json({ message: "Le fichier PDF n'est pas disponible pour cette commande." }, 404);
    const upstream = await fetch(fileUrl, { signal: AbortSignal.timeout(20000), redirect: "follow" });
    if (upstream.url && safeCloudinaryUrl(upstream.url) !== upstream.url) return json({ message: "Le PDF est momentanément indisponible." }, 502);
    if (!upstream.ok || !upstream.body) return json({ message: "Le PDF est momentanément indisponible." }, 502);
    const headers = new Headers({ "content-type": "application/pdf", "content-disposition": `attachment; filename="${filename(order.title)}.pdf"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" });
    const length = upstream.headers.get("content-length"); if (length) headers.set("content-length", length);
    return new Response(upstream.body, { status: 200, headers });
  } catch (error) {
    console.error("guest-download", String(error?.message || error).slice(0, 160));
    return json({ message: "Téléchargement impossible pour le moment." }, 500);
  }
}
