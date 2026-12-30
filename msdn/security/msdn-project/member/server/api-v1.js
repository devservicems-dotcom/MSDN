// API MSDN v1 — lecture seule. Routes : /api/v1/courses, /api/v1/tasks, /api/v1/me, /api/v1/subscription.
// Sécurité : GET uniquement ; cours publics filtrés ; tâches réservées aux Partenaires actifs ;
// données personnelles accessibles seulement avec jeton Firebase, et uniquement celles du membre connecté.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { isActivePartner } from "./_partner-access.js";

const DB_ROOT = "msdn/v3";
const json = (d, s = 200) => new Response(JSON.stringify(d), {
  status: s,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-api-version": "1" }
});
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
const asList = v => (v && typeof v === "object") ? Object.entries(v).map(([id, x]) => ({ id, ...(x || {}) })) : [];

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}

const COURSE_FIELDS = ["id", "title", "description", "category", "level", "durationMinutes", "imageUrl"];
const TASK_FIELDS = ["id", "title", "description", "reward", "channel", "audience", "startsAt", "endsAt"];

function isPublished(x) { return x.published !== false && x.status !== "draft" && x.status !== "suspended"; }
function isOpenTask(x, now) {
  if (x.status === "closed" || x.status === "suspended" || x.status === "expired") return false;
  if (x.endsAt && Number(x.endsAt) < now) return false;
  return true;
}

export default async function handler(req) {
  if (req.method !== "GET") return json({ message: "Méthode non autorisée. L’API v1 est en lecture seule." }, 405);
  const path = new URL(req.url).pathname.replace(/^\/api\/v1\/?/, "").replace(/\/+$/, "");
  try {
    const app = adminApp();
    const db = getDatabase(app);

    if (path === "courses") {
      const snap = await db.ref(`${DB_ROOT}/publicFormations`).get();
      const items = asList(snap.val()).filter(isPublished).map(x => pick(x, COURSE_FIELDS));
      return json({ data: items, count: items.length });
    }

    if (path === "tasks") {
      const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
      if (!bearer) return json({ message: "Authentification requise." }, 401);
      const user = await getAuth(app).verifyIdToken(bearer, true);
      const profileSnap = await db.ref(`${DB_ROOT}/users/${user.uid}`).get();
      if (!profileSnap.exists()) return json({ message: "Profil membre introuvable." }, 404);
      if (!isActivePartner(profileSnap.val() || {})) return json({ message: "Les tâches sont réservées à l’abonnement Partenaire actif." }, 403);
      const snap = await db.ref(`${DB_ROOT}/publicTasks`).get();
      const now = Date.now();
      const items = asList(snap.val()).filter(x => isPublished(x) && isOpenTask(x, now)).map(x => pick(x, TASK_FIELDS));
      return json({ data: items, count: items.length });
    }

    if (path === "me" || path === "subscription") {
      const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
      if (!bearer) return json({ message: "Authentification requise." }, 401);
      const user = await getAuth(app).verifyIdToken(bearer, true);
      const snap = await db.ref(`${DB_ROOT}/users/${user.uid}`).get();
      if (!snap.exists()) return json({ message: "Profil membre introuvable." }, 404);
      const p = snap.val() || {};
      if (p.banned === true) return json({ message: "Compte bloqué." }, 403);
      if (path === "subscription") {
        return json({ data: { planId: p.planId ?? null, planStatus: p.planStatus ?? "inactive" } });
      }
      return json({ data: { uid: user.uid, name: p.name ?? null, planId: p.planId ?? null, planStatus: p.planStatus ?? "inactive" } });
    }

    return json({ message: "Route inconnue." }, 404);
  } catch (e) {
    if (/Authentication|id-token|ID token|decoded/i.test(String(e?.message || e?.code || ""))) return json({ message: "Jeton invalide ou expiré." }, 401);
    return json({ message: "Service indisponible pour le moment." }, 500);
  }
}
