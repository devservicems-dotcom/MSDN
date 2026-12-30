// Séquestre MS Digital Shop : l'argent du client reste sous le contrôle de la plateforme
// jusqu'à la livraison. Le vendeur ne peut retirer qu'une commande libérée.
export const ESCROW_DIGITAL_DAYS = 3;
export const ESCROW_PHYSICAL_DAYS = 7;
const DAY = 86_400_000;

export interface EscrowOrder {
  status: string;
  total: number;
  sellerNetTotal?: number | undefined;
  createdAt: number;
  paidAt?: number | undefined;
  items?: Array<{ type?: string | undefined }> | null | undefined;
  shipping?: { shippedAt: number } | null | undefined;
  buyerConfirmedAt?: number | undefined;
  // Une réclamation ouverte gèle les fonds jusqu'à la décision de l'administrateur.
  claim?: { status?: string | undefined } | null | undefined;
}

export function hasPhysical(order: EscrowOrder): boolean {
  return (order.items ?? []).some((i) => i.type === "physique");
}

// Date de libération des fonds, ou null tant que la condition n'est pas remplie.
export function releaseDate(order: EscrowOrder): number | null {
  if (order.status !== "paid" && order.status !== "delivered") {
    return null;
  }
  if (order.claim?.status === "open") {
    return null;
  }
  if (order.buyerConfirmedAt !== undefined) {
    return order.buyerConfirmedAt;
  }
  if (hasPhysical(order)) {
    const shippedAt = order.shipping?.shippedAt ?? 0;
    return shippedAt > 0 ? shippedAt + ESCROW_PHYSICAL_DAYS * DAY : null;
  }
  return (order.paidAt ?? order.createdAt) + ESCROW_DIGITAL_DAYS * DAY;
}

export function isReleased(order: EscrowOrder, now: number): boolean {
  const at = releaseDate(order);
  return at !== null && at <= now;
}

export interface EscrowTotals {
  held: number;
  released: number;
}

export function escrowTotals(orders: Array<EscrowOrder>, now: number): EscrowTotals {
  let held = 0;
  let released = 0;
  for (const o of orders) {
    if (o.status !== "paid" && o.status !== "delivered") {
      continue;
    }
    const sellerNet = Math.max(0, o.sellerNetTotal ?? o.total);
    if (isReleased(o, now)) {
      released += sellerNet;
    } else {
      held += sellerNet;
    }
  }
  return { held, released };
}
