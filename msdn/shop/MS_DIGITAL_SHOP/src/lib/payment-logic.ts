import {
  badgeExpiresAt,
  cartShipping,
  effectivePrice,
  SHOP_CREATION_PRICE,
  textOr,
  VERIFIED_BADGE_PRICE,
} from "./shop-logic";
import type { CartItem, Product, VerifiedBadge } from "./shop-logic";
import type { KomiPayMethod, PaymentPurpose, PaymentProvider } from "./shop-payment-client";

export const PAYMENT_EXPIRY_MS = 30 * 60 * 1000;

export interface AffiliateAllocation {
  amount: number;
  subtotal: number;
  rate: number;
  productTitles: Array<string>;
}

export interface PaymentRecord {
  id: string;
  uid: string;
  purpose: PaymentPurpose;
  provider: PaymentProvider;
  komipayMethod?: KomiPayMethod;
  amount: number;
  currency: "XOF";
  status: "pending" | "paid" | "failed" | "initiation_unknown";
  items: Array<CartItem>;
  phone: string;
  address: string;
  deliveryCountry?: string;
  deliveryRegion?: string;
  deliveryCity?: string;
  deliveryZone?: string;
  deliveryMode?: "courier" | "pickup";
  deliveryQuoteId?: string;
  courierFee?: number;
  email: string;
  payerName?: string;
  createdAt: number;
  expiresAt: number;
  redirectUrl?: string;
  redirectPortalAuth?: string;
  protocol3ds?: number;
  cardBrand?: string;
  codeAchat?: string;
  providerState?: string;
  providerMessage?: string;
  montantTotal?: number;
  montantTransaction?: number;
  commissionTotale?: number;
  providerToken?: string;
  providerReference?: string;
  verifiedAt?: number;
  providerTransaction?: string;
  emailSentAt?: number;
  emailStatus?: "sent" | "failed";
  emailError?: string;
  lastCheckedAt?: number;
  discount?: number;
  promotionId?: string;
  promotionSellerUid?: string;
  affiliateUid?: string;
  affiliateCode?: string;
  affiliateAllocations?: Record<string, AffiliateAllocation>;
}
export function serverCart(
  items: Array<{ productId: string; quantity: number; serviceBrief?: string | undefined }>,
  products: Record<string, Product>,
): Array<CartItem> {
  const seen = new Set<string>();
  return items.map((i) => {
    const p = products[i.productId];
    if (
      p === undefined ||
      !p.active ||
      !p.destinations.shop ||
      p.moderationStatus === "blocked" ||
      seen.has(i.productId)
    ) {
      throw new Error("Produit indisponible ou doublonné.");
    }
    seen.add(i.productId);
    const quantity = p.type === "physique" ? i.quantity : 1;
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new Error("Quantité invalide.");
    }
    const unitPrice = effectivePrice(p);
    if (!Number.isSafeInteger(unitPrice) || unitPrice < 0) {
      throw new Error("Prix du produit invalide.");
    }
    if (p.type === "physique" && p.stock !== undefined && p.stock !== null && quantity > p.stock) {
      throw new Error("Stock insuffisant.");
    }
    const fee = p.type === "physique" ? (p.shippingFee ?? 0) : 0;
    if (!Number.isSafeInteger(fee) || fee < 0 || fee > 1_000_000) {
      throw new Error("Frais de livraison invalides.");
    }
    const item: CartItem = {
      productId: p.id,
      sellerUid: p.sellerUid,
      title: p.title,
      unitPrice,
      quantity,
      type: p.type,
    };
    if (p.type === "service") {
      const brief = String(i.serviceBrief ?? "").trim().slice(0, 1500);
      if (brief.length < 10) throw new Error(`Précisez votre besoin pour le service « ${p.title} » (10 caractères minimum).`);
      item.serviceBrief = brief;
    }
    if (p.storeId !== undefined && p.storeId !== "") {
      item.storeId = p.storeId;
    }
    if (fee > 0) {
      item.shippingFee = fee;
    }
    if (p.type === "formation" && p.ticketingEnabled === true) {
      if (!p.eventDate || !p.eventLocation) throw new Error("Les informations de l’événement sont incomplètes.");
      item.ticketingEnabled = true;
      item.eventDate = p.eventDate;
      item.eventLocation = p.eventLocation;
    }
    return item;
  });
}
export function amountForPurpose(purpose: PaymentPurpose, items: Array<CartItem>): number {
  if (purpose === "shop_creation") {
    return SHOP_CREATION_PRICE;
  }
  if (purpose === "verified_badge") {
    return VERIFIED_BADGE_PRICE;
  }
  return items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0) + cartShipping(items);
}
export interface PaymentEvidence {
  status: string;
  amount: number;
  netAmount?: number;
  currency: string;
  token: string;
  orderId?: string;
  uid?: string;
  transaction?: string;
}
export function evidenceIdentifies(payment: PaymentRecord, evidence: PaymentEvidence): boolean {
  const amountOk =
    (Number.isSafeInteger(evidence.amount) && evidence.amount === payment.amount) ||
    (evidence.netAmount !== undefined &&
      Number.isSafeInteger(evidence.netAmount) &&
      evidence.netAmount === payment.amount);
  const expectedToken = payment.providerToken ?? payment.providerReference;
  const tokenOk =
    evidence.token.length > 0 &&
    (evidence.token === expectedToken ||
      (payment.provider === "komipay" && evidence.token === payment.id));
  return (
    amountOk &&
    evidence.currency === payment.currency &&
    tokenOk &&
    textOr(evidence.orderId, payment.id) === payment.id &&
    textOr(evidence.uid, payment.uid) === payment.uid
  );
}

export function evidenceMatches(payment: PaymentRecord, evidence: PaymentEvidence): boolean {
  const okStatus = ["paid", "success", "succes", "completed"].includes(
    evidence.status.toLowerCase(),
  );
  return okStatus && evidenceIdentifies(payment, evidence);
}

export function evidenceIsFailed(evidence: PaymentEvidence): boolean {
  const status = evidence.status
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replaceAll(/[\s_-]+/gu, " ");
  return [
    "failure",
    "failed",
    "no paid",
    "cancelled",
    "canceled",
    "rejected",
    "reject",
    "echec",
    "annule",
    "annulation",
  ].includes(status);
}

// Luhn check + hyphenated format expected by KomiPay B2C card API (XXXX-XXXX-XXXX-XXXX). Never stored.
export function formatCardForKomiPay(raw: string): string {
  const digits = raw.replaceAll(/\D/gu, "");
  if (digits.length < 13 || digits.length > 19) {
    return "";
  }
  let sum = 0;
  let doubleDigit = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (doubleDigit) {
      n *= 2;
      if (n > 9) {
        n -= 9;
      }
    }
    sum += n;
    doubleDigit = !doubleDigit;
  }
  if (sum % 10 !== 0) {
    return "";
  }
  return digits.replaceAll(/(\d{4})(?=\d)/gu, "$1-");
}

export function normalizeCardExpiry(raw: string, now = new Date()): string {
  const m = raw.trim().match(/^(0[1-9]|1[0-2])\s*\/\s*(\d{2}|\d{4})$/u);
  if (!m) {
    return "";
  }
  const mm = Number(m[1]);
  const rawYear = m[2] ?? "";
  const yyyy = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  if (yyyy < year || (yyyy === year && mm < month) || yyyy > year + 20) {
    return "";
  }
  return `${m[1]}/${String(yyyy).slice(-2)}`;
}

export function normalizeNigerPhone(raw: string): string {
  const s = raw.trim().replaceAll(/[\s().-]/gu, "");
  if (/^\+227\d{8}$/u.test(s)) {
    return s;
  }
  if (/^227\d{8}$/u.test(s)) {
    return `+${s}`;
  }
  if (/^\d{8}$/u.test(s)) {
    return `+227${s}`;
  }
  return s;
}

export function renewBadge(current: VerifiedBadge | undefined, verifiedAt: number): VerifiedBadge {
  const start = current?.status === "active" ? Math.max(verifiedAt, current.expiresAt) : verifiedAt;
  return {
    status: "active",
    startsAt:
      current?.status === "active" && current.expiresAt > verifiedAt
        ? current.startsAt
        : verifiedAt,
    expiresAt: badgeExpiresAt(start),
  };
}
