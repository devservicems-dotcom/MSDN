import { appendAudit, getAccess, getDb, handleError, json, methodGuard, requireAuth } from './_shared.mjs';
import { FOUNDER_UID } from '../_team.js';

export default async function handler(request) {
  const guard = methodGuard(request, ['GET']);
  if (guard) return guard;
  try {
    const user = await requireAuth(request);
    const ownerUid = String(process.env.FOUNDER_OWNER_UID || process.env.ADMIN_UID || process.env.FOUNDER_UID || FOUNDER_UID).trim();
    const access = await getAccess(user.uid);
    if (user.uid !== ownerUid || !access || access.status !== 'active' || access.role !== 'owner') {
      return json({ ok: false, error: 'Accès réservé au Fondateur principal.' }, 403, request);
    }
    const snap = await getDb().ref('founderCenter/aiProposals').limitToLast(30).once('value');
    const records = Object.entries(snap.val() || {}).map(([id, value]) => ({ id, ...value }))
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    await appendAudit({ uid: user.uid, action: 'ai.content_proposals.read', targetType: 'ai_proposals', targetId: 'latest-30' });
    return json({ ok: true, records }, 200, request);
  } catch (error) {
    return handleError(error, request);
  }
}
