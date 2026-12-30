import {
  appendAudit,
  cleanText,
  getAdminAuth,
  getDb,
  handleError,
  json,
  methodGuard,
  readBody,
  requireAccess,
  validUid,
} from './_shared.mjs';

const OWNER_UID = '8hq8VLvE3VXVPNANM6kyuWmw4k43';
const asObject = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

function collectMemberPurgePaths(value, basePath, uid, output) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const path = basePath ? `${basePath}/${key}` : key;
    if (key === uid) {
      output.add(path);
      continue;
    }
    const row = asObject(child);
    const referencesUid = [
      'uid', 'userUid', 'memberUid', 'ownerUid', 'sellerUid', 'reporterUid',
      'targetUid', 'recipientUid', 'receiverUid', 'buyerUid', 'customerUid', 'participantUid',
  'requesterUid', 'toUid', 'fromUid', 'createdBy', 'createdByUid', 'actorUid', 'authorUid',
    ].some(field => row[field] === uid);
    if (referencesUid) {
      output.add(path);
      continue;
    }
    collectMemberPurgePaths(child, path, uid, output);
  }
}

async function purgeOrphan(uid) {
  const db = getDb();
  const snapshot = await db.ref().once('value');
  const paths = new Set();
  collectMemberPurgePaths(snapshot.val(), '', uid, paths);
  const updates = [...paths]
    .filter(path => path && path !== 'msdn' && path !== 'users')
    .reduce((result, path) => { result[path] = null; return result; }, {});
  const entries = Object.entries(updates);
  for (let offset = 0; offset < entries.length; offset += 350) {
    await db.ref().update(Object.fromEntries(entries.slice(offset, offset + 350)));
  }
  return { removedPaths: entries.length };
}

async function authUserOrNull(uid) {
  try { return await getAdminAuth().getUser(uid); }
  catch (error) {
    if (error?.code === 'auth/user-not-found') return null;
    throw error;
  }
}


const MAX_AUTO_CLEANUP_PER_RUN = 50;
const REFERENCE_FIELDS = [
  'uid', 'userUid', 'memberUid', 'ownerUid', 'sellerUid', 'reporterUid',
  'targetUid', 'recipientUid', 'receiverUid', 'buyerUid', 'customerUid', 'participantUid',
  'requesterUid', 'toUid', 'fromUid', 'createdBy', 'createdByUid', 'actorUid', 'authorUid',
];

async function listAllAuthUids() {
  const auth = getAdminAuth();
  const uids = new Set();
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const item of page.users) uids.add(item.uid);
    pageToken = page.pageToken;
  } while (pageToken);
  return uids;
}

async function findOrphanProfiles(limit = MAX_AUTO_CLEANUP_PER_RUN) {
  const db = getDb();
  const [authUids, versioned, legacy] = await Promise.all([
    listAllAuthUids(),
    db.ref('msdn/v3/users').once('value'),
    db.ref('users').once('value'),
  ]);
  const rows = new Map();
  for (const [uid, value] of Object.entries(asObject(versioned.val()))) rows.set(uid, asObject(value));
  for (const [uid, value] of Object.entries(asObject(legacy.val()))) {
    if (!rows.has(uid)) rows.set(uid, asObject(value));
  }
  return [...rows.entries()]
    .filter(([uid]) => validUid(uid) && uid !== OWNER_UID && !authUids.has(uid))
    .slice(0, Math.max(1, Math.min(Number(limit) || MAX_AUTO_CLEANUP_PER_RUN, MAX_AUTO_CLEANUP_PER_RUN)))
    .map(([uid, profile]) => ({ uid, name: cleanText(profile.displayName || profile.name || profile.publicName || '', 100), email: cleanText(profile.email || '', 160) }));
}

function collectOrphanPaths(value, basePath, orphanUids, output) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const path = basePath ? `${basePath}/${key}` : key;
    if (orphanUids.has(key)) {
      output.add(path);
      continue;
    }
    const row = asObject(child);
    if (REFERENCE_FIELDS.some(field => orphanUids.has(row[field]))) {
      output.add(path);
      continue;
    }
    collectOrphanPaths(child, path, orphanUids, output);
  }
}

/** Réconciliation idempotente : ne supprime rien si Auth n'a pas pu être interrogé. */
export async function runAuthOrphanCleanupBatch() {
  const candidates = await findOrphanProfiles(MAX_AUTO_CLEANUP_PER_RUN);
  if (!candidates.length) return { scanned: 0, removedUsers: 0, removedPaths: 0 };
  const auth = getAdminAuth();
  const confirmed = [];
  // Re-vérifier chaque UID juste avant le nettoyage pour éviter une suppression sur une liste périmée.
  for (let offset = 0; offset < candidates.length; offset += 10) {
    const batch = candidates.slice(offset, offset + 10);
    const results = await Promise.all(batch.map(async row => {
      try { await auth.getUser(row.uid); return null; }
      catch (error) {
        if (error?.code === 'auth/user-not-found') return row;
        throw error;
      }
    }));
    confirmed.push(...results.filter(Boolean));
  }
  if (!confirmed.length) return { scanned: candidates.length, removedUsers: 0, removedPaths: 0 };
  const orphanUids = new Set(confirmed.map(row => row.uid));
  const db = getDb();
  const snapshot = await db.ref().once('value');
  const paths = new Set();
  collectOrphanPaths(snapshot.val(), '', orphanUids, paths);
  const entries = [...paths].filter(path => path && path !== 'msdn' && path !== 'users')
    .map(path => [path, null]);
  for (let offset = 0; offset < entries.length; offset += 300) {
    await db.ref().update(Object.fromEntries(entries.slice(offset, offset + 300)));
  }
  await appendAudit({
    uid: OWNER_UID,
    action: 'scheduled_auth_orphan_cleanup',
    targetType: 'msdn_member_batch',
    targetId: `${confirmed.length}_accounts`,
    details: { removedUids: confirmed.map(row => row.uid), removedPaths: entries.length },
  });
  return { scanned: candidates.length, removedUsers: confirmed.length, removedPaths: entries.length, remainingLimit: candidates.length === MAX_AUTO_CLEANUP_PER_RUN };
}

function publicAuth(user) {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email || '',
    displayName: user.displayName || '',
    emailVerified: user.emailVerified === true,
    disabled: user.disabled === true,
    createdAt: user.metadata?.creationTime ? Date.parse(user.metadata.creationTime) : null,
    lastSignInAt: user.metadata?.lastSignInTime ? Date.parse(user.metadata.lastSignInTime) : null,
  };
}

export default async function handler(request) {
  const guard = methodGuard(request, ['GET', 'POST']);
  if (guard) return guard;
  try {
    const { user, owner } = await requireAccess(request, 'members.read');
    if (!owner) return json({ error: 'Cette page est réservée au Fondateur principal.' }, 403, request);

    if (request.method === 'GET') {
      const url = new URL(request.url);
      if (url.searchParams.get('action') === 'scan-orphans') {
        const orphans = await findOrphanProfiles(50);
        return json({ ok: true, orphans, count: orphans.length, automaticCleanup: 'hourly-cron' }, 200, request);
      }
      const uid = cleanText(url.searchParams.get('uid'), 128);
      if (!validUid(uid)) return json({ error: 'UID Firebase invalide.' }, 400, request);
      const db = getDb();
      const [authRecord, primary, legacy] = await Promise.all([
        authUserOrNull(uid),
        db.ref(`msdn/v3/users/${uid}`).once('value'),
        db.ref(`users/${uid}`).once('value'),
      ]);
      const profile = asObject(primary.exists() ? primary.val() : legacy.val());
      const sourcePath = primary.exists() ? `msdn/v3/users/${uid}` : legacy.exists() ? `users/${uid}` : '';
      await appendAudit({ uid: user.uid, action: 'member_account_sync_lookup', targetType: 'msdn_member', targetId: uid, details: { authExists: Boolean(authRecord), profileExists: Boolean(sourcePath) } });
      return json({ ok: true, member: {
        uid,
        authExists: Boolean(authRecord),
        auth: publicAuth(authRecord),
        profileExists: Boolean(sourcePath),
        profile: {
          name: cleanText(profile.displayName || profile.name || profile.publicName || profile.fullName || '', 100),
          email: cleanText(authRecord?.email || profile.email || '', 160),
          phone: cleanText(profile.phone || profile.phoneNumber || '', 32),
          country: cleanText(profile.country || '', 80),
          profession: cleanText(profile.profession || '', 100),
          bio: cleanText(profile.bio || '', 500),
          avatarUrl: cleanText(profile.avatarUrl || profile.avatar || '', 1000),
          createdAt: Number(profile.createdAt) || null,
          updatedAt: Number(profile.profileUpdatedAt || profile.updatedAt) || null,
          planId: cleanText(profile.planId || profile.plan || '', 100),
          planStatus: cleanText(profile.planStatus || profile.subscriptionStatus || '', 60),
          banned: profile.banned === true || profile.status === 'blocked',
          sourcePath,
        },
        orphanedProfile: !authRecord && Boolean(sourcePath),
      } }, 200, request);
    }

    const body = await readBody(request);
    const action = cleanText(body.action, 40);
    const uid = cleanText(body.uid, 128);
    if (!validUid(uid)) return json({ error: 'UID Firebase invalide.' }, 400, request);
    if (uid === OWNER_UID || uid === user.uid) return json({ error: 'Le compte Fondateur principal ne peut pas être modifié ou nettoyé ici.' }, 403, request);

    if (action === 'sync-profile') {
      const authRecord = await authUserOrNull(uid);
      if (!authRecord) return json({ error: 'Ce compte n’existe plus dans Firebase Authentication. Utilise le nettoyage du profil orphelin.' }, 409, request);
      const name = cleanText(body.name, 100);
      const phone = cleanText(body.phone, 32);
      const country = cleanText(body.country, 80);
      const profession = cleanText(body.profession, 100);
      const bio = cleanText(body.bio, 500);
      const avatarUrl = cleanText(body.avatarUrl, 1000);
      if (name.length < 2) return json({ error: 'Le nom doit contenir au moins deux caractères.' }, 400, request);
      if (avatarUrl && !/^https:\/\//i.test(avatarUrl)) return json({ error: 'La photo doit utiliser une adresse HTTPS.' }, 400, request);
      const now = Date.now();
      const db = getDb();
      const [primary, legacy] = await Promise.all([
        db.ref(`msdn/v3/users/${uid}`).once('value'),
        db.ref(`users/${uid}`).once('value'),
      ]);
      const patch = {
        uid,
        name,
        displayName: name,
        email: authRecord.email || '',
        phone,
        country,
        profession,
        bio,
        avatarUrl,
        profileUpdatedAt: now,
        profileSyncAt: now,
        profileSyncSource: 'founder-center',
      };
      const updates = {};
      if (primary.exists()) for (const [key, value] of Object.entries(patch)) updates[`msdn/v3/users/${uid}/${key}`] = value;
      if (legacy.exists()) for (const [key, value] of Object.entries(patch)) updates[`users/${uid}/${key}`] = value;
      if (!primary.exists() && !legacy.exists()) return json({ error: 'Aucun profil Realtime Database à synchroniser.' }, 404, request);
      if (Object.keys(updates).length === 0) return json({ error: 'Aucun profil Realtime Database à synchroniser.' }, 404, request);
      await db.ref().update(updates);
      await getAdminAuth().updateUser(uid, { displayName: name });
      await appendAudit({ uid: user.uid, action: 'member_profile_sync', targetType: 'msdn_member', targetId: uid, details: { fields: 'name,phone,country,profession,bio,avatarUrl', authUpdated: true, databasePaths: Object.keys(updates).length } });
      return json({ ok: true, message: 'Nom Firebase Authentication et profil Realtime Database synchronisés.' }, 200, request);
    }

    if (action === 'cleanup-orphan') {
      const authRecord = await authUserOrNull(uid);
      if (authRecord) return json({ error: 'Le compte existe encore dans Firebase Authentication : aucun nettoyage automatique ne sera effectué.' }, 409, request);
      const db = getDb();
      const [primary, legacy] = await Promise.all([
        db.ref(`msdn/v3/users/${uid}`).once('value'),
        db.ref(`users/${uid}`).once('value'),
      ]);
      if (!primary.exists() && !legacy.exists()) return json({ ok: true, removedPaths: 0, message: 'Aucun profil orphelin trouvé.' }, 200, request);
      const result = await purgeOrphan(uid);
      await appendAudit({ uid: user.uid, action: 'member_orphan_cleanup', targetType: 'msdn_member', targetId: uid, details: { removedPaths: result.removedPaths } });
      return json({ ok: true, ...result, message: `Profil orphelin nettoyé. ${result.removedPaths} chemin(s) Realtime supprimé(s).` }, 200, request);
    }

    return json({ error: 'Action inconnue.' }, 400, request);
  } catch (error) {
    return handleError(error, request);
  }
}
