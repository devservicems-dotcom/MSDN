// CEO IA : réglages d'automatisation et briefing quotidien du Fondateur.
// Tout est DÉSACTIVÉ par défaut. Rien ne part sur Telegram sans activation explicite
// du Fondateur principal, et uniquement vers le canal configuré (TELEGRAM_CHAT_ID).
// Les formations ne sont jamais concernées : leur publication et l'envoi de leurs
// leçons restent des actions manuelles.
import { appendAudit, getDb, json, methodGuard, readBody, requireAccess } from './_shared.mjs';
import { generateGeminiText, hasAnyTextProvider } from '../_gemini.js';

const ROOT = 'msdn/v3';
const SETTINGS_PATH = 'founderCenter/automation';
const BRIEFINGS_PATH = 'founderCenter/ceoBriefings';
const DAY = 86_400_000;

export const DEFAULT_AUTOMATION = Object.freeze({
  // Brouillons IA proposés chaque heure au Fondateur (jamais publiés seuls, jamais de formation).
  hourlyDrafts: false,
  // Briefing préparé chaque jour à 08 h (heure de Niamey).
  dailyBriefing: false,
  // Envoi du briefing sur le canal Telegram configuré.
  briefingToTelegram: false
});

const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const status = row => String(row?.status || '').toLowerCase();

export async function readAutomation(db = getDb()) {
  const snap = await db.ref(SETTINGS_PATH).once('value');
  const saved = object(snap.val());
  return {
    hourlyDrafts: saved.hourlyDrafts === true,
    dailyBriefing: saved.dailyBriefing === true,
    briefingToTelegram: saved.briefingToTelegram === true,
    updatedAt: Number(saved.updatedAt) || 0
  };
}

function countNested(map, test) {
  let n = 0;
  for (const bucket of Object.values(object(map))) for (const row of Object.values(object(bucket))) if (test(row)) n++;
  return n;
}

async function bucket(db, name, limit = 250) {
  const [legacy, versioned] = await Promise.all([
    db.ref(name).limitToLast(limit).once('value'),
    db.ref(`${ROOT}/${name}`).limitToLast(limit).once('value')
  ]);
  return { ...object(legacy.val()), ...object(versioned.val()) };
}

// Chiffres réels uniquement : chaque compteur est lu dans la base, rien n'est estimé.
export async function collectActivity(db, now = Date.now()) {
  const since = now - DAY;
  const [orders, withdrawals, tasks, support, shopOrders] = await Promise.all([
    db.ref(`${ROOT}/paymentOrders`).limitToLast(300).once('value').then(s => object(s.val())),
    bucket(db, 'withdrawalRequests'),
    bucket(db, 'taskSubmissions'),
    db.ref(`${ROOT}/supportThreads`).limitToLast(200).once('value').then(s => object(s.val())),
    db.ref(`${ROOT}/shop/sellerOrders`).limitToLast(200).once('value').then(s => object(s.val()))
  ]);
  const recent = row => Number(row?.createdAt || row?.at || 0) >= since;
  let paidAmount = 0;
  const paid = countNested(orders, row => {
    const ok = status(row) === 'paid' && Number(row?.paidAt || row?.updatedAt || row?.createdAt || 0) >= since;
    if (ok) paidAmount += Number(row.amount) || 0;
    return ok;
  });
  let shopPaidAmount = 0;
  const shopPaid = countNested(shopOrders, row => {
    const ok = status(row) === 'paid' && Number(row?.paidAt || 0) >= since;
    if (ok) shopPaidAmount += Number(row.total) || 0;
    return ok;
  });
  let supportWaiting = 0;
  for (const messages of Object.values(support)) {
    const rows = Object.values(object(messages)).filter(x => x && typeof x === 'object').sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
    if (rows.length && rows[rows.length - 1].from === 'member') supportWaiting++;
  }
  return {
    period: '24 dernières heures',
    payments: {
      paid,
      paidAmount,
      pending: countNested(orders, row => ['pending', 'initiating'].includes(status(row)) && recent(row)),
      failed: countNested(orders, row => ['failed', 'rejected', 'expired'].includes(status(row)) && recent(row))
    },
    shop: { paidOrders: shopPaid, paidAmount: shopPaidAmount },
    withdrawalsWaiting: countNested(withdrawals, row => ['submitted', 'pending', 'pending_review', 'under_review'].includes(status(row))),
    tasksWaiting: countNested(tasks, row => ['pending', 'submitted', 'under_review'].includes(status(row))),
    supportWaiting
  };
}

const fcfa = n => `${new Intl.NumberFormat('fr-FR').format(Math.round(Number(n) || 0))} FCFA`;

export function briefingText(activity, dateLabel, advice = '') {
  const lines = [
    `Briefing MSDN · ${dateLabel}`,
    '',
    `Paiements confirmés (24 h) : ${activity.payments.paid} · ${fcfa(activity.payments.paidAmount)}`,
    `Paiements en attente : ${activity.payments.pending} · échoués : ${activity.payments.failed}`,
    `Boutique : ${activity.shop.paidOrders} commande(s) payée(s) · ${fcfa(activity.shop.paidAmount)}`,
    `Retraits à traiter : ${activity.withdrawalsWaiting}`,
    `Preuves de tâches à vérifier : ${activity.tasksWaiting}`,
    `Messages d’assistance sans réponse : ${activity.supportWaiting}`
  ];
  if (advice) lines.push('', 'Analyse et idées :', advice);
  return lines.join('\n').slice(0, 3900);
}

async function sendTelegram(text) {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chat = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chat) return { sent: false, error: 'TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID ne sont pas configurés.' };
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok !== true) return { sent: false, error: `Telegram a refusé l’envoi (${response.status}). Vérifie que le bot est administrateur du canal.` };
    return { sent: true, messageId: String(data.result?.message_id || '') };
  } catch {
    return { sent: false, error: 'Telegram est injoignable pour le moment.' };
  }
}

// force = déclenché à la main par le Fondateur ; sinon le réglage « dailyBriefing » doit être actif.
export async function runDailyBriefing({ force = false, actorUid = 'system:ceo-briefing', now = Date.now() } = {}) {
  const db = getDb();
  const settings = await readAutomation(db);
  if (!force && !settings.dailyBriefing) return { ok: true, skipped: 'disabled' };
  const dateLabel = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: 'Africa/Niamey' }).format(new Date(now));
  const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Niamey' }).format(new Date(now));
  if (!force) {
    // Un seul briefing automatique par jour, même si la tâche planifiée est rejouée.
    const claim = await db.ref(`${SETTINGS_PATH}/lastBriefingDay`).transaction(current => current === dayKey ? undefined : dayKey);
    if (!claim.committed) return { ok: true, skipped: 'already-sent-today' };
  }
  const activity = await collectActivity(db, now);
  let advice = '';
  let provider = '';
  if (hasAnyTextProvider(process.env.GEMINI_API_KEY)) {
    const result = await generateGeminiText({
      apiKey: String(process.env.GEMINI_API_KEY || ''),
      model: process.env.GEMINI_MODEL || 'gemini-flash-latest',
      systemInstruction: 'Tu es le CEO IA de MS Digital Network (MSDN). À partir des compteurs fournis, écris en français simple : 2 constats, 2 priorités du jour et 1 idée de développement ou de publication. 120 mots maximum, texte brut, sans astérisques ni décoration Markdown. Utilise 1 ou 2 émojis pertinents comme repères visuels. N’invente aucun chiffre, ne promets aucun revenu et ne présente aucune action comme déjà exécutée.',
      contents: [{ role: 'user', content: `Compteurs réels : ${JSON.stringify(activity)}` }],
      temperature: 0.4,
      maxOutputTokens: 500
    }).catch(() => ({ ok: false }));
    if (result.ok && result.text) { advice = String(result.text).trim().slice(0, 1500); provider = result.provider || 'ia'; }
  }
  const text = briefingText(activity, dateLabel, advice);
  const telegram = settings.briefingToTelegram ? await sendTelegram(text) : { sent: false, error: '' };
  const ref = db.ref(BRIEFINGS_PATH).push();
  await ref.set({
    createdAt: now,
    day: dayKey,
    text,
    activity,
    aiProvider: provider,
    trigger: force ? 'manual' : 'schedule',
    telegramRequested: settings.briefingToTelegram,
    telegramSent: telegram.sent === true,
    telegramError: telegram.error || ''
  });
  await appendAudit({ uid: actorUid, action: 'ceo.briefing.created', targetType: 'automation', targetId: ref.key, details: { trigger: force ? 'manual' : 'schedule', telegramSent: telegram.sent === true } });
  return { ok: true, id: ref.key, text, telegramSent: telegram.sent === true, telegramError: telegram.error || '' };
}

export default async function handler(request) {
  const guard = methodGuard(request, ['GET', 'POST']);
  if (guard) return guard;
  try {
    const { user, owner } = await requireAccess(request);
    if (!owner) return json({ ok: false, message: 'Réservé au Fondateur principal.' }, 403, request);
    const db = getDb();
    if (request.method === 'GET') {
      const [settings, briefingsSnap] = await Promise.all([
        readAutomation(db),
        db.ref(BRIEFINGS_PATH).limitToLast(10).once('value')
      ]);
      const briefings = Object.entries(object(briefingsSnap.val()))
        .map(([id, row]) => ({ id, createdAt: Number(row?.createdAt) || 0, text: String(row?.text || ''), trigger: String(row?.trigger || ''), telegramSent: row?.telegramSent === true, telegramError: String(row?.telegramError || '') }))
        .sort((a, b) => b.createdAt - a.createdAt);
      return json({
        ok: true,
        settings,
        briefings,
        configured: {
          ai: hasAnyTextProvider(process.env.GEMINI_API_KEY),
          telegram: Boolean(String(process.env.TELEGRAM_BOT_TOKEN || '').trim() && String(process.env.TELEGRAM_CHAT_ID || '').trim())
        }
      }, 200, request);
    }
    const body = await readBody(request);
    if (body.action === 'save') {
      const settings = {
        hourlyDrafts: body.hourlyDrafts === true,
        dailyBriefing: body.dailyBriefing === true,
        briefingToTelegram: body.briefingToTelegram === true,
        updatedAt: Date.now(),
        updatedBy: user.uid
      };
      await db.ref(SETTINGS_PATH).update(settings);
      await appendAudit({ uid: user.uid, action: 'ceo.automation.settings', targetType: 'automation', targetId: 'ceo', details: { hourlyDrafts: settings.hourlyDrafts, dailyBriefing: settings.dailyBriefing, briefingToTelegram: settings.briefingToTelegram } });
      return json({ ok: true, settings, message: 'Réglages du CEO IA enregistrés.' }, 200, request);
    }
    if (body.action === 'run-briefing') {
      const result = await runDailyBriefing({ force: true, actorUid: user.uid });
      return json({ ok: true, result }, 200, request);
    }
    return json({ ok: false, message: 'Action inconnue.' }, 400, request);
  } catch (error) {
    console.error('ceo automation error', String(error?.message || error).slice(0, 180));
    return json({ ok: false, message: 'Le CEO IA est temporairement indisponible.' }, Number(error?.statusCode) || 500, request);
  }
}
