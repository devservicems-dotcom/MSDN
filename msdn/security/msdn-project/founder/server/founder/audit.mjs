import { getDb, handleError, json, methodGuard, requireAccess } from './_shared.mjs';

export default async function handler(request) {
  const guard = methodGuard(request, ['GET']);
  if (guard) return guard;
  try {
    await requireAccess(request, 'audit.read');
    const url = new URL(request.url);
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100));
    const snap = await getDb().ref('founderCenter/audit').limitToLast(limit).once('value');
    const records = Object.entries(snap.val() || {}).map(([id, value]) => ({ id, ...value })).sort((a, b) => b.createdAt - a.createdAt);
    return json({ records }, 200, request);
  } catch (error) { return handleError(error, request); }
}
