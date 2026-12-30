// Compteurs de travail par rubrique. Chaque utilisateur ne reçoit que les compteurs
// correspondant aux permissions de son propre espace Founder Center.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { FOUNDER_UID } from "./_team.js";
import { hasPermission } from "./founder/policy.mjs";
const ROOT = "msdn/v3";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
const obj = v => v && typeof v === "object" && !Array.isArray(v) ? v : {};
const status = v => String(v?.status || "").toLowerCase();
const countStatus = (map, states) => {
  let n = 0;
  for (const bucket of Object.values(obj(map))) for (const row of Object.values(obj(bucket))) if (states.includes(status(row))) n++;
  return n;
};
async function readBucket(db, name) {
  const [legacy, versioned] = await Promise.all([
    db.ref(name).limitToLast(250).get(),
    db.ref(`${ROOT}/${name}`).limitToLast(250).get()
  ]);
  return { ...obj(legacy.val()), ...obj(versioned.val()) };
}
export default async function handler(req) {
  if (req.method !== "GET") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const db = getDatabase(app);
    const access = user.uid === FOUNDER_UID ? { status: "active", role: "owner", permissions: ["*"] } : (await db.ref(`founderCenter/access/${user.uid}`).get()).val();
    if (!access || access.status !== "active") return json({ ok: false, code: "FORBIDDEN", message: "Accès Founder Center non autorisé." }, 403);
    const can = p => hasPermission(access, p);
    const routeCounts = {};
    const tasks = can("msdn.tasks.review") ? countStatus(await readBucket(db, "taskSubmissions"), ["pending", "submitted", "under_review"]) : 0;
    const payments = can("msdn.payments.read") ? countStatus(await readBucket(db, "paymentRequests"), ["pending", "submitted", "processing", "initiated", "under_review"]) + countStatus(await readBucket(db, "depositRequests"), ["pending", "submitted", "processing", "initiated", "under_review"]) : 0;
    const withdrawals = can("msdn.withdrawals.read") ? countStatus(await readBucket(db, "withdrawalRequests"), ["submitted", "pending", "pending_review", "under_review"]) : 0;
    const marketplace = can("msdn.marketplace.read") ? countStatus(await readBucket(db, "productRequests"), ["pending", "submitted", "under_review"]) + countStatus(await readBucket(db, "marketOrders"), ["pending", "submitted", "processing"]) : 0;
    if (can("msdn.opportunities.read")) {
      const snap = await db.ref(`${ROOT}/jobAdminInbox`).limitToLast(200).get();
      for (const candidates of Object.values(obj(snap.val()))) for (const c of Object.values(obj(candidates))) if (["pending", "submitted", "new", "review"].includes(status(c))) routeCounts["skill-to-job"] = (routeCounts["skill-to-job"] || 0) + 1;
    }
    let partnerApps = 0;
    if (can("msdn.community.read")) {
      const appsSnap = await db.ref(`${ROOT}/partnerApplications`).limitToLast(250).get();
      partnerApps = Object.values(obj(appsSnap.val())).filter(a => ["pending", "submitted", "under_review", "new"].includes(status(a))).length;
    }
    let pendingReviews = 0;
    if (can("msdn.community.read")) {
      const reviewsSnap = await db.ref(`${ROOT}/platformReviews`).limitToLast(300).get();
      pendingReviews = Object.values(obj(reviewsSnap.val())).filter(r => status(r) === "pending").length;
    }
    let support = 0;
    if (can("msdn.support.read")) {
      const [threadsSnap, readSnap, ticketMetaSnap] = await Promise.all([
        db.ref(`${ROOT}/supportThreads`).limitToLast(200).get(),
        db.ref(`founderCenter/supportRead/${user.uid}`).get(),
        db.ref(`${ROOT}/supportTicketMeta`).limitToLast(200).get()
      ]);
      const readMap = obj(readSnap.val());
      const ticketMeta = obj(ticketMetaSnap.val());
      for (const [memberUid, messages] of Object.entries(obj(threadsSnap.val()))) {
        // A closed/removed ticket is never a pending support item, even if old read markers remain.
        if (String(ticketMeta[memberUid]?.status || "").toLowerCase() === "closed") continue;
        const rows = Object.values(obj(messages)).filter(x => x && typeof x === "object").sort((a,b)=>(Number(a.at)||0)-(Number(b.at)||0));
        const latestMemberAt = rows.reduce((value, message) => message?.from === "member" ? Math.max(value, Number(message.at) || 0) : value, 0);
        const latestOtherStaffAt = rows.reduce((value, message) => message?.from === "support" && message?.fromUid !== user.uid ? Math.max(value, Number(message.at) || 0) : value, 0);
        if (Math.max(latestMemberAt, latestOtherStaffAt) > (Number(readMap[memberUid]) || 0)) support++;
      }
    }
    const notifsSnap = can("msdn.notifications.read") ? await db.ref(`${ROOT}/staffNotifications/${user.uid}`).limitToLast(200).get() : null;
    const notifications = notifsSnap ? Object.entries(obj(notifsSnap.val())).filter(([id, n]) => /^[A-Za-z0-9_-]{5,64}$/.test(id) && n && typeof n === "object" && !["support_message", "support_staff_reply", "support", "chat_message"].includes(String(n.type || n.kind || "").toLowerCase()) && n.deleted !== true && n.hidden !== true && n.visible !== false && n.read !== true).length : 0;
    let pendingCouriers = 0, deliveryDisputes = 0;
    if (user.uid === FOUNDER_UID) {
      const [couriersSnap, disputesSnap] = await Promise.all([
        db.ref(`${ROOT}/delivery/couriers`).limitToLast(300).get(),
        db.ref(`${ROOT}/delivery/disputes`).limitToLast(300).get()
      ]);
      pendingCouriers = Object.entries(obj(couriersSnap.val())).filter(([uid, row]) => String(row?.uid || uid) !== user.uid && status(row) === "pending").length;
      deliveryDisputes = Object.values(obj(disputesSnap.val())).filter(row => ["new", "in_review", "awaiting_evidence"].includes(status(row))).length;
    }
    let internalTasks = 0;
    if (can("tasks.read")) {
      const assignedSnap = await db.ref("founderCenter/workspace/tasks").limitToLast(300).get();
      internalTasks = Object.values(obj(assignedSnap.val())).filter(t => {
        const assignee = String(t?.assigneeUid || "");
        const state = String(t?.status || "").toLowerCase();
        return assignee === user.uid && !["termine", "terminé", "done", "completed", "archived"].includes(state);
      }).length;
    }
    if (tasks) routeCounts["tasks-review"] = tasks;
    if (payments) routeCounts["msdn-payments"] = payments;
    if (withdrawals) routeCounts.withdrawals = withdrawals;
    if (marketplace) routeCounts.marketplace = marketplace;
    if (partnerApps) routeCounts["partner-applications"] = partnerApps;
    if (pendingReviews) routeCounts["reviews-msdn"] = pendingReviews;
    if (support) routeCounts.inbox = (routeCounts.inbox || 0) + support;
    // Les alertes personnelles sont visibles dans « Messagerie & notifications ».
    // La page « Notifications & annonces » sert à publier vers les applications et ne reçoit pas de faux badge.
    if (notifications) routeCounts.inbox = (routeCounts.inbox || 0) + notifications;
    if (pendingCouriers + deliveryDisputes > 0) routeCounts["delivery-control"] = pendingCouriers + deliveryDisputes;
    // Les notifications informatives restent visibles dans leur rubrique, mais ne
    // gonflent pas le badge global des éléments nécessitant une action (ancien compteur 40).
    if (internalTasks) routeCounts.tasks = internalTasks;
    // Le total « À traiter » ne compte que les éléments qui demandent une action : une alerte
    // informative sur la même demande (retrait, preuve…) ne doit pas la compter une deuxième fois.
    const total = Object.entries(routeCounts).filter(([route]) => route !== "notifications-msdn").reduce((n, [, v]) => n + (Number(v) || 0), 0) - notifications;
    return json({ ok: true, total, routeCounts, tasks, payments, withdrawals, marketplace, support, notifications, pendingReviews, pendingCouriers, deliveryDisputes, internalTasks });
  } catch (e) {
    console.error("pending-counts:", String(e?.message || e).slice(0, 180));
    return json({ ok: false, message: "Compteurs indisponibles." }, 500);
  }
}
