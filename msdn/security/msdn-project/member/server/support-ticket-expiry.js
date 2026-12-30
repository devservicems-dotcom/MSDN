// Fermeture automatique des tickets de support inactifs depuis 48 h. Exécutée par la tâche planifiée du Worker Membres.
// Un ticket inactif est clôturé et son fil actif est supprimé pour les deux côtés après 48 h.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";

const DB_ROOT = "msdn/v3";
const WINDOW_MS = 48 * 60 * 60 * 1000;

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Firebase serveur non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

export async function closeExpiredSupportTickets(now = Date.now()) {
  const db = getDatabase(adminApp());
  const snap = await db.ref(`${DB_ROOT}/supportTicketMeta`).get();
  const cutoff = now - WINDOW_MS;
  const updates = {};
  for (const [uid, ticket] of Object.entries(snap.val() || {})) {
    if (!ticket || typeof ticket !== "object") continue;
    if (ticket.status === "closed") continue;
    if (Number(ticket.updatedAt) > 0 && Number(ticket.updatedAt) < cutoff) {
      updates[`${DB_ROOT}/supportTicketMeta/${uid}/status`] = "closed";
      updates[`${DB_ROOT}/supportTicketMeta/${uid}/closedAt`] = now;
      updates[`${DB_ROOT}/supportTicketMeta/${uid}/closedBy`] = "auto-48h";
      updates[`${DB_ROOT}/supportThreads/${uid}`] = null;
      updates[`${DB_ROOT}/supportClaims/${uid}`] = null;
    }
  }
  const count = Object.keys(updates).filter(path => path.endsWith("/closedBy")).length;
  if (count > 0) await db.ref().update(updates);
  return { closed: count };
}
