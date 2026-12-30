import type { CartItem } from "./shop-logic";
export interface Promotion {
  id: string;
  sellerUid: string;
  code: string;
  percent: number;
  startsAt: number;
  endsAt: number;
  maxUses: number;
  active: boolean;
  productIds: Array<string>;
}
export function promotionDiscount(
  promo: Promotion | null | undefined,
  items: Array<CartItem>,
  now: number,
  used = 0,
): number {
  if (
    promo === null ||
    promo === undefined ||
    !promo.active ||
    now < promo.startsAt ||
    now >= promo.endsAt ||
    (promo.maxUses > 0 && used >= promo.maxUses)
  ) {
    return 0;
  }
  if (!Number.isSafeInteger(promo.percent) || promo.percent < 1 || promo.percent > 100) {
    return 0;
  }
  const eligible = items.filter(
    (i) =>
      i.sellerUid === promo.sellerUid &&
      (promo.productIds.length === 0 || promo.productIds.includes(i.productId)),
  );
  return Math.floor(
    (eligible.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0) * promo.percent) / 100,
  );
}
