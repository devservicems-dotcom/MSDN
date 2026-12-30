import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { randomCode, pseudonymFromName } from "./_memberCode.js";
import { hitRateLimit } from "./_ratelimit.js";

// Attribue un code membre à 6 chiffres à l'utilisateur connecté (une seule fois).
// Unicité garantie par une transaction sur memberCodes/{code} (création seulement si vide).

const DB_ROOT = "msdn/v3";
const MAX_TRIES = 30;

function json(d, s = 200) {
  return new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

// Réserve un code libre pour ce uid. Renvoie le code, ou lève une erreur si aucun code n'est libre.
export async function claimMemberCode(db, uid, rng = Math.random) {
  const existing = (await db.ref(`${DB_ROOT}/users/${uid}/memberCode`).get()).val();
  if (existing) return String(existing);
  for (let i = 0; i < MAX_TRIES; i++) {
    const code = randomCode(rng);
    const nm = (await db.ref(`${DB_ROOT}/users/${uid}/name`).get()).val() || "";
    const r = await db.ref(`${DB_ROOT}/memberCodes/${code}`).transaction((cur) => (cur === null ? { uid, name: pseudonymFromName(nm), createdAt: Date.now() } : undefined));
    if (r.committed) {
      await db.ref(`${DB_ROOT}/users/${uid}/memberCode`).set(code);
      return code;
    }
    if (r.snapshot.val()?.uid === uid) {
      await db.ref(`${DB_ROOT}/users/${uid}/memberCode`).set(code);
      return code;
    }
  }
  throw Object.assign(new Error("Aucun code libre"), { code: "CODE_EXHAUSTED" });
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const h = req.headers.get("authorization") || "";
    const bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const app = getApps()[0] || initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "{}")), databaseURL: process.env.FIREBASE_DATABASE_URL });
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const db = getDatabase(app);
    const rl = await hitRateLimit(db, "memberCode", user.uid, { limit: 20, windowMs: 60000 });
    if (!rl.allowed) return json({ ok: false, code: "RATE_LIMIT", message: "Trop de tentatives. Réessaie dans une minute." }, 429);
    const existingCode = (await db.ref(`${DB_ROOT}/users/${user.uid}/memberCode`).get()).val();
    const code = await claimMemberCode(db, user.uid);
    if (!existingCode) {
      await (await import('./_notify.js')).notifyMember(db, user.uid, {
        title: 'Votre code membre MSDN est prêt',
        message: 'Votre code membre vient d’être attribué. Vous pouvez le retrouver dans votre profil.',
        url: '/utilisateur/', eventId: `member-code:${code}`,
      }).catch(() => {});
    }
    return json({ ok: true, code });
  } catch (e) {
    return json({ ok: false, code: "ERREUR_SERVEUR", message: "Code membre indisponible pour le moment. Réessaie plus tard." }, 500);
  }
}
