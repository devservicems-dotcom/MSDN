// Règles pures du suivi de livraison, des réclamations et de la sélection « meilleurs produits ».
// Partagées par l'interface, le serveur (/api/public/shop-orders) et les tests.
import { effectivePrice, sortedBy } from "./shop-logic";

export const SELLER_STEPS = ["preparing", "in_transit", "out_for_delivery"] as const;
export type SellerStep = (typeof SELLER_STEPS)[number];
export type TimelineStep = "paid" | SellerStep | "shipped" | "delivered";

export interface TrackingEvent {
  at: number;
  note?: string | undefined;
}

export const CLAIM_REASONS = [
  "Commande non reçue",
  "Produit non conforme",
  "Produit endommagé",
  "Fichier ou accès indisponible",
  "Autre problème",
] as const;
export type ClaimReason = (typeof CLAIM_REASONS)[number];
export type ClaimStatus = "open" | "resolved" | "rejected";

export interface OrderClaim {
  reason: string;
  details: string;
  status: ClaimStatus;
  createdAt: number;
  sellerReply?: string | undefined;
  sellerRepliedAt?: number | undefined;
  adminNote?: string | undefined;
  resolvedAt?: number | undefined;
}

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  open: "Réclamation en cours",
  resolved: "Réclamation résolue",
  rejected: "Réclamation refusée",
};

export interface TrackableOrder {
  status: string;
  createdAt: number;
  paidAt?: number | undefined;
  items?: Array<{ productId?: string | undefined; type?: string | undefined }> | null | undefined;
  downloads?: Record<string, number> | null | undefined;
  shipping?: { shippedAt: number } | null | undefined;
  tracking?: Partial<Record<SellerStep, TrackingEvent | undefined>> | null | undefined;
  buyerConfirmedAt?: number | undefined;
  claim?: (Pick<OrderClaim, "status"> & { reason?: string | undefined }) | null | undefined;
}

export interface TimelineEntry {
  step: TimelineStep;
  label: string;
  at: number | null;
  done: boolean;
  note?: string;
}

const LABELS: Record<TimelineStep, string> = {
  paid: "Paiement confirmé",
  preparing: "Préparation du colis",
  shipped: "Colis expédié",
  in_transit: "En cours d’acheminement",
  out_for_delivery: "En cours de livraison",
  delivered: "Commande reçue",
};

export const SELLER_STEP_LABEL: Record<SellerStep, string> = {
  preparing: LABELS.preparing,
  in_transit: LABELS.in_transit,
  out_for_delivery: LABELS.out_for_delivery,
};

function isPaid(order: TrackableOrder): boolean {
  return order.status === "paid" || order.status === "delivered";
}

function isPhysical(order: TrackableOrder): boolean {
  return (order.items ?? []).some((item) => item.type === "physique");
}

// Étapes du suivi, dans l'ordre. Une commande numérique n'a que paiement puis réception.
export function trackingTimeline(order: TrackableOrder): Array<TimelineEntry> {
  const paid = isPaid(order);
  const deliveredAt = order.buyerConfirmedAt ?? null;
  const first: TimelineEntry = {
    step: "paid",
    label: LABELS.paid,
    at: paid ? (order.paidAt ?? order.createdAt) : null,
    done: paid,
  };
  const claimIsOpen = order.claim?.status === "open";
  const receiptIsDisputed = claimIsOpen && order.claim?.reason === "Commande non reçue";
  const last: TimelineEntry = {
    step: "delivered",
    label: receiptIsDisputed ? "Réception contestée" : claimIsOpen ? "Réclamation en cours" : LABELS.delivered,
    at: deliveredAt,
    done: deliveredAt !== null || order.status === "delivered",
  };
  if (!isPhysical(order)) {
    return [first, last];
  }
  const event = (step: SellerStep): TimelineEntry => {
    const found = order.tracking?.[step];
    const entry: TimelineEntry = {
      step,
      label: LABELS[step],
      at: found?.at ?? null,
      done: found !== undefined,
    };
    if (found?.note !== undefined && found.note !== "") {
      entry.note = found.note;
    }
    return entry;
  };
  const shippedAt = order.shipping?.shippedAt ?? null;
  const entries: Array<TimelineEntry> = [
    first,
    event("preparing"),
    { step: "shipped", label: LABELS.shipped, at: shippedAt, done: shippedAt !== null },
    event("in_transit"),
    event("out_for_delivery"),
    last,
  ];
  // Une étape plus avancée valide les étapes précédentes, même sans date.
  let reached = false;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry === undefined) {
      continue;
    }
    if (entry.done) {
      reached = true;
    } else if (reached) {
      entry.done = true;
    }
  }
  return entries;
}

// Le vendeur prépare avant l'expédition ; les étapes de transport exigent un colis expédié.
export function canSetSellerStep(order: TrackableOrder, step: SellerStep): boolean {
  if (order.status !== "paid" || !isPhysical(order) || order.buyerConfirmedAt !== undefined) {
    return false;
  }
  if (order.tracking?.[step] !== undefined) {
    return false;
  }
  const shipped = order.shipping !== undefined && order.shipping !== null;
  return step === "preparing" ? !shipped : shipped;
}

export const CLAIM_WINDOW_DAYS = 14;
const DAY = 86_400_000;

// Une réclamation par commande payée, dans les 14 jours suivant le paiement.
export function canOpenClaim(order: TrackableOrder, now: number): boolean {
  if (!isPaid(order) || (order.claim !== undefined && order.claim !== null)) {
    return false;
  }
  return now - (order.paidAt ?? order.createdAt) <= CLAIM_WINDOW_DAYS * DAY;
}

/** Once the buyer has confirmed receipt, a non-receipt claim is not a valid reason. */
export function canUseClaimReason(order: TrackableOrder, reason: ClaimReason): boolean {
  if (reason !== "Commande non reçue") return true;
  return (order.buyerConfirmedAt ?? 0) <= 0 && order.status !== "delivered";
}

/** Every digital line must have a server-recorded successful download before receipt is confirmed. */
export function areDigitalFilesDownloaded(order: TrackableOrder): boolean {
  const digitalItems = (order.items ?? []).filter((item) =>
    ["ebook", "fichier", "formation"].includes(item.type ?? ""),
  );
  return digitalItems.every((item) =>
    item.productId !== undefined && (order.downloads?.[item.productId] ?? 0) > 0,
  );
}

export interface RankableProduct {
  id: string;
  sellerUid: string;
  price: number;
  promoPrice?: number | null | undefined;
  image?: string | undefined;
  active: boolean;
  createdAt: number;
  moderationStatus?: string | undefined;
  destinations: { shop: boolean };
}

// Meilleurs produits de la page de présentation : vendeur vérifié, vraie promotion et photo
// d'abord, puis les plus récents. Jamais plus de `limit` produits.
export function bestProducts<T extends RankableProduct>(
  products: Array<T>,
  verifiedSellers: ReadonlySet<string>,
  limit = 4,
): Array<T> {
  const score = (product: T): number =>
    (verifiedSellers.has(product.sellerUid) ? 4 : 0) +
    (effectivePrice(product) < product.price ? 2 : 0) +
    (product.image !== undefined && product.image !== "" ? 3 : 0);
  return sortedBy(
    products.filter(
      (product) =>
        product.active && product.destinations.shop && product.moderationStatus !== "blocked",
    ),
    (a, b) => score(b) - score(a) || b.createdAt - a.createdAt,
  ).slice(0, Math.max(0, limit));
}
