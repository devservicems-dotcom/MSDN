// Promotions d'offres (cahier §7). Logique pure, sans SDK.
// Une promotion ne s'applique que si : prix réduit entier, strictement inférieur au prix normal,
// date de début ET date de fin valides, et date courante dans la période (inclus).
// Fuseau : Afrique de l'Ouest (UTC+1), sans heure d'été.

const TZ = "+01:00";
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function dayStart(s) {
  if (!DAY_RE.test(String(s || ""))) return NaN;
  return Date.parse(`${s}T00:00:00${TZ}`);
}
function dayEnd(s) {
  if (!DAY_RE.test(String(s || ""))) return NaN;
  return Date.parse(`${s}T23:59:59${TZ}`);
}

// Renvoie le prix à payer maintenant, avec le détail. Ne modifie jamais l'offre.
export function priceFor(offer, now) {
  const normal = Number(offer?.price);
  const base = { price: normal, normalPrice: normal, promo: false, status: "none" };
  const promoPrice = Number(offer?.promoPrice);
  const hasPromo = offer?.promoPrice !== undefined && offer?.promoPrice !== null && offer?.promoPrice !== "" && offer?.promoPrice !== 0;
  if (!hasPromo) return base;
  if (!Number.isSafeInteger(normal) || normal <= 0) return base;
  if (!Number.isSafeInteger(promoPrice) || promoPrice <= 0 || promoPrice >= normal) return { ...base, status: "invalid" };
  const start = dayStart(offer.promoStart), end = dayEnd(offer.promoEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return { ...base, status: "invalid" };
  if (now < start) return { ...base, status: "upcoming" };
  if (now > end) return { ...base, status: "ended" };
  return { price: promoPrice, normalPrice: normal, promo: true, status: "active" };
}
