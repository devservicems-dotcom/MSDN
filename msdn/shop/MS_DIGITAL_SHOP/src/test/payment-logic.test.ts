import { describe, expect, it } from "vitest";
import {
  amountForPurpose,
  evidenceIsFailed,
  evidenceMatches,
  formatCardForKomiPay,
  normalizeCardExpiry,
  PAYMENT_EXPIRY_MS,
  renewBadge,
  serverCart,
} from "@/lib/payment-logic";
import type { PaymentRecord } from "@/lib/payment-logic";
import type { Product } from "@/lib/shop-logic";
const product: Product = {
  id: "p",
  sellerUid: "seller",
  storeName: "Boutique",
  title: "Ebook",
  description: "",
  type: "ebook",
  category: "Ebooks",
  price: 5000,
  destinations: { shop: true, ebooks: false, marketplace: false },
  active: true,
  createdAt: 0,
  updatedAt: 0,
};
const payment: PaymentRecord = {
  id: "payment",
  uid: "buyer",
  purpose: "verified_badge",
  provider: "moneyfusion",
  amount: 10_000,
  currency: "XOF",
  status: "pending",
  items: [],
  phone: "",
  address: "",
  email: "",
  createdAt: 0,
  expiresAt: 0,
  providerToken: "provider-token",
};
describe("server pricing", () => {
  it("expires every pending payment after exactly 30 minutes", () => {
    expect(PAYMENT_EXPIRY_MS).toBe(30 * 60 * 1000);
  });

  it("charges 2000 FCFA for shop creation", () => {
    expect(amountForPurpose("shop_creation", [])).toBe(2000);
  });
  it("charges 10000 FCFA for the annual badge", () => {
    expect(amountForPurpose("verified_badge", [])).toBe(10_000);
  });
  it("reads item prices from the catalogue instead of the browser", () => {
    expect(serverCart([{ productId: "p", quantity: 9 }], { p: product })[0]?.unitPrice).toBe(5000);
  });
  it("refuses a blocked product", () => {
    expect(() =>
      serverCart([{ productId: "p", quantity: 1 }], {
        p: { ...product, moderationStatus: "blocked" },
      }),
    ).toThrow();
  });
  it("requires a useful brief before an online service can be ordered", () => {
    const service: Product = { ...product, type: "service", title: "Création de logo" };
    expect(() => serverCart([{ productId: "p", quantity: 1 }], { p: service })).toThrow(/Précisez votre besoin/u);
    expect(serverCart([{ productId: "p", quantity: 1, serviceBrief: "Logo pour une boutique de vêtements" }], { p: service })[0]?.serviceBrief).toBe("Logo pour une boutique de vêtements");
  });
  it("keeps a clothing item physical so stock and shipping rules apply", () => {
    const pants: Product = { ...product, type: "physique", title: "Pantalon Cargo", category: "Vêtements/pantalon", stock: 3, shippingFee: 500 };
    expect(serverCart([{ productId: "p", quantity: 2 }], { p: pants })[0]?.quantity).toBe(2);
  });
});
describe("payment evidence", () => {
  const good = {
    status: "paid",
    amount: 10_000,
    currency: "XOF",
    token: "provider-token",
    orderId: "payment",
    uid: "buyer",
  };
  it("requires the exact 10000 FCFA badge payment", () => {
    expect(evidenceMatches(payment, good)).toBe(true);
    expect(evidenceMatches(payment, { ...good, amount: 9999 })).toBe(false);
  });
  it("requires the stored provider token and buyer", () => {
    expect(evidenceMatches(payment, { ...good, token: "other" })).toBe(false);
    expect(evidenceMatches(payment, { ...good, uid: "other" })).toBe(false);
  });
  it("never treats pending as paid", () => {
    expect(evidenceMatches(payment, { ...good, status: "pending" })).toBe(false);
  });
  it("recognizes KomiPay terminal failure states in French and English", () => {
    for (const status of ["FAILED", "FAILURE", "ECHEC", "ÉCHEC", "REJECTED", "CANCELLED", "CANCELED"]) {
      expect(evidenceIsFailed({ ...good, status })).toBe(true);
    }
    expect(evidenceIsFailed({ ...good, status: "ATTENTE" })).toBe(false);
  });
  it("grants one year for the confirmed badge", () => {
    expect(renewBadge(undefined, Date.UTC(2026, 10, 30)).expiresAt).toBe(Date.UTC(2027, 10, 30));
  });
  it("validates KomiPay B2C card format (Luhn) and expiry", () => {
    expect(formatCardForKomiPay("4242 4242 4242 4242")).toBe("4242-4242-4242-4242");
    expect(formatCardForKomiPay("4242 4242 4242 4243")).toBe("");
    expect(normalizeCardExpiry("12/2030", new Date(2026, 5, 1))).toBe("12/30");
    expect(normalizeCardExpiry("01/2020", new Date(2026, 5, 1))).toBe("");
  });
  it("matches KomiPay B2C card evidence using netAmount or reference_externe", () => {
    const komiPayment: PaymentRecord = {
      id: "pay-komi-card-1",
      uid: "u1",
      purpose: "cart",
      provider: "komipay",
      komipayMethod: "bank_card",
      amount: 9500,
      currency: "XOF",
      status: "pending",
      items: [],
      phone: "+22790000000",
      address: "",
      email: "a@b.c",
      createdAt: 1,
      expiresAt: 2,
      providerReference: "KP-REF-123",
    };
    expect(
      evidenceMatches(komiPayment, {
        status: "SUCCES",
        amount: 10_000,
        netAmount: 9500,
        currency: "XOF",
        token: "KP-REF-123",
      }),
    ).toBe(true);
    expect(
      evidenceMatches(komiPayment, {
        status: "COMPLETED",
        amount: 9500,
        currency: "XOF",
        token: "pay-komi-card-1",
      }),
    ).toBe(true);
    expect(
      evidenceMatches(komiPayment, {
        status: "ATTENTE",
        amount: 10_000,
        netAmount: 9500,
        currency: "XOF",
        token: "KP-REF-123",
      }),
    ).toBe(false);
  });
});
