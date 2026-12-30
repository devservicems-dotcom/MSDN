export function financialTotals(finance = {}) {
  let revenue = 0, expenses = 0;
  for (const entry of Object.values(finance || {})) {
    const amount = Number(entry?.amount);
    if (!Number.isSafeInteger(amount) || amount < 0) continue;
    if (entry?.kind === 'revenue') revenue += amount;
    else if (entry?.kind === 'expense') expenses += amount;
  }
  const net = Math.max(0, revenue - expenses);
  const budget = Math.floor(net * 0.20);
  return { revenue, expenses, net, budget };
}
/** Gain d'un travail : tarif fixe, ou pourcentage du montant traité quand le Fondateur a fixé un pourcentage. */
export function workPercent(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= 100 ? Math.round(n * 10) / 10 : 0;
}
export function workAmount(item = {}, baseAmount = 0) {
  const percent = workPercent(item?.percent);
  if (percent > 0) {
    const base = Number(baseAmount);
    if (!Number.isSafeInteger(base) || base <= 0 || base > 100000000000) return 0;
    return Math.floor(base * percent / 100);
  }
  const fixed = Number(item?.amount);
  return Number.isSafeInteger(fixed) && fixed > 0 ? fixed : 0;
}
export function committedAmount(submissions = {}) {
  return Object.values(submissions || {}).filter(x => ['approved','paid'].includes(x?.status)).reduce((sum,x)=>sum+(Number.isSafeInteger(Number(x?.amount))?Number(x.amount):0),0);
}
export function availableBudget(finance = {}, submissions = {}) {
  const f = financialTotals(finance), used = committedAmount(submissions);
  return { ...f, committed: used, remaining: Math.max(0, f.budget - used) };
}
export function personalWorkTotals(submissions = {}, uid, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0,10), month = day.slice(0,7);
  const mine = Object.values(submissions || {}).filter(x => x?.uid === uid);
  const valid = x => ['approved','paid'].includes(x?.status);
  const sum = xs => xs.filter(valid).reduce((n,x)=>n+(Number(x.amount)||0),0);
  return { todayValidated:sum(mine.filter(x=>x.day===day)), monthValidated:sum(mine.filter(x=>String(x.day||'').startsWith(month))), totalValidated:sum(mine), paid:sum(mine.filter(x=>x.status==='paid')), pending:mine.filter(x=>x.status==='pending').length };
}
