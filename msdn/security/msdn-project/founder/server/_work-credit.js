// Gains automatiques des cofondateurs (travail + part de la croissance).
// Règles par défaut (modifiables dans msdn/v3/publicConfig/workCreditSettings) :
//  - perAction : FCFA crédités pour chaque action de travail (réponse support, preuve approuvée) ;
//  - dailyCap : plafond journalier par personne ;
//  - growthRate : % de la croissance mensuelle du chiffre d'affaires (paiements validés) formant le pool ;
//  - cofounderShare : % du pool réservé aux cofondateurs, réparti selon leurs actions du mois.
// Tout est automatique : aucune validation manuelle. Chaque opération est tracée.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";

const ROOT = "msdn/v3";
export const WORK_DEFAULTS = { enabled: true, perAction: 3, dailyCap: 300, growthRate: 3, cofounderShare: 15 };
// Basculé vers WORK & EARN : les anciens crédits et journaux restent intacts, mais aucun nouveau crédit automatique n’est généré.
export const LEGACY_AUTO_WORK_CREDITS_ENABLED = false;
// Travaux rémunérés : seuls ceux que les cofondateurs peuvent réellement effectuer sont listés.
export const WORK_KINDS = {
  support_reply: { label: "Réponse au support", rate: 3, cap: 150, minLength: 20 },
  task_approval: { label: "Preuve de tâche validée", rate: 3, cap: 150, minLength: 0 },
  marketplace_moderation: { label: "Publication Marketplace vérifiée", rate: 2, cap: 60, minLength: 0 },
};
const HOUR_LIMIT = 20;          // actions rémunérées maximum par heure et par personne
const DUP_WINDOW = 7 * 86400000; // un même texte ne rapporte qu'une fois sur 7 jours

// Empreinte simple (FNV-1a) d'un texte normalisé : détecte les réponses copiées-collées.
export function hashText(text) {
  const t = String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16);
}

export function monthKeyOf(ts) {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function dayKeyOf(ts) {
  const d = new Date(ts);
  return `${monthKeyOf(ts)}${String(d.getUTCDate()).padStart(2, "0")}`;
}
export function previousMonthKey(mk) {
  let y = Number(mk.slice(0, 4)), m = Number(mk.slice(4, 6)) - 1;
  if (m === 0) { m = 12; y -= 1; }
  return `${y}${String(m).padStart(2, "0")}`;
}
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

export async function loadWorkSettings(db) {
  const s = (await db.ref(`${ROOT}/publicConfig/workCreditSettings`).get()).val() || {};
  const rates = {};
  for (const [kind, def] of Object.entries(WORK_KINDS)) rates[kind] = num(s.rates?.[kind], def.rate);
  return {
    rates,
    enabled: s.enabled === false ? false : WORK_DEFAULTS.enabled,
    perAction: num(s.perAction, WORK_DEFAULTS.perAction),
    dailyCap: num(s.dailyCap, WORK_DEFAULTS.dailyCap),
    growthRate: num(s.growthRate, WORK_DEFAULTS.growthRate),
    cofounderShare: num(s.cofounderShare, WORK_DEFAULTS.cofounderShare),
    commission: num(s.commission, 1),
  };
}

export async function saveWorkSettings(db, uid, input = {}) {
  const existing = (await db.ref(`${ROOT}/publicConfig/workCreditSettings`).get()).val() || {};
  const dailyCap = Number(input.dailyCap);
  const founderPoolPct = Number(input.founderPoolPct);
  if (!Number.isFinite(dailyCap) || dailyCap < 0 || dailyCap > 5000) throw new Error('Plafond journalier : nombre compris entre 0 et 5 000 FCFA.');
  if (!Number.isFinite(founderPoolPct) || founderPoolPct < 0 || founderPoolPct > 100) throw new Error('Part des frais : pourcentage compris entre 0 et 100.');
  const incomingRates = input.rates && typeof input.rates === 'object' ? input.rates : {};
  const rates = {};
  for (const [kind, definition] of Object.entries(WORK_KINDS)) {
    const rate = Number(incomingRates[kind]);
    if (!Number.isFinite(rate) || rate < 0 || rate > 50) throw new Error(`${definition.label} : montant compris entre 0 et 50 FCFA.`);
    rates[kind] = Math.round(rate * 100) / 100;
  }
  const settings = { ...existing, enabled: input.enabled !== false, dailyCap: Math.round(dailyCap * 100) / 100, rates, updatedAt: Date.now(), updatedBy: String(uid || '') };
  await db.ref(`${ROOT}/publicConfig/workCreditSettings`).set(settings);
  await db.ref(`${ROOT}/publicConfig/commissionSettings/founderPoolPct`).set(Math.round(founderPoolPct * 100) / 100);
  return { settings: { ...settings, founderPoolPct: Math.round(founderPoolPct * 100) / 100 } };
}

// Crédite une action de travail. Contrôles, dans l'ordre :
//  1. type de travail connu et réglages actifs ;
//  2. un seul crédit par action (refId) ;
//  3. texte suffisamment long et jamais copié-collé sur 7 jours (si un texte est fourni) ;
//  4. limite horaire d'actions rémunérées ;
//  5. plafond journalier global.
// Un contrôle refusé est tracé ; trop de refus dans le mois signale le compte (versement suspendu).
export async function creditWorkAction(db, uid, kind, refId, opts = {}) {
  if (!LEGACY_AUTO_WORK_CREDITS_ENABLED) return { credited: 0, reason: 'manual_work_earn_only' };
  const def = WORK_KINDS[kind];
  const s = await loadWorkSettings(db);
  if (!def || !s.enabled) return { credited: 0, reason: "disabled" };
  const now = Date.now(), day = dayKeyOf(now), month = monthKeyOf(now), hour = Math.floor(now / 3600000);
  const base = `${ROOT}/workCredits/${uid}`;
  const reject = async reason => {
    await db.ref(`${base}/months/${month}/rejected`).transaction(c => (Number(c) || 0) + 1).catch(() => {});
    const after = Number((await db.ref(`${base}/months/${month}/rejected`).get()).val()) || 0;
    if (after >= 10) await db.ref(`${base}/flags/${month}`).set({ reason: "refus répétés des contrôles anti-triche", at: now }).catch(() => {});
    return { credited: 0, reason };
  };
  const text = opts.text != null ? String(opts.text) : null;
  if (text !== null && text.trim().length < def.minLength) return reject("too_short");
  let hash = null;
  if (text !== null) {
    // Empreinte globale : une réponse déjà utilisée par quiconque ne rapporte plus rien pendant 7 jours.
    hash = hashText(text);
    const seen = (await db.ref(`${ROOT}/workTextHashes/${hash}`).get()).val();
    if (seen && now - Number(seen.at) < DUP_WINDOW) return reject("duplicate_text");
  }
  const safeRef = String(refId).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 160);
  const dedupe = db.ref(`${base}/actions/${safeRef}`);
  const lock = await dedupe.transaction(cur => (cur === null ? { kind, createdAt: now, status: "claimed" } : undefined));
  if (!lock.committed) return { credited: 0, reason: "duplicate" };
  const hourRef = db.ref(`${base}/hours/${hour}`);
  const h = await hourRef.transaction(c => ((Number(c) || 0) >= HOUR_LIMIT ? undefined : (Number(c) || 0) + 1));
  if (!h.committed) { await dedupe.update({ status: "rate_limited", at: now }).catch(() => {}); return reject("hour_limit"); }
  let granted = 0;
  const rate = s.rates[kind] + s.commission;
  const r = await db.ref(`${base}/days/${day}`).transaction(cur => {
    const c = cur || { count: 0, amount: 0 };
    const kindRoom = def.cap; // plafond par type (indicatif, par jour)
    granted = Math.max(0, Math.min(rate, s.dailyCap - c.amount, kindRoom - (Number(c[kind]) || 0)));
    if (granted <= 0) return undefined;
    return { count: c.count + 1, amount: c.amount + granted, [kind]: (Number(c[kind]) || 0) + granted };
  });
  if (!r.committed || granted <= 0) { await dedupe.update({ status: "capped", at: now }).catch(() => {}); return reject("cap"); }
  if (hash) await db.ref(`${ROOT}/workTextHashes/${hash}`).set({ uid, at: now }).catch(() => {});
  await db.ref(`${base}/months/${month}/actions`).transaction(c => (Number(c) || 0) + 1);
  await db.ref(`${base}/months/${month}/amount`).transaction(c => (Number(c) || 0) + granted);
  await dedupe.update({ status: "credited", amount: granted, at: now });
  return { credited: granted };
}

// Appelé à chaque retrait payé : les frais alimentent le pool du mois ; la part réellement répartie
// entre les contributeurs est réglée par le Fondateur (publicConfig/commissionSettings.founderPoolPct, 0 à 100, défaut 100 = comportement actuel).
// 10 % du montant retiré vont au fondateur qui a invité la personne (argent de l'entreprise).
export const INVITE_RATE_PCT = 10;
export async function accrueWithdrawalCommissions(db, memberUid, amount, fee, withdrawalId) {
  const now = Date.now(), mk = monthKeyOf(now);
  const entry = db.ref(`${ROOT}/withdrawalPool/${mk}/entries/${String(withdrawalId).replace(/[^A-Za-z0-9_-]/g, "_")}`);
  const claim = await entry.transaction(cur => (cur === null ? { memberUid, amount, fee, at: now } : undefined));
  if (!claim.committed) return { skipped: "already" };
  await db.ref(`${ROOT}/withdrawalPool/${mk}/fees`).transaction(c => (Number(c) || 0) + (Number(fee) || 0));
  const user = (await db.ref(`${ROOT}/users/${memberUid}`).get()).val() || {};
  const inviter = String(user.referrerUid || "");
  let invite = 0;
  if (/^[A-Za-z0-9_-]{5,128}$/.test(inviter) && inviter !== memberUid) {
    invite = Math.floor((Number(amount) || 0) * INVITE_RATE_PCT / 100);
    if (invite > 0) await db.ref(`${ROOT}/workCredits/${inviter}/months/${mk}/invite`).transaction(c => (Number(c) || 0) + invite);
  }
  return { fees: Number(fee) || 0, invite, inviter: invite > 0 ? inviter : "" };
}

// Chiffre d'affaires d'un mois = somme des paiements validés (paidAt, sinon createdAt).
export async function revenueOf(db, mk) {
  const all = (await db.ref(`${ROOT}/paymentOrders`).get()).val() || {};
  let total = 0;
  for (const byRef of Object.values(all)) {
    for (const o of Object.values(byRef || {})) {
      if (!o || typeof o !== "object") continue;
      if (String(o.status || "").toLowerCase() !== "paid") continue;
      const ts = Number(o.paidAt || o.updatedAt || o.createdAt) || 0;
      if (!ts || monthKeyOf(ts) !== mk) continue;
      total += Math.max(0, Math.floor(Number(o.amount) || 0));
    }
  }
  return total;
}

// Calcul du pool de croissance d'un mois, sans écriture.
export function growthPool(revPrev, revCur, s) {
  const growth = Math.max(0, revCur - revPrev);
  const pool = Math.floor(growth * s.growthRate / 100);
  return { growth, pool, cofounderPool: Math.floor(pool * s.cofounderShare / 100) };
}

// Règlement automatique du mois précédent. Idempotent : un seul règlement par mois.
export const PAYMENT_BONUS = 2; // FCFA par paiement validé du mois, pour chaque fondateur actif

export async function settleMonth(db, mk, now = Date.now()) {
  if (!LEGACY_AUTO_WORK_CREDITS_ENABLED) return { skipped: 'manual_work_earn_only' };
  const s = await loadWorkSettings(db);
  if (!s.enabled) return { skipped: "disabled" };
  const lockRef = db.ref(`${ROOT}/workSettlements/${mk}`);
  const lock = await lockRef.transaction(cur => (cur === null ? { status: "running", startedAt: now } : undefined));
  if (!lock.committed) return { skipped: "already" };
  const work = (await db.ref(`${ROOT}/workCredits`).get()).val() || {};
  const access = (await db.ref("founderCenter/access").get()).val() || {};
  const founders = Object.entries(access).filter(([, a]) => a && a.status === "active").map(([uid]) => uid);
  const flagged = uid => !!work[uid]?.flags?.[mk];
  // Paiements validés du mois
  const allOrders = (await db.ref(`${ROOT}/paymentOrders`).get()).val() || {};
  let paidCount = 0;
  for (const byRef of Object.values(allOrders)) for (const o of Object.values(byRef || {})) {
    if (!o || typeof o !== "object" || String(o.status || "").toLowerCase() !== "paid") continue;
    const ts = Number(o.paidAt || o.updatedAt || o.createdAt) || 0;
    if (ts && monthKeyOf(ts) === mk) paidCount++;
  }
  const rawPool = Number((await db.ref(`${ROOT}/withdrawalPool/${mk}/fees`).get()).val()) || 0;
  const poolPctRaw = Number((await db.ref(`${ROOT}/publicConfig/commissionSettings/founderPoolPct`).get()).val());
  const poolPct = Number.isFinite(poolPctRaw) ? Math.min(100, Math.max(0, poolPctRaw)) : 100;
  const pool = Math.floor(rawPool * poolPct / 100);
  // Travail validé du mois (montant crédité) pour répartir le pool des frais
  const workOf = uid => (flagged(uid) ? 0 : Number(work[uid]?.months?.[mk]?.amount) || 0);
  const totalWork = Object.keys(work).reduce((n, uid) => n + workOf(uid), 0);
  const uids = new Set([...Object.keys(work), ...founders]);
  const payouts = {}, detail = {};
  for (const uid of uids) {
    if (flagged(uid)) continue;
    const workAmount = workOf(uid);
    const feeShare = pool > 0 && totalWork > 0 ? Math.floor(pool * workAmount / totalWork) : 0;
    const paymentBonus = founders.includes(uid) ? PAYMENT_BONUS * paidCount : 0;
    const invite = Number(work[uid]?.months?.[mk]?.invite) || 0;
    const amount = workAmount + feeShare + paymentBonus + invite;
    if (amount > 0) { payouts[uid] = amount; detail[uid] = { work: workAmount, feeShare, paymentBonus, invite }; }
  }
  for (const [uid, amount] of Object.entries(payouts)) {
    // Sans profil membre, le montant n'est pas crédité : il est tracé comme non versé pour être traité.
    const credit = await db.ref(`${ROOT}/users/${uid}`).transaction(cur => {
      if (!cur || typeof cur !== "object") return undefined;
      return { ...cur, taskBalance: Math.max(0, Math.floor(Number(cur.taskBalance) || 0)) + amount };
    });
    const unpaid = !credit.committed ? "profil_absent" : "";
    await db.ref(`${ROOT}/workCredits/${uid}/payouts/${mk}`).set({ amount, ...detail[uid], unpaid, settledAt: now });
  }
  const summary = { status: "done", month: mk, pool, paidCount, totalWork, payouts, detail, settledAt: now };
  await lockRef.set(summary);
  return summary;
}

// Déclenché chaque jour : règle le mois précédent une fois le mois terminé.
export async function settleIfDue(db, now = Date.now()) {
  if (!LEGACY_AUTO_WORK_CREDITS_ENABLED) return { skipped: 'manual_work_earn_only' };
  return settleMonth(db, previousMonthKey(monthKeyOf(now)), now);
}

export function workDb() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
    if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
    initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
  }
  return getDatabase(getApps()[0]);
}
