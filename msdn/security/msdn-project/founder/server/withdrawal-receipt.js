// Reçus PDF des retraits approuvés ou payés.
// GET ?uid=&id=  → PDF (le membre peut télécharger le sien ; le fondateur principal peut tous les télécharger).
// GET ?list=1    → liste des retraits approuvés/payés (fondateur principal ou cofondateur autorisé).
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { FOUNDER_UID } from "./_team.js";
import { hasPermission } from "./founder/policy.mjs";
import { buildPdf, receiptLogo } from "./_pdf.js";

const DB_ROOT = "msdn/v3";
const ID_RE = /^[A-Za-z0-9_-]{5,128}$/;
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
const money = (n) => `${Math.round(Number(n) || 0).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ")} FCFA`;
const dt = (t) => (t ? new Date(Number(t)).toLocaleString("fr-FR", { timeZone: "Africa/Niamey" }) : "—");
const STATUS_LABEL = { approved: "Approuvé", paid: "Payé", submitted: "Soumis", under_review: "En examen", rejected: "Refusé", cancelled: "Annulé", pending: "En attente" };
const isReceiptable = (s) => ["approved", "paid"].includes(String(s || "").toLowerCase());

export default async function handler(req) {
  if (req.method !== "GET" && req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const founderUid = FOUNDER_UID;
    const isFounder = !!founderUid && user.uid === founderUid;
    const db = getDatabase(app);
    if (req.method === "POST") {
      if (!isFounder) return json({ ok: false, message: "Seul le Fondateur principal peut retirer un reçu de sa liste." }, 403);
      const body = await req.json().catch(() => ({}));
      if (body.action !== "hide" || !ID_RE.test(String(body.uid || "")) || !ID_RE.test(String(body.id || ""))) return json({ ok: false, message: "Demande de suppression invalide." }, 422);
      const receiptRef = db.ref(`${DB_ROOT}/withdrawalRequests/${body.uid}/${body.id}`);
      const receiptSnap = await receiptRef.get();
      if (!receiptSnap.exists()) return json({ ok: false, message: "Reçu introuvable." }, 404);
      await receiptRef.update({ receiptHidden: true, receiptHiddenAt: Date.now(), receiptHiddenBy: user.uid });
      const auditRef = db.ref("founderCenter/audit").push();
      await auditRef.set({ uid: user.uid, action: "receipt.hide", targetType: "withdrawal_receipt", targetId: String(body.id), details: { memberUid: String(body.uid) }, createdAt: Date.now() });
      return json({ ok: true, message: "Reçu retiré de la liste. L’historique financier est conservé." });
    }
    const access = isFounder ? { status: "active", role: "owner", permissions: ["*"] } : (await db.ref(`founderCenter/access/${user.uid}`).get()).val();
    const canReadWithdrawals = isFounder || !!(access && access.status === "active" && hasPermission(access, "msdn.withdrawals.read"));
    const url = new URL(req.url);

    if (url.searchParams.get("list") === "1") {
      if (!canReadWithdrawals) return json({ ok: false, code: "FORBIDDEN", message: "La permission de lecture des retraits n’est pas attribuée à ce compte." }, 403);
      const snap = await db.ref(`${DB_ROOT}/withdrawalRequests`).get();
      const items = [];
      for (const [uid, byId] of Object.entries(snap.val() || {})) {
        for (const [id, r] of Object.entries(byId || {})) {
          if (!r || typeof r !== "object" || r.receiptHidden === true || !isReceiptable(r.status)) continue;
          items.push({ uid, id, name: String(r.name || "Membre").slice(0, 80), amount: Number(r.amount) || 0, net: Number(r.net) || 0, status: String(r.status), reviewedAt: Number(r.reviewedAt) || 0, email: String(r.email || "").slice(0, 120) });
        }
      }
      items.sort((a, b) => b.reviewedAt - a.reviewedAt);
      return json({ ok: true, items: items.slice(0, 300) });
    }

    const uid = String(url.searchParams.get("uid") || "");
    const id = String(url.searchParams.get("id") || "");
    if (!ID_RE.test(id) || !ID_RE.test(uid)) return json({ ok: false, message: "Reçu introuvable." }, 400);
    if (!isFounder && uid !== user.uid && !canReadWithdrawals) return json({ ok: false, message: "Reçu introuvable." }, 404);
    const snap = await db.ref(`${DB_ROOT}/withdrawalRequests/${uid}/${id}`).get();
    const r = snap.val();
    if (!r || typeof r !== "object") return json({ ok: false, message: "Reçu introuvable." }, 404);
    if (!isReceiptable(r.status)) return json({ ok: false, message: "Le reçu est disponible après approbation du retrait." }, 409);

    const amount = Number(r.amount) || 0, fee = Number(r.fee) || 0, net = Number(r.net) || amount - fee;
    const lines = [
      { text: "REÇU DE RETRAIT", size: 18, bold: true },
      { text: `Référence : ${id}`, size: 10, gap: 6 },
      { text: "", rule: true },
      { text: "Membre", size: 12, bold: true, gap: 10 },
      { text: `Nom : ${String(r.name || "—").slice(0, 80)}` },
      { text: `Identifiant : ${uid}`, size: 9 },
      { text: `E-mail : ${String(r.email || "—").slice(0, 120)}` },
      { text: "Retrait", size: 12, bold: true, gap: 10 },
      { text: `Montant demandé : ${money(amount)}` },
      { text: `Frais de retrait : ${money(fee)}` },
      { text: `Montant net à verser : ${money(net)}`, bold: true },
      { text: `Moyen : ${String(r.method || "—").slice(0, 40)}` },
      { text: `Destinataire : ${String(r.recipient || "—").slice(0, 50)}` },
      { text: "Suivi", size: 12, bold: true, gap: 10 },
      { text: `Statut : ${STATUS_LABEL[String(r.status).toLowerCase()] || r.status}` },
      { text: `Demande déposée le : ${dt(r.createdAt)}` },
      { text: `Validé le : ${dt(r.reviewedAt)}` },
      { text: `Référence de versement : ${String(r.payoutReference || "—").slice(0, 120)}` },
      { text: "", rule: true, gap: 14 },
      { text: "Document généré automatiquement par MS Digital Network. Il ne remplace pas le justificatif du prestataire de paiement.", size: 8 },
    ];
    const pdf = await buildPdf(lines, { image: await receiptLogo(), brand: "MS DIGITAL NETWORK", sub: "Founder Center  ·  Reçu de retrait officiel" });
    return new Response(pdf, { status: 200, headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="recu-retrait-${id}.pdf"`, "cache-control": "no-store" } });
  } catch (e) {
    return json({ ok: false, message: "Reçu indisponible pour le moment." }, 500);
  }
}
