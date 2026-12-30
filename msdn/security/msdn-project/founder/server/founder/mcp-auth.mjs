import { appendAudit, getAccess, handleError, json, methodGuard, requireAuth } from './_shared.mjs';
import { FOUNDER_UID } from '../_team.js';

export default async function handler(request) {
  const guard = methodGuard(request, ['GET']);
  if (guard) return guard;
  try {
    const user = await requireAuth(request);
    const ownerUid = String(process.env.FOUNDER_OWNER_UID || process.env.ADMIN_UID || process.env.FOUNDER_UID || FOUNDER_UID).trim();
    const access = await getAccess(user.uid);
    if (user.uid !== ownerUid || !access || access.status !== 'active' || access.role !== 'owner') {
      return json({ ok: false, error: 'Accès MCP réservé au compte Fondateur principal.' }, 403, request);
    }
    await appendAudit({ uid: user.uid, action: 'founder_mcp.authenticated', targetType: 'integration', targetId: 'msdn-founder-mcp' });
    return json({ ok: true, role: 'owner', uid: user.uid, displayName: String(access.displayName || 'Fondateur principal').slice(0, 120) }, 200, request);
  } catch (error) {
    return handleError(error, request);
  }
}
