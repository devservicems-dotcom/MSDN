// Durée de vie des statuts, choisie par le Fondateur (publicSettings/statusRetention).
// statusHours : statuts des membres ; proHours : Statut Pro. Entre 1 heure et 30 jours, 24 h par défaut.
export const DEFAULT_STATUS_HOURS = 24;
export const MIN_STATUS_HOURS = 1;
export const MAX_STATUS_HOURS = 720;
export const STATUS_HOUR_CHOICES = [1, 6, 12, 24, 48, 168];
const HOUR_MS = 60 * 60 * 1000;

export function retentionHours(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < MIN_STATUS_HOURS || n > MAX_STATUS_HOURS) return DEFAULT_STATUS_HOURS;
  return Math.round(n);
}
export function retentionMs(settings, kind = "status") {
  const s = settings && typeof settings === "object" ? settings : {};
  return retentionHours(kind === "pro" ? s.proHours : s.statusHours) * HOUR_MS;
}
/** Valeurs à enregistrer, ou un message quand la durée demandée est hors limites. */
export function parseRetention(body) {
  const out = {};
  for (const key of ["statusHours", "proHours"]) {
    const n = Number(body?.[key]);
    if (!Number.isInteger(n) || n < MIN_STATUS_HOURS || n > MAX_STATUS_HOURS) {
      return { ok: false, message: "Durée invalide : choisis entre 1 heure et 30 jours (720 heures)." };
    }
    out[key] = n;
  }
  return { ok: true, value: out };
}
export async function readRetention(db, root = "msdn/v3") {
  try {
    return (await db.ref(`${root}/publicSettings/statusRetention`).get()).val() || {};
  } catch {
    return {};
  }
}
export function retentionLabel(hours) {
  const h = retentionHours(hours);
  if (h % 24 === 0 && h >= 48) return `${h / 24} jours`;
  return h === 1 ? "1 heure" : `${h} heures`;
}
