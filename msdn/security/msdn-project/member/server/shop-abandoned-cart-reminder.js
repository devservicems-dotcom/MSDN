// Relance e-mail des paniers MS CHOP : uniquement après consentement explicite et 30 min d'inactivité.
import { getApps, initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { sendWithMemberGmail } from "./_gmail-sender.js";

const ROOT = "msdn/v3/shop";
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "");
  const databaseURL = String(process.env.FIREBASE_DATABASE_URL || "");
  if (!raw || !databaseURL) throw new Error("Firebase serveur non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}

function orderAlreadyPaid(orders, ids, updatedAt) {
  if (!orders || typeof orders !== "object") return false;
  for (const order of Object.values(orders)) {
    if (!order || typeof order !== "object" || !["paid", "delivered", "shipped", "preparing", "in_transit"].includes(String(order.status))) continue;
    if (Number(order.paidAt || order.createdAt || 0) < updatedAt) continue;
    const bought = new Set((Array.isArray(order.items) ? order.items : []).map((item) => String(item?.productId || "")));
    if (ids.some((id) => bought.has(id))) return true;
  }
  return false;
}

export async function runShopAbandonedCartReminders(now = Date.now()) {
  const app = adminApp();
  const db = getDatabase(app);
  const snapshot = await db.ref(`${ROOT}/cartReminders`).get();
  const records = snapshot.val();
  if (!records || typeof records !== "object") return { scanned: 0, sent: 0, cancelled: 0, failed: 0 };
  let scanned = 0, sent = 0, cancelled = 0, failed = 0;

  for (const [uid, reminder] of Object.entries(records)) {
    if (!reminder || typeof reminder !== "object") continue;
    scanned += 1;
    if (reminder.status !== "pending" || reminder.consent !== true || Number(reminder.dueAt || 0) > now) continue;
    const items = Array.isArray(reminder.items) ? reminder.items : [];
    const ids = [...new Set(items.map((item) => String(item?.productId || "")).filter((id) => /^[A-Za-z0-9_-]{1,128}$/.test(id)))];
    const email = String(reminder.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || ids.length === 0) {
      await db.ref(`${ROOT}/cartReminders/${uid}`).update({ status: "cancelled", cancelledAt: now, cancelReason: "invalid_record" });
      cancelled += 1;
      continue;
    }

    try {
      const [identity, orders] = await Promise.all([
        getAuth(app).getUser(uid),
        db.ref(`${ROOT}/buyerOrders/${uid}`).get(),
      ]);
      if (identity.disabled || identity.emailVerified !== true || String(identity.email || "").toLowerCase() !== email) {
        await db.ref(`${ROOT}/cartReminders/${uid}`).update({ status: "cancelled", cancelledAt: now, cancelReason: "account_changed" });
        cancelled += 1;
        continue;
      }
      if (orderAlreadyPaid(orders.val(), ids, Number(reminder.updatedAt || 0))) {
        await db.ref(`${ROOT}/cartReminders/${uid}`).update({ status: "completed", completedAt: now, completedReason: "cart_purchased" });
        cancelled += 1;
        continue;
      }

      const productRows = await Promise.all(ids.map(async (id) => {
        const item = (await db.ref(`${ROOT}/products/${id}`).get()).val();
        if (!item || item.active === false || item.status === "removed") return null;
        return { id, title: String(item.title || item.name || "Article MS CHOP").slice(0, 120), quantity: Math.max(1, Math.min(99, Number(items.find((x) => String(x?.productId) === id)?.quantity || 1))) };
      }));
      const products = productRows.filter(Boolean);
      if (products.length === 0) {
        await db.ref(`${ROOT}/cartReminders/${uid}`).update({ status: "cancelled", cancelledAt: now, cancelReason: "products_unavailable" });
        cancelled += 1;
        continue;
      }
      const list = products.map((p) => `<li>${p.quantity} × ${esc(p.title)}</li>`).join("");
      const link = "https://msdigitalnetwork.site/shop/?vue=panier";
      const html = `<div style="font-family:Arial,sans-serif;color:#14213d;max-width:560px;margin:auto"><h2>Votre panier MS CHOP vous attend</h2><p>Vous avez demandé à recevoir un seul rappel si votre panier reste sans achat. Voici les articles encore disponibles au dernier contrôle :</p><ul>${list}</ul><p><a href="${link}" style="display:inline-block;background:#1764e8;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none">Reprendre mon panier</a></p><p style="font-size:12px;color:#64748b">Ce rappel a été envoyé uniquement parce que vous avez accepté les rappels de panier. Pour ne plus en recevoir, désactivez cette option dans votre panier MS CHOP ou contactez support@msdigitalnetwork.site.</p></div>`;
      const text = `Votre panier MS CHOP vous attend.\n${products.map((p) => `${p.quantity} × ${p.title}`).join("\n")}\nReprendre : ${link}\nCe rappel unique a été envoyé avec votre accord. Pour le désactiver, retirez l'option de rappel dans votre panier ou contactez support@msdigitalnetwork.site.`;
      await sendWithMemberGmail({ db, to: email, subject: "Votre panier MS CHOP vous attend", html, text, role: "noreply", unsubscribe: true });
      await db.ref(`${ROOT}/cartReminders/${uid}`).update({ status: "sent", sentAt: now, attempts: Number(reminder.attempts || 0) + 1 });
      sent += 1;
    } catch (error) {
      const attempts = Number(reminder.attempts || 0) + 1;
      const status = attempts >= 3 ? "failed" : "pending";
      await db.ref(`${ROOT}/cartReminders/${uid}`).update({ status, attempts, dueAt: now + 60 * 60 * 1000, lastAttemptAt: now, lastError: String(error?.code || error?.name || "send_failed").slice(0, 60) });
      failed += 1;
    }
  }
  return { scanned, sent, cancelled, failed };
}
