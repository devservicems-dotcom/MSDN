import { describe, it, expect } from "vitest";
import { promotionDiscount } from "@/lib/promotion-logic";
import type { Promotion } from "@/lib/promotion-logic";
const promotion: Promotion = {
  id: "p",
  sellerUid: "seller",
  code: "TEST10",
  percent: 10,
  startsAt: 1000,
  endsAt: 2000,
  maxUses: 1,
  active: true,
  productIds: ["ebook"],
};
const cart = [
  {
    productId: "ebook",
    sellerUid: "seller",
    title: "E",
    unitPrice: 5000,
    quantity: 1,
    type: "ebook" as const,
  },
];
describe("server coupon eligibility", () => {
  it("applies 10 percent to an eligible 5000 FCFA item", () => {
    expect(promotionDiscount(promotion, cart, 1500)).toBe(500);
  });
  it("does not apply outside its date range", () => {
    expect(promotionDiscount(promotion, cart, 999)).toBe(0);
    expect(promotionDiscount(promotion, cart, 2000)).toBe(0);
  });
  it("does not exceed the usage limit", () => {
    expect(promotionDiscount(promotion, cart, 1500, 1)).toBe(0);
  });
  it("does not discount another seller", () => {
    expect(
      promotionDiscount(
        promotion,
        cart.map((i) => Object.assign({}, i, { sellerUid: "another" })),
        1500,
      ),
    ).toBe(0);
  });
});
