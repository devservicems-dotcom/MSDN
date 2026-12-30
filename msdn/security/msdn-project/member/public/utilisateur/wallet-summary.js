// Résumé du portefeuille (espace membre) : regroupement des montants par jour, semaine ou mois,
// et liste des transactions récentes. Module pur (sans DOM) pour pouvoir être testé.
export const PERIODS = {
  jour: { label: 'Journalier', count: 7 },
  semaine: { label: 'Hebdomadaire', count: 7 },
  mois: { label: 'Mensuel', count: 6 },
};
export const FLOWS = { recu: 'Reçu', retrait: 'Retrait' };
const DAY = 86400000;
const WITHDRAWAL_LABELS = { submitted: 'En attente', pending: 'En attente', under_review: 'En examen', approved: 'Approuvé', paid: 'Payé', rejected: 'Refusé', cancelled: 'Annulé' };

function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function mondayOf(d) { const x = startOfDay(d); const dow = (x.getDay() + 6) % 7; x.setDate(x.getDate() - dow); return x; }
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t - firstThursday) / DAY - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

// Intervalles de temps couverts par la période choisie, du plus ancien au plus récent.
export function buckets(period, now = new Date()) {
  const out = [];
  if (period === 'jour') {
    const today = startOfDay(now);
    for (let i = PERIODS.jour.count - 1; i >= 0; i--) {
      const start = new Date(today); start.setDate(today.getDate() - i);
      const end = new Date(start.getTime() + DAY);
      out.push({ start, end, label: start.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '') });
    }
  } else if (period === 'semaine') {
    const monday = mondayOf(now);
    for (let i = PERIODS.semaine.count - 1; i >= 0; i--) {
      const start = new Date(monday); start.setDate(monday.getDate() - 7 * i);
      const end = new Date(start); end.setDate(start.getDate() + 7);
      out.push({ start, end, label: 'S' + isoWeek(start) });
    }
  } else {
    for (let i = PERIODS.mois.count - 1; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
      out.push({ start, end, label: start.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '') });
    }
  }
  return out;
}

const num = (v) => Math.max(0, Number(v) || 0);

// Toutes les transactions du membre, avec leur flux (reçu ou retrait) et leur date en millisecondes.
export function flowEvents(withdrawals = [], taskSubmissions = []) {
  const received = (taskSubmissions || []).filter((s) => s && String(s.status || '').toLowerCase() === 'approved').map((s) => ({
    flow: 'recu',
    amount: num(s.creditedAmount ?? s.reward),
    date: Number(s.reviewedAt || s.createdAt || s.submittedAt) || 0,
    title: String(s.taskTitle || s.title || 'Mission validée').slice(0, 80),
    status: 'Validée',
    countsInChart: true,
  }));
  const sent = (withdrawals || []).filter((w) => w && typeof w === 'object').map((w) => {
    const st = String(w.status || 'submitted').toLowerCase();
    return {
      flow: 'retrait',
      amount: num(w.amount),
      date: Number(w.createdAt) || 0,
      title: 'Demande de retrait',
      status: WITHDRAWAL_LABELS[st] || st,
      countsInChart: st !== 'rejected' && st !== 'cancelled',
    };
  });
  return [...received, ...sent].filter((e) => e.date > 0).sort((a, b) => b.date - a.date);
}

// Valeurs du graphique pour un flux et une période.
export function series(events, flow, period, now = new Date()) {
  return buckets(period, now).map((b) => {
    const value = events
      .filter((e) => e.flow === flow && e.countsInChart && e.date >= b.start.getTime() && e.date < b.end.getTime())
      .reduce((sum, e) => sum + e.amount, 0);
    return { label: b.label, value };
  });
}

// Transactions récentes d'un flux, les plus récentes d'abord.
export function recent(events, flow, limit = 8) {
  return events.filter((e) => e.flow === flow).slice(0, limit);
}
