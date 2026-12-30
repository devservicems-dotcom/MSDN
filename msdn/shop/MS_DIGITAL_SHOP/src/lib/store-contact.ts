export const DELIVERY_LABEL = new Map([
  ["delivery", "Livraison à domicile possible"],
  ["pickup", "Retrait sur place uniquement"],
  ["both", "Livraison ou retrait sur place"],
  ["none", "Aucune livraison physique (produits numériques)"],
]);

// Construit un lien WhatsApp (wa.me) à partir d'un numéro saisi librement.
// WhatsApp exige l'indicatif du pays : un numéro local du Niger (8 chiffres) reçoit le 227,
// et le préfixe international « 00 » est retiré.
export function whatsappLink(raw: string): string {
  const digits = raw.replaceAll(/\D/gu, "").replace(/^00/u, "");
  if (digits === "") {
    return "";
  }
  return `https://wa.me/${digits.length === 8 ? `227${digits}` : digits}`;
}

export function telLink(raw: string): string {
  const cleaned = raw.replaceAll(/[^\d+]/gu, "");
  return cleaned === "" ? "" : `tel:${cleaned}`;
}
