import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { randomBytes } from "node:crypto";
import { enforceTotp } from "./_totp.js";
import { FOUNDER_UID, PERMISSIONS, ROLE_PRESETS, presetPermissions, permissionsMap, permissionsList } from "./_team.js";
import { validateUsername, validatePassword, hashPassword, verifyPassword } from "./_password.js";
import { hitRateLimit } from "./_ratelimit.js";
import { rebuildPublicTeam } from './founder/public-team.mjs';

// Comptes cofondateurs : identifiant + mot de passe, sans e-mail ni UID à saisir.
// - Le mot de passe est haché (scrypt) ; il n'est jamais enregistré ni renvoyé.
// - Connexion : le serveur vérifie le mot de passe et renvoie un jeton de session Firebase.
// - Limitation : 5 tentatives par identifiant toutes les 15 minutes.

const DB_ROOT = "msdn/v3";
const GENERIC_LOGIN_ERROR = "Identifiant ou mot de passe incorrect.";

async function findAccountLocation(db, username) {
  const paths = [`${DB_ROOT}/cofounderAccounts/${username}`, `cofounderAccounts/${username}`];
  for (const path of paths) {
    const value = (await db.ref(path).get()).val();
    if (value) return { value, path, root: path.startsWith(`${DB_ROOT}/`) ? DB_ROOT : '' };
  }
  return { value: null, path: `${DB_ROOT}/cofounderAccounts/${username}`, root: DB_ROOT };
}
function cofounderAccountActive(account) {
  if (!account || typeof account !== 'object') return false;
  const status = String(account.status || '').toLowerCase();
  if (account.active === false || account.enabled === false || ['disabled', 'suspended', 'removed'].includes(status)) return false;
  return account.active === true || account.enabled === true || ['active', 'approved'].includes(status);
}
async function findRoleLocations(db, uid) {
  const paths = [`${DB_ROOT}/adminRoles/${uid}`, `adminRoles/${uid}`];
  const found = [];
  for (const path of paths) {
    const value = (await db.ref(path).get()).val();
    if (value) found.push({ value, path });
  }
  return found;
}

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
async function requireFounder(app, req) {
  const h = req.headers.get("authorization") || "";
  const bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!bearer) return null;
  const u = await getAuth(app).verifyIdToken(bearer, true);
  if (u.uid !== FOUNDER_UID) return null;
  const totp = await enforceTotp(getDatabase(app), u.uid); if (totp) throw Object.assign(new Error("TOTP"), { totpResponse: totp });
  return u;
}

async function handlerCore(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const db = getDatabase(app);
    const body = await req.json().catch(() => ({}));

    if (body.action === "login") {
      const uv = validateUsername(body.username);
      if (!uv.ok) return json({ ok: false, code: "LOGIN", message: GENERIC_LOGIN_ERROR }, 401);
      const rl = await hitRateLimit(db, "cofounderLogin", uv.username, { limit: 5, windowMs: 900000 });
      if (!rl.allowed) return json({ ok: false, code: "RATE_LIMIT", message: "Trop de tentatives. Réessaie dans 15 minutes." }, 429);
      const located = await findAccountLocation(db, uv.username);
      const acc = located.value;
      const accountActive = cofounderAccountActive(acc);
      const storedHash = acc?.hash || acc?.passwordHash || acc?.secretHash || '';
      const okPw = accountActive && verifyPassword(body.password, storedHash);
      if (!okPw) return json({ ok: false, code: "LOGIN", message: GENERIC_LOGIN_ERROR }, 401);
      const [roles, accessSnap] = await Promise.all([
        findRoleLocations(db, acc.uid),
        db.ref(`founderCenter/access/${acc.uid}`).get()
      ]);
      const currentAccess = accessSnap.val();
      const roleDisabled = roles.some(({value}) => ['disabled','suspended','removed'].includes(String(value.status || '').toLowerCase()));
      const hasLegacyPermissions = roles.some(({value}) => permissionsList(value.permissions).length > 0);
      const hasFounderPermissions = currentAccess?.status === 'active' && Array.isArray(currentAccess.permissions) && currentAccess.permissions.length > 0;
      // Une permission granulaire du nouveau portail peut ne pas exister dans
      // l'ancien schéma adminRoles. L'accès actif du portail devient alors
      // la seconde source d'autorisation, sans contourner les suspensions.
      if (roleDisabled || roles.some(({value}) => { const status = String(value.status || '').toLowerCase(); return status && !['active','approved','enabled'].includes(status); }) || (!hasLegacyPermissions && !hasFounderPermissions) || (currentAccess && currentAccess.status !== 'active')) return json({ ok: false, code: "LOGIN", message: GENERIC_LOGIN_ERROR }, 401);
      const token = await getAuth(app).createCustomToken(acc.uid, { cofounder: true, legacyCofounder: true, legacyUsername: uv.username });
      await db.ref(`${located.path}/lastLoginAt`).set(Date.now());
      return json({ ok: true, token });
    }

    const founder = await requireFounder(app, req);
    if (!founder) return json({ ok: false, code: "FORBIDDEN", message: "Réservé au fondateur principal." }, 403);

    if (body.action === "create") {
      const name = String(body.name || "").trim();
      if (name.length < 3 || name.length > 80) return json({ ok: false, code: "NAME", message: "Nom : entre 3 et 80 caractères." }, 422);
      const uv = validateUsername(body.username);
      if (!uv.ok) return json({ ok: false, code: uv.code, message: uv.message }, 422);
      const pv = validatePassword(body.password, uv.username);
      if (!pv.ok) return json({ ok: false, code: pv.code, message: pv.message }, 422);
      if (body.role && !ROLE_PRESETS[body.role]) return json({ ok: false, code: "ROLE", message: "Rôle inconnu." }, 422);
      const chosen = [...(Array.isArray(body.permissions) ? body.permissions : []), ...presetPermissions(body.role)];
      if (chosen.some((p) => !PERMISSIONS[p])) return json({ ok: false, code: "PERMISSION_UNKNOWN", message: "Permission inconnue." }, 422);
      const perms = permissionsMap(chosen);
      if (!Object.keys(perms).length) return json({ ok: false, code: "PERMISSIONS", message: "Choisis un rôle ou coche au moins une permission." }, 422);
      const priorLocation = await findAccountLocation(db, uv.username);
      const prior = priorLocation.value;
      if (prior && cofounderAccountActive(prior)) return json({ ok: false, code: "USERNAME_TAKEN", message: "Cet identifiant est déjà utilisé." }, 422);
      // Compte précédemment désactivé : on le réactive avec le même identifiant interne.
      const uid = prior?.uid || "cof_" + randomBytes(12).toString("hex");
      const now = Date.now();
      await db.ref().update({
        [`${DB_ROOT}/cofounderAccounts/${uv.username}`]: { uid, name, username: uv.username, hash: hashPassword(body.password), active: true, createdAt: now, createdBy: founder.uid },
        [`${DB_ROOT}/adminRoles/${uid}`]: { uid, name, username: uv.username, role: body.role || "personnalise", permissions: perms, createdAt: now, createdBy: founder.uid },
        [`${DB_ROOT}/publicConfig/team/${uid}`]: { uid, name, role: "Cofondateur", bio: "", photoUrl: "", order: now, published: false },
      });
      await audit(db, { actorUid: founder.uid, action: "cofounder.create", targetUid: uid, username: uv.username, permissions: Object.keys(perms) });
      return json({ ok: true, uid, message: "Compte créé. Donne l'identifiant et le mot de passe au cofondateur : le mot de passe ne sera plus affiché." });
    }

    if (body.action === "resetPassword") {
      const uv = validateUsername(body.username);
      if (!uv.ok) return json({ ok: false, code: "USERNAME", message: "Identifiant invalide." }, 422);
      const located = await findAccountLocation(db, uv.username);
      const acc = located.value;
      if (!acc || !cofounderAccountActive(acc)) return json({ ok: false, code: "NOT_FOUND", message: "Cofondateur introuvable ou désactivé." }, 404);
      const pv = validatePassword(body.password, uv.username);
      if (!pv.ok) return json({ ok: false, code: pv.code, message: pv.message }, 422);
      await db.ref(located.path).update({ hash: hashPassword(body.password), passwordChangedAt: Date.now() });
      await db.ref(`${DB_ROOT}/rateLimits/cofounderLogin/${uv.username}`).set(null);
      await audit(db, { actorUid: founder.uid, action: "cofounder.resetPassword", targetUid: acc.uid, username: uv.username });
      return json({ ok: true, message: "Mot de passe changé. Transmets-le au cofondateur ; il ne sera plus affiché." });
    }

    if (body.action === "permissions" || body.action === "disable") {
      const uv = validateUsername(body.username);
      if (!uv.ok) return json({ ok: false, code: "USERNAME", message: "Identifiant invalide." }, 422);
      const located = await findAccountLocation(db, uv.username);
      const acc = located.value;
      if (!acc) return json({ ok: false, code: "NOT_FOUND", message: "Cofondateur introuvable." }, 404);
      const roleLocations = await findRoleLocations(db, acc.uid);
      if (body.action === "disable") {
        const disableUpdates = {
          [`${located.path}/active`]: false, [`${located.path}/enabled`]: false, [`${located.path}/status`]: 'disabled',
          [`founderCenter/access/${acc.uid}/status`]: 'suspended', [`founderCenter/access/${acc.uid}/updatedAt`]: Date.now(),
          [`${DB_ROOT}/publicConfig/team/${acc.uid}/published`]: false
        };
        for (const {path} of roleLocations) disableUpdates[`${path}/status`] = 'disabled';
        if (!roleLocations.length) disableUpdates[`${DB_ROOT}/adminRoles/${acc.uid}/status`] = 'disabled';
        await db.ref().update(disableUpdates);
        await audit(db, { actorUid: founder.uid, action: "cofounder.disable", targetUid: acc.uid, username: uv.username });
        return json({ ok: true, message: "Accès retiré." });
      }
      if (!cofounderAccountActive(acc)) return json({ ok: false, code: "DISABLED", message: "Compte désactivé : recrée-le avec le même identifiant pour le réactiver." }, 409);
      const asked = Array.isArray(body.permissions) ? body.permissions : [];
      if (asked.some((x) => !PERMISSIONS[x])) return json({ ok: false, code: "PERMISSION_UNKNOWN", message: "Permission inconnue." }, 422);
      const perms = permissionsMap(asked);
      if (!Object.keys(perms).length) return json({ ok: false, code: "PERMISSIONS", message: "Garde au moins une permission, ou retire l'accès." }, 422);
      if (body.role !== undefined && body.role !== "" && !ROLE_PRESETS[body.role]) return json({ ok: false, code: "ROLE", message: "Rôle inconnu." }, 422);
      const roleUpdates = {};
      if (roleLocations.length) for (const {path} of roleLocations) roleUpdates[`${path}/permissions`] = perms;
      else roleUpdates[`${DB_ROOT}/adminRoles/${acc.uid}/permissions`] = perms;
      await db.ref().update(roleUpdates);
      const legacyAccessRef = db.ref(`founderCenter/access/${acc.uid}`);
      const legacyAccess = (await legacyAccessRef.get()).val();
      if (legacyAccess?.legacy === true && legacyAccess.status === 'active') {
        const { legacyToFounderPermissions } = await import('./founder/legacy-bridge.mjs');
        await legacyAccessRef.update({ permissions: legacyToFounderPermissions(perms), updatedAt: Date.now(), updatedBy: founder.uid });
      }
      if (body.role) {
        const roleUpdates = {};
        const targets = roleLocations.length ? roleLocations : [{path: `${DB_ROOT}/adminRoles/${acc.uid}`}];
        for (const {path} of targets) roleUpdates[`${path}/role`] = body.role;
        await db.ref().update(roleUpdates);
      }
      await audit(db, { actorUid: founder.uid, action: "cofounder.permissions", targetUid: acc.uid, username: uv.username, after: Object.keys(perms) });
      return json({ ok: true, message: "Permissions mises à jour." });
    }

    return json({ ok: false, code: "ACTION_INVALID", message: "Action inconnue." }, 400);
  } catch (e) {
    if (e?.totpResponse) return e.totpResponse;
    console.error("cofounder-accounts:", String(e?.message || e).slice(0, 200));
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
