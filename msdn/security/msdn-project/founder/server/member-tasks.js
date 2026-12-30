// Tâches des membres : création, publication et suppression depuis l'espace Fondateur (fondateur principal uniquement).
// Écrit aux chemins lus par l'espace Membres (publicTasks) et par le contrôle des preuves (publicConfig/tasks).
// Une tâche publiée prévient tous les membres dans leurs notifications.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { FOUNDER_UID } from "./_team.js";
import { notifyMember } from "./_notify.js";
const DB_ROOT = "msdn/v3";
const ID_RE = /^[A-Za-z0-9_-]{6,80}$/;
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
const int = (v, min, max) => { const n = Number(v); return Number.isSafeInteger(n) && n >= min && n <= max ? n : null; };
const txt = (v, max) => String(v ?? "").trim().slice(0, max);
const fmtFcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ")} FCFA`;

function cleanTask(body, id, now) {
  const title = txt(body.title, 120);
  if (title.length < 3) return { error: "Le titre doit faire au moins 3 caractères." };
  const reward = int(body.reward, 0, 100000000);
  if (reward === null) return { error: "Récompense invalide (nombre entier en FCFA)." };
  const audience = ["all", "starter", "vip"].includes(String(body.audience || "all")) ? String(body.audience || "all") : null;
  if (!audience) return { error: "Public invalide." };
  const status = body.status === "draft" ? "draft" : "published";
  const channel = ["", "whatsapp", "tiktok"].includes(String(body.channel || "")) ? String(body.channel || "") : "";
  const mediaUrl = /^https:\/\/[^\s]+$/.test(String(body.mediaUrl || "")) ? txt(body.mediaUrl, 500) : "";
  const startsAt = body.startsAt ? Date.parse(String(body.startsAt)) : 0;
  const endsAt = body.endsAt ? Date.parse(String(body.endsAt)) : 0;
  if (body.startsAt && !Number.isFinite(startsAt)) return { error: "Date de début invalide." };
  if (body.endsAt && !Number.isFinite(endsAt)) return { error: "Date de fin invalide." };
  if (startsAt && endsAt && endsAt < startsAt) return { error: "La date de fin doit être après le début." };
  const perView = body.perView ? int(body.perView, 0, 100000) : 0;
  if (perView === null) return { error: "Gain par vue invalide." };
  const goal = body.goal ? int(body.goal, 0, 1000000) : 0;
  if (goal === null) return { error: "Objectif invalide." };
  const task = {
    id, title, description: txt(body.instructions, 2000), instructions: txt(body.instructions, 2000),
    reward, audience, status, active: status === "published", category: txt(body.category, 40),
    channel, mediaUrl, image: mediaUrl, startsAt: startsAt || 0, endsAt: endsAt || 0, perView: perView || 0, goal: goal || 0,
    updatedAt: now,
  };
  return { task };
}

export default async function handler(req) {
  if (req.method !== "GET" && req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.uid !== FOUNDER_UID) return json({ ok: false, code: "FORBIDDEN", message: "Action réservée au fondateur principal." }, 403);
    const db = getDatabase(app);

    if (req.method === "GET") {
      const snap = await db.ref(`${DB_ROOT}/publicTasks`).limitToLast(300).get();
      const tasks = Object.entries(snap.val() || {})
        .filter(([id, t]) => ID_RE.test(id) && t && typeof t === "object")
        .map(([id, t]) => ({ id, title: String(t.title || ""), reward: Number(t.reward) || 0, audience: String(t.audience || "all"), status: String(t.status || "published"), active: t.active !== false, startsAt: Number(t.startsAt) || 0, endsAt: Number(t.endsAt) || 0, updatedAt: Number(t.updatedAt) || 0 }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return json({ ok: true, tasks });
    }

    const body = await req.json().catch(() => ({}));
    const now = Date.now();
    if (body.action === "delete") {
      const id = String(body.id || "");
      if (!ID_RE.test(id)) return json({ ok: false, message: "Tâche invalide." }, 400);
      await db.ref().update({ [`${DB_ROOT}/publicTasks/${id}`]: null, [`${DB_ROOT}/publicConfig/tasks/${id}`]: null });
      return json({ ok: true });
    }
    if (body.action !== "save") return json({ ok: false, message: "Action inconnue." }, 400);

    const isNew = !body.id;
    const id = isNew ? db.ref(`${DB_ROOT}/publicTasks`).push().key : String(body.id);
    if (!ID_RE.test(id)) return json({ ok: false, message: "Tâche invalide." }, 400);
    const { task, error } = cleanTask(body, id, now);
    if (error) return json({ ok: false, message: error }, 400);
    if (isNew) { task.createdAt = now; task.createdBy = user.uid; }
    else {
      const old = (await db.ref(`${DB_ROOT}/publicTasks/${id}`).get()).val();
      if (!old) return json({ ok: false, message: "Tâche introuvable." }, 404);
      task.createdAt = Number(old.createdAt) || now;
      task.createdBy = old.createdBy || user.uid;
    }
    await db.ref().update({ [`${DB_ROOT}/publicTasks/${id}`]: task, [`${DB_ROOT}/publicConfig/tasks/${id}`]: task });

    // Publication : prévenir les membres (liste limitée pour rester rapide).
    let informed = 0;
    if (task.status === "published" && isNew) {
      const users = (await db.ref(`${DB_ROOT}/users`).limitToLast(500).get()).val() || {};
      for (const uid of Object.keys(users)) {
        if (!/^[A-Za-z0-9_-]{5,128}$/.test(uid)) continue;
        await notifyMember(db, uid, { title: "Nouvelle tâche disponible", message: `${task.title} · récompense ${fmtFcfa(task.reward)}.`, email: false }).catch(() => {});
        informed++;
      }
    }
    return json({ ok: true, id, informed });
  } catch (e) {
    return json({ ok: false, message: "Tâche indisponible pour le moment." }, 500);
  }
}
