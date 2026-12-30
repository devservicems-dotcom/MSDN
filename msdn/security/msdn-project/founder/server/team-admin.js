import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { randomBytes } from "node:crypto";
import { enforceTotp } from "./_totp.js";
import { validateCofounder, FOUNDER_UID, PERMISSIONS, permissionsMap, permissionsList } from "./_team.js";
import { rebuildPublicTeam } from './founder/public-team.mjs';

// Gestion des cofondateurs par le fondateur principal uniquement.
// - Le compte est créé dans Firebase Authentication : le mot de passe n'est jamais enregistré.
// - Le lien de définition du mot de passe est renvoyé une seule fois au fondateur, qui le transmet.
// - Les permissions sont stockées dans adminRoles/{uid}, écrit par le serveur seulement.

const DB_ROOT = "msdn/v3";

function json(d, s = 200) {
  return new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

async function audit(db, entry) {
  const k = db.ref(`${DB_ROOT}/adminLogs`).push().key;
  await db.ref(`${DB_ROOT}/adminLogs/${Date.now()}_${k}`).set({ ...entry, createdAt: Date.now() });
}

async function handlerCore(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "";
    const bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const caller = await getAuth(app).verifyIdToken(bearer, true);
    if (caller.uid !== FOUNDER_UID) return json({ ok: false, code: "FORBIDDEN", message: "Réservé au fondateur principal." }, 403);
    { const totp = await enforceTotp(getDatabase(app), caller.uid); if (totp) return totp; }
    const db = getDatabase(app);
    const body = await req.json().catch(() => ({}));
    const auth = getAuth(app);

    if (body.action === "create") {
      const existing = await db.ref(`${DB_ROOT}/adminRoles`).get();
      const v = validateCofounder({ name: body.name, email: body.email, permissions: body.permissions, password: body.password, founderUid: FOUNDER_UID, existingUids: Object.keys(existing.val() || {}) });
      if (!v.ok) return json({ ok: false, code: v.errors[0].code, message: v.errors.map((x) => x.message).join(" ") }, 422);
      try { await auth.getUserByEmail(v.email); return json({ ok: false, code: "EMAIL_EXISTS", message: "Un compte existe déjà avec cette adresse." }, 422); }
      catch (e) { if (e?.code !== "auth/user-not-found") throw e; }
      // Mot de passe aléatoire, jamais stocké ni renvoyé : seul le lien de définition compte.
      // Mot de passe choisi par le fondateur, sinon aléatoire. Il n'est ni stocké ni renvoyé.
      const tempPassword = body.password ? String(body.password) : randomBytes(18).toString("base64url");
      const user = await auth.createUser({ email: v.email, password: tempPassword, displayName: v.name, emailVerified: true, disabled: false });
      const now = Date.now();
      await db.ref().update({
        [`${DB_ROOT}/adminRoles/${user.uid}`]: { uid: user.uid, name: v.name, email: v.email, role: "cofondateur", permissions: permissionsMap(v.permissions), createdAt: now, createdBy: caller.uid },
        [`${DB_ROOT}/publicConfig/team/${user.uid}`]: { uid: user.uid, name: v.name, role: "Cofondateur", bio: "", photoUrl: "", order: now, published: false },
      });
      await audit(db, { actorUid: caller.uid, action: "team.create", targetUid: user.uid, permissions: v.permissions });
      const resetLink = await auth.generatePasswordResetLink(v.email);
      return json({ ok: true, uid: user.uid, resetLink, message: "Espace créé. Connexion : " + v.email + " avec le mot de passe que tu as saisi (il n'est pas enregistré)." });
    }

    if (body.action === "permissions") {
      const uid = String(body.uid || "");
      const role = (await db.ref(`${DB_ROOT}/adminRoles/${uid}`).get()).val();
      if (!role) return json({ ok: false, code: "NOT_FOUND", message: "Cofondateur introuvable." }, 404);
      const perms = [...new Set(Array.isArray(body.permissions) ? body.permissions : [])].filter((p) => PERMISSIONS[p]);
      if (!perms.length) return json({ ok: false, code: "PERMISSIONS", message: "Garde au moins une permission, ou désactive le compte." }, 422);
      await db.ref(`${DB_ROOT}/adminRoles/${uid}/permissions`).set(permissionsMap(perms));
      await audit(db, { actorUid: caller.uid, action: "team.permissions", targetUid: uid, before: permissionsList(role.permissions), after: perms });
      return json({ ok: true, message: "Permissions mises à jour." });
    }

    if (body.action === "disable") {
      const uid = String(body.uid || "");
      if (uid === FOUNDER_UID) return json({ ok: false, code: "FOUNDER", message: "Le fondateur principal ne peut pas être désactivé." }, 422);
      const role = (await db.ref(`${DB_ROOT}/adminRoles/${uid}`).get()).val();
      if (!role) return json({ ok: false, code: "NOT_FOUND", message: "Cofondateur introuvable." }, 404);
      await auth.updateUser(uid, { disabled: true });
      await db.ref().update({ [`${DB_ROOT}/adminRoles/${uid}`]: null, [`${DB_ROOT}/publicConfig/team/${uid}/published`]: false });
      await audit(db, { actorUid: caller.uid, action: "team.disable", targetUid: uid });
      return json({ ok: true, message: "Accès retiré et compte désactivé." });
    }

    return json({ ok: false, code: "ACTION_INVALID", message: "Action inconnue." }, 400);
  } catch (e) {
    console.error("team-admin:", String(e?.message || e).slice(0, 200));
    return json({ ok: false, code: "ERREUR_SERVEUR", message: "Opération impossible pour le moment." }, 500);
  }
}


export default async function handler(request) {
  const response = await handlerCore(request);
  if (request.method !== 'GET' && response.ok) {
    try { await rebuildPublicTeam(getDatabase(adminApp())); } catch (e) { console.warn('Synchronisation équipe publique', e?.message || e); }
  }
  return response;
}
