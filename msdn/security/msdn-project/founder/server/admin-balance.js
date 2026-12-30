// Ajustement manuel du solde d'un membre — RÉSERVÉ au fondateur principal, avec double authentification si activée.
// Chaque modification est journalisée (ancienne valeur, nouvelle valeur, motif). Le solde ne peut pas passer sous les retraits réservés.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { FOUNDER_UID } from "./_team.js";
import { enforceTotp } from "./_totp.js";
import { walletTotals } from "./_wallet-balance.js";

const DB_ROOT = "msdn/v3";
const UID_RE = /^[A-Za-z0-9_-]{5,128}$/;
const FIELDS = ["balance", "taskBalance", "lockedBalance"];
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
const nonNeg = v => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : 0; };

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const founderUid = FOUNDER_UID;
    if (!founderUid || user.uid !== founderUid) return json({ ok: false, code: "FORBIDDEN", message: "Action réservée au fondateur principal." }, 403);
    const db = getDatabase(app);
    const totp = await enforceTotp(db, user.uid);
    if (totp) return totp;

    const body = await req.json().catch(() => ({}));
    const uid = String(body.uid || "").trim();
    const field = String(body.field || "");
    const mode = body.mode === "add" ? "add" : "set";
    const reason = String(body.reason || "").trim();
    const amount = Number(body.amount);
    if (!UID_RE.test(uid)) return json({ ok: false, message: "Identifiant membre invalide." }, 400);
    if (!FIELDS.includes(field)) return json({ ok: false, message: "Solde inconnu." }, 400);
    if (reason.length < 5 || reason.length > 200) return json({ ok: false, message: "Indique un motif (5 à 200 caractères)." }, 400);
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1e12) return json({ ok: false, message: "Montant invalide (entier positif)." }, 400);

    const profileRef = db.ref(`${DB_ROOT}/users/${uid}`);
    const before = (await profileRef.get()).val();
    if (!before || typeof before !== "object") return json({ ok: false, message: "Membre introuvable." }, 404);

    let oldValue = 0, newValue = 0, blocked = false;
    const result = await profileRef.transaction(current => {
      if (!current || typeof current !== "object") { blocked = true; return undefined; }
      oldValue = nonNeg(current[field]);
      newValue = mode === "set" ? amount : oldValue + amount;
      const next = { ...current, [field]: newValue };
      const totals = walletTotals(next);
      if (totals.total < totals.reserved) { blocked = true; return undefined; }
      return next;
    });
    if (blocked || !result.committed) return json({ ok: false, message: "Modification refusée : le solde ne peut pas passer sous les retraits en cours." }, 409);

    await db.ref(`${DB_ROOT}/adminAudit`).push({
      type: "balance_adjust", uid, field, mode, oldValue, newValue, amount, reason: reason.slice(0, 200), by: user.uid, at: Date.now()
    });
    const { notifyMember } = await import("./_notify.js");
    const label = field === "taskBalance" ? "solde des tâches" : field === "lockedBalance" ? "solde bloqué (non retirable)" : "solde principal";
    await notifyMember(db, uid, { title: "Ton solde a été mis à jour", message: `Ton ${label} est passé de ${oldValue} à ${newValue} FCFA. Motif : ${reason.slice(0, 160)}` });
    return json({ ok: true, uid, field, oldValue, newValue });
  } catch (e) {
    return json({ ok: false, message: "Modification impossible pour le moment." }, 500);
  }
}
