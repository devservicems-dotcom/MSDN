import { appendAudit, cleanText, getDb, handleError, json, methodGuard, requireAccess, validUid } from './_shared.mjs';

function pickText(...values) { return values.find(value => typeof value === 'string' && value.trim())?.trim() || ''; }

export default async function handler(request) {
  const guard = methodGuard(request, ['GET']);
  if (guard) return guard;
  try {
    const { user } = await requireAccess(request, 'members.read');
    const url = new URL(request.url);
    const uid = cleanText(url.searchParams.get('uid'), 128);
    if (!validUid(uid)) return json({ error: 'Saisis un UID Firebase valide (8 à 128 caractères, lettres, chiffres, tirets ou tirets bas).'}, 400, request);
    const db = getDb();
    const paths = [`msdn/v3/users/${uid}`, `users/${uid}`];
    for (const path of paths) {
      const snap = await db.ref(path).once('value');
      if (!snap.exists()) continue;
      const data = snap.val() || {};
      await appendAudit({ uid: user.uid, action: 'member_profile_lookup', targetType: 'msdn_member', targetId: uid, details: { sourcePath: path } });
      return json({ member: {
        uid,
        name: pickText(data.displayName, data.publicName, data.fullName, data.name, data.username, data.firstName),
        email: pickText(data.email),
        phone: pickText(data.phone, data.phoneNumber),
        planId: pickText(data.planId, data.plan),
        planStatus: pickText(data.planStatus, data.subscriptionStatus),
        createdAt: typeof data.createdAt === 'number' ? data.createdAt : null,
        banned: data.banned === true,
        sourcePath: path
      } }, 200, request);
    }
    return json({ error: 'Aucun compte correspondant à cet UID dans les deux chemins Firebase vérifiés.' }, 404, request);
  } catch (error) { return handleError(error, request); }
}
