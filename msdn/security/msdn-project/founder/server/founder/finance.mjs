import { appendAudit, cleanText, getDb, handleError, json, methodGuard, readBody, requireAccess } from './_shared.mjs';

export default async function handler(request) {
  const guard = methodGuard(request, ['GET', 'POST']);
  if (guard) return guard;
  try {
    const { user } = await requireAccess(request, request.method === 'GET' ? 'finance.read' : 'finance.create_entry');
    const db = getDb();
    const ref = db.ref('founderCenter/finance/ledger');
    if (request.method === 'GET') {
      const snap = await ref.limitToLast(300).once('value');
      const entries = Object.entries(snap.val() || {}).map(([id, value]) => ({ id, ...value })).sort((a, b) => b.createdAt - a.createdAt);
      return json({ entries, notice: 'Journal interne Founder Center uniquement. Les portefeuilles membres, commissions et paiements KomiPay ne sont pas modifiés ici.' }, 200, request);
    }
    const body = await readBody(request);
    const title = cleanText(body.title, 180);
    const note = cleanText(body.note, 1000);
    const amount = Number(body.amount);
    const type = body.type;
    if (!title || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000 || !['expense', 'memo'].includes(type)) {
      return json({ error: 'Écriture invalide. Seules les dépenses opérationnelles ou notes de suivi sont acceptées.' }, 400, request);
    }
    const entry = { title, note, amount, currency: 'XOF', type, status: type === 'expense' ? 'pending_review' : 'informational', createdBy: user.uid, createdAt: Date.now(), source: 'founder_center_manual' };
    const entryRef = ref.push();
    await entryRef.set(entry);
    await appendAudit({ uid: user.uid, action: 'finance_entry_created', targetType: 'finance_ledger', targetId: entryRef.key, details: { type, amount, title } });
    return json({ ok: true, id: entryRef.key, entry }, 201, request);
  } catch (error) { return handleError(error, request); }
}
