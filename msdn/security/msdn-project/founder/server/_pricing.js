// Prix d'une offre avec promotion (cahier §7). Pur : ne lit ni n'écrit rien.
// Règles : promotion active seulement pendant sa période ; prix réduit explicite OU pourcentage ;
// une promotion invalide (prix non inférieur, pourcentage hors 1–90) est ignorée. Jamais de prix négatif.

export function effectivePrice(offer, now = Date.now()) {
  const normal = Math.floor(Number(offer?.price));
  if (!Number.isSafeInteger(normal) || normal <= 0) return { price: 0, normal: 0, promo: false, reason: "PRICE_INVALID" };
  const p = offer?.promo;
  if (!p || p.enabled !== true) return { price: normal, normal, promo: false };
  const start = Number(p.startsAt), end = Number(p.endsAt);
  if (Number.isFinite(start) && now < start) return { price: normal, normal, promo: false, reason: "NOT_STARTED" };
  if (Number.isFinite(end) && now > end) return { price: normal, normal, promo: false, reason: "ENDED" };

  let promoPrice = null, percent = null;
  if (Number.isSafeInteger(Number(p.promoPrice)) && Number(p.promoPrice) > 0 && Number(p.promoPrice) < normal) {
    promoPrice = Number(p.promoPrice);
  } else if (Number.isSafeInteger(Number(p.percent)) && Number(p.percent) >= 1 && Number(p.percent) <= 90) {
    percent = Number(p.percent);
    promoPrice = Math.floor((normal * (100 - percent)) / 100);
  }
  if (promoPrice === null || promoPrice <= 0) return { price: normal, normal, promo: false, reason: "PROMO_INVALID" };
  return { price: promoPrice, normal, promo: true, percent: percent ?? Math.round((1 - promoPrice / normal) * 100), endsAt: Number.isFinite(end) ? end : null };
}
