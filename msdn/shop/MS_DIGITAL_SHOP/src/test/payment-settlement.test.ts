import { describe, expect, it } from "vitest";
import { expirePayment, failPayment, insertOrders, settleVerifiedPayment } from "@/lib/payment-settlement";
import type { ShopOrder, ShopPaymentState } from "@/lib/payment-settlement";
import type { PaymentRecord } from "@/lib/payment-logic";

function payment(purpose: PaymentRecord["purpose"]): PaymentRecord {
  return {
    id: "pay-1",
    uid: "buyer",
    purpose,
    provider: "moneyfusion",
    amount: purpose === "verified_badge" ? 10_000 : 2000,
    currency: "XOF",
    status: "pending",
    items: [],
    phone: "",
    address: "",
    email: "",
    createdAt: Date.UTC(2026, 10, 30),
    expiresAt: Date.UTC(2026, 10, 30) + 1_800_000,
  };
}
describe("idempotent verified payment settlement", () => {
  it("expires unpaid payments and releases their linked orders", () => {
    const order: ShopOrder = {
      id: "pay-1-seller",
      paymentId: "pay-1",
      buyerUid: "buyer",
      buyerEmail: "",
      sellerUid: "seller",
      items: [],
      total: 2000,
      phone: "",
      address: "",
      paymentProvider: "moneyfusion",
      status: "pending_payment",
      createdAt: Date.UTC(2026, 10, 30),
    };
    const state: ShopPaymentState = {
      payments: { buyer: { "pay-1": { ...payment("cart"), expiresAt: 1000 } } },
      buyerOrders: { buyer: { "pay-1-seller": order } },
      checkoutLocks: { buyer: { paymentId: "pay-1", expiresAt: 1000 } },
      inventory: { ebook: { "pay-1": { quantity: 1, expiresAt: 1000 } } },
    };
    expect(expirePayment(state, "buyer", "pay-1", 1001)).toBe(true);
    expect(state.payments?.buyer?.["pay-1"]?.status).toBe("failed");
    expect(state.buyerOrders?.buyer?.["pay-1-seller"]?.status).toBe("expired");
    expect(state.checkoutLocks?.buyer).toBeUndefined();
    expect(state.inventory?.ebook?.["pay-1"]).toBeUndefined();
  });

  it("releases reserved stock and checkout locks on an explicitly verified provider failure", () => {
    const state: ShopPaymentState = {
      payments: { buyer: { "pay-1": { ...payment("cart"), provider: "komipay" } } },
      checkoutLocks: { buyer: { paymentId: "pay-1", expiresAt: 9999 } },
      inventory: { ebook: { "pay-1": { quantity: 1, expiresAt: 9999 } } },
    };
    expect(failPayment(state, "buyer", "pay-1", 100, "KomiPay confirme un refus.")).toBe(true);
    expect(state.payments?.buyer?.["pay-1"]?.status).toBe("failed");
    expect(state.checkoutLocks?.buyer).toBeUndefined();
    expect(state.inventory?.ebook?.["pay-1"]).toBeUndefined();
    expect(state.entitlements?.buyer).toBeUndefined();
  });

  it("never renews a badge twice for a repeated callback", () => {
    const state: ShopPaymentState = { payments: { buyer: { "pay-1": payment("verified_badge") } } };
    const now = Date.UTC(2026, 10, 30);
    expect(settleVerifiedPayment(state, "buyer", "pay-1", now, "provider-tx")).toBe(true);
    expect(settleVerifiedPayment(state, "buyer", "pay-1", now + 10_000, "provider-tx")).toBe(false);
    expect(state.badges?.["buyer"]?.expiresAt).toBe(Date.UTC(2027, 10, 30));
  });
  it("records the confirmed 2000 FCFA shop entitlement", () => {
    const state: ShopPaymentState = { payments: { buyer: { "pay-1": payment("shop_creation") } } };
    settleVerifiedPayment(state, "buyer", "pay-1", Date.UTC(2026, 10, 30), "provider-tx");
    expect(state.entitlements?.["buyer"]?.shopCreation).toEqual({
      amount: 2000,
      status: "paid",
      paymentId: "pay-1",
    });
  });
  it("mirrors orders once and grants the library only during settlement", () => {
    const order = {
      ...payment("cart"),
      items: [
        {
          productId: "ebook",
          sellerUid: "seller",
          title: "Ebook",
          type: "ebook" as const,
          unitPrice: 2000,
          quantity: 1,
        },
      ],
    };
    const state: ShopPaymentState = { payments: { buyer: { "pay-1": order } } };
    insertOrders(state, order);
    expect(state.library).toBeUndefined();
    settleVerifiedPayment(state, "buyer", "pay-1", 1000, "provider-tx");
    expect(state.library?.["buyer"]?.["ebook"]?.active).toBe(true);
    expect(state.buyerOrders?.["buyer"]?.["pay-1-seller"]?.status).toBe("paid");
    expect(state.sellerOrders?.["seller"]?.["pay-1-seller"]?.status).toBe("paid");
  });
});

describe("sales privacy", () => {
  it("never keeps a sales counter on the public product record", () => {
    const state: ShopPaymentState = {
      payments: {
        buyer: {
          "pay-1": {
            ...payment("cart"),
            items: [
              { productId: "p1", sellerUid: "seller", title: "Livre", unitPrice: 1000, type: "ebook", quantity: 2 },
            ],
          },
        },
      },
      products: {
        p1: {
          id: "p1", sellerUid: "seller", storeName: "S", title: "Livre", description: "", type: "ebook",
          category: "", price: 1000, destinations: { shop: true, marketplace: false, ebooks: false },
          active: true, createdAt: 1, updatedAt: 1, soldCount: 3,
        },
      },
    };
    expect(settleVerifiedPayment(state, "buyer", "pay-1", 5000, "tx")).toBe(true);
    expect(state.products?.["p1"]).not.toHaveProperty("soldCount");
    // A second confirmation of the same payment changes nothing.
    expect(settleVerifiedPayment(state, "buyer", "pay-1", 6000, "tx")).toBe(false);
    expect(state.products?.["p1"]).not.toHaveProperty("soldCount");
  });
});
