// Quotas quotidiens des envois de médias (photos et vidéos).
//
// PRINCIPE : la source de vérité n'est plus un compteur qu'on incrémente « à l'aveugle », mais la liste des
// RÉSERVATIONS du jour : msdn/v3/mediaReservations/{uid}/{jour}/{reservationId} = { kind, status, createdAt }.
//   - pending  : envoi en cours. Compte dans la limite pendant 15 minutes seulement (puis il est ignoré et purgé).
//   - complete : opération réussie. Compte dans la limite jusqu'à minuit (heure du Niger).
//   - une réservation libérée (échec, annulation) est SUPPRIMÉE : elle ne compte plus.
// Les nœuds productQuota / photoQuota / videoQuota / campaignQuota restent écrits, mais comme simples COPIES
// calculées à partir des réservations (lecture/diagnostic dans la console Firebase). Ils ne servent plus à décider.
// Une tentative refusée (limite atteinte) ne crée aucune réservation : elle ne peut donc jamais faire monter un compteur.
//
// IMPORTANT (Realtime Database) : une fonction de transaction est d'abord appelée avec la valeur en cache, souvent
// null, et retourner undefined à ce moment ANNULE la transaction sans nouvel essai. Chaque fonction ci-dessous
// ne retourne donc undefined que sur une vraie valeur serveur (jamais pour un null de démarrage).

export const DB_ROOT = "msdn/v3";
export const PENDING_TTL_MS = 15 * 60 * 1000;

// kind -> { limit, counter, label }
export const QUOTAS = {
  proof: { limit: 20, counter: "photoQuota", label: "photos de preuve" },
  proofvideo: { limit: 10, counter: "videoQuota", label: "vidéos de preuve" },
  voice: { limit: 30, counter: "voiceQuota", label: "messages vocaux" },
  product: { limit: 8, counter: "productQuota", label: "photos de produits" },
  campaign: { limit: 8, counter: "campaignQuota", label: "visuels de campagne" }
};

// Anciennes réservations (version précédente) : { status, quotaKey } sans « kind ».
const LEGACY_KIND = { productQuota: "product", campaignQuota: "campaign" };
const kindOf = (e) => (e && (e.kind || LEGACY_KIND[e.quotaKey])) || "";

export function countActive(map, kind, now = Date.now()) {
  if (!map || typeof map !== "object") return 0;
  let n = 0;
  for (const e of Object.values(map)) {
    if (!e || typeof e !== "object" || kindOf(e) !== kind) continue;
    if (e.status === "complete") n++;
    else if (e.status === "pending" && now - (Number(e.createdAt) || 0) < PENDING_TTL_MS) n++;
  }
  return n;
}

// Retire les entrées inutiles (libérées, pendantes expirées, illisibles).
function cleaned(cur, now) {
  const out = {};
  if (!cur || typeof cur !== "object") return out;
  for (const [k, e] of Object.entries(cur)) {
    if (!e || typeof e !== "object") continue;
    if (e.status === "released") continue;
    if (e.status === "pending" && now - (Number(e.createdAt) || 0) >= PENDING_TTL_MS) continue;
    out[k] = e;
  }
  return out;
}

const dayRef = (db, uid, day) => db.ref(`${DB_ROOT}/mediaReservations/${uid}/${day}`);

async function mirror(db, uid, day, kind, map, now) {
  const q = QUOTAS[kind];
  if (!q) return;
  try { await db.ref(`${DB_ROOT}/${q.counter}/${uid}/${day}`).set(countActive(map, kind, now)); }
  catch (e) { /* copie purement informative : ne doit jamais bloquer un envoi */ }
}

// Réserve une place. Retourne { ok:true, reservationId } ou { ok:false, used, limit, label }.
export async function reserve(db, { uid, day, kind, id, now = Date.now() }) {
  const q = QUOTAS[kind];
  if (!q) throw new Error("Type de quota inconnu : " + kind);
  const tx = await dayRef(db, uid, day).transaction((cur) => {
    const map = cleaned(cur, now);
    if (countActive(map, kind, now) >= q.limit) return undefined; // vraie valeur serveur → refus
    map[id] = { kind, status: "pending", createdAt: now };
    return map;
  });
  if (!tx.committed) {
    return { ok: false, used: countActive(tx.snapshot?.val(), kind, now), limit: q.limit, label: q.label };
  }
  await mirror(db, uid, day, kind, tx.snapshot.val(), now);
  return { ok: true, reservationId: id };
}

// operation : "complete" (opération réussie) ou "release" (échec / annulation).
// Retourne { state: "completed" | "released" | "already" | "missing" }.
export async function settle(db, { uid, day, id, operation, now = Date.now() }) {
  let state = "missing", kind = "";
  const tx = await dayRef(db, uid, day).transaction((cur) => {
    state = "missing"; kind = "";
    if (cur === null || typeof cur !== "object") return cur; // null de démarrage : le SDK relit la vraie valeur
    const e = cur[id];
    if (!e || typeof e !== "object") return cur;
    kind = kindOf(e);
    if (operation === "complete") {
      if (e.status === "complete") { state = "already"; return cur; }
      state = "completed";
      return { ...cur, [id]: { ...e, status: "complete", updatedAt: now } };
    }
    if (e.status === "complete") { state = "already"; return cur; } // une opération réussie ne se libère pas
    state = "released";
    const next = { ...cur }; delete next[id];
    return Object.keys(next).length ? next : null;
  });
  if (kind && tx.committed) await mirror(db, uid, day, kind, tx.snapshot.val(), now);
  return { state };
}

// Efface les réservations et copies des jours précédents (garde 3 jours). Facultatif, jamais bloquant.
export async function purgeOldDays(db, uid, today) {
  try {
    const keep = new Set();
    const t = Date.parse(today + "T00:00:00Z");
    for (let i = 0; i < 3; i++) keep.add(new Date(t - i * 86400000).toISOString().slice(0, 10));
    for (const node of ["mediaReservations", ...Object.values(QUOTAS).map((q) => q.counter)]) {
      const snap = await db.ref(`${DB_ROOT}/${node}/${uid}`).get();
      const v = snap.val();
      if (!v || typeof v !== "object") continue;
      for (const d of Object.keys(v)) if (!keep.has(d)) await db.ref(`${DB_ROOT}/${node}/${uid}/${d}`).remove();
    }
  } catch (e) { /* ignoré */ }
}

// Date locale du Niger (UTC+01:00) : le quota se renouvelle à minuit local.
export const localDay = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Niamey", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
