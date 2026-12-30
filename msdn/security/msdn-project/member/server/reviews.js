// Avis et commentaires de la page de présentation.
// Seuls de vrais comptes MSDN (e-mail vérifié) peuvent publier ; un avis par compte ;
// chaque avis est relu par l'équipe avant d'apparaître. Aucun avis n'est inventé.
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { memberAdminApp, notifyFounder } from "./_notify.js";

export const REVIEWS_ROOT = "msdn/v3/platformReviews";
const APPS = new Set(["MSDN", "Espace Membres", "MS CHOP", "MSDN Delivery", "MS Agent Studio", "MSDN Web Builder"]);
const json = (d, s = 200, extra = {}) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });

export function cleanReview(body) {
  const rating = Number(body?.rating);
  const text = String(body?.text || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").replace(/\s+/g, " ").trim();
  const app = APPS.has(String(body?.app)) ? String(body.app) : "MSDN";
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: "Choisis une note de 1 à 5 étoiles." };
  if (text.length < 10) return { error: "Ton commentaire doit faire au moins 10 caractères." };
  if (text.length > 500) return { error: "Ton commentaire est limité à 500 caractères." };
  if (/https?:\/\/|www\.|\b\d{8,}\b/i.test(text)) return { error: "Les liens et numéros de téléphone ne sont pas acceptés dans les avis." };
  return { rating, text, app };
}

// Prénom + initiale uniquement : on n'affiche jamais le nom complet ni l'e-mail.
export function publicName(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Membre MSDN";
  return parts[0].slice(0, 30) + (parts[1] ? ` ${parts[1][0].toUpperCase()}.` : "");
}

export function publicReviews(all) {
  const approved = Object.values(all || {}).filter((r) => r && r.status === "approved");
  const count = approved.length;
  const average = count ? Math.round((approved.reduce((s, r) => s + Number(r.rating || 0), 0) / count) * 10) / 10 : 0;
  const items = approved
    .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
    .slice(0, 24)
    .map((r) => ({ name: r.name, rating: r.rating, text: r.text, app: r.app, createdAt: r.createdAt, reply: r.reply || "" }));
  return { count, average, items };
}

export function createReviewsHandler(deps = {}) {
  const verify = deps.verifyIdToken || (async (token) => (await getAuth(memberAdminApp()).verifyIdToken(token, true)));
  const database = deps.getDb || (() => getDatabase(memberAdminApp()));
  const notifyTeam = deps.notifyFounder || notifyFounder;

  return async function handler(req) {
    try {
      if (req.method === "GET") {
        const all = (await database().ref(REVIEWS_ROOT).get()).val() || {};
        return json({ ok: true, ...publicReviews(all) }, 200, { "cache-control": "public, max-age=300" });
      }
      if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
      const header = req.headers.get("authorization") || "";
      const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
      if (!token) return json({ ok: false, message: "Connecte-toi à ton compte MSDN pour donner ton avis." }, 401);
      let user;
      try { user = await verify(token); }
      catch { return json({ ok: false, message: "Session expirée. Reconnecte-toi." }, 401); }
      if (user.email_verified !== true) return json({ ok: false, message: "Vérifie ton adresse e-mail avant de publier un avis." }, 403);

      const review = cleanReview(await req.json().catch(() => null));
      if (review.error) return json({ ok: false, message: review.error }, 400);
      const db = database();
      const profile = (await db.ref(`msdn/v3/users/${user.uid}`).get()).val() || {};
      if (profile.banned === true) return json({ ok: false, message: "Ce compte ne peut pas publier d’avis." }, 403);
      await db.ref(`${REVIEWS_ROOT}/${user.uid}`).set({
        ...review,
        name: publicName(profile.name || user.name),
        status: "pending",
        createdAt: Date.now(),
      });
      await notifyTeam(db, { title: "Nouvel avis à relire", message: `${publicName(profile.name || user.name)} a laissé un avis ${review.rating}/5 (${review.app}).`, url: "/fondateur/" }).catch(() => {});
      return json({ ok: true, message: "Merci ! Ton avis sera visible après relecture par l’équipe." });
    } catch (error) {
      console.error("reviews", String(error?.message || error).slice(0, 120));
      return json({ ok: false, message: "Les avis sont momentanément indisponibles." }, 503);
    }
  };
}

export default createReviewsHandler();
