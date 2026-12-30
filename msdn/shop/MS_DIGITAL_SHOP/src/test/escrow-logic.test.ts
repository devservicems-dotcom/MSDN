import { describe, expect, it } from "vitest";
import { escrowTotals, isReleased } from "@/lib/escrow-logic";

const DAY = 86_400_000;
const now = 100 * DAY;
describe("séquestre vendeur", () => {
  it("garde une commande non payée hors du solde", () => {
    expect(escrowTotals([{ status: "pending_payment", total: 5000, createdAt: 0 }], now)).toEqual({
      held: 0,
      released: 0,
    });
  });
  it("bloque un produit physique tant qu'il n'est pas expédié", () => {
    expect(
      isReleased(
        { status: "paid", total: 1, createdAt: 0, paidAt: 0, items: [{ type: "physique" }] },
        now,
      ),
    ).toBe(false);
  });
  it("libère un produit physique 7 jours après l'expédition", () => {
    const o = {
      status: "paid",
      total: 1,
      createdAt: 0,
      items: [{ type: "physique" }],
      shipping: { shippedAt: now - 7 * DAY },
    };
    expect(isReleased(o, now)).toBe(true);
    expect(isReleased({ ...o, shipping: { shippedAt: now - 6 * DAY } }, now)).toBe(false);
  });
  it("libère un ebook 3 jours après le paiement", () => {
    expect(
      isReleased(
        {
          status: "paid",
          total: 1,
          createdAt: 0,
          paidAt: now - 3 * DAY,
          items: [{ type: "ebook" }],
        },
        now,
      ),
    ).toBe(true);
    expect(
      isReleased(
        {
          status: "paid",
          total: 1,
          createdAt: 0,
          paidAt: now - 2 * DAY,
          items: [{ type: "ebook" }],
        },
        now,
      ),
    ).toBe(false);
  });
  it("libère immédiatement quand l'acheteur confirme la réception", () => {
    expect(
      isReleased(
        {
          status: "delivered",
          total: 1,
          createdAt: 0,
          items: [{ type: "physique" }],
          buyerConfirmedAt: now,
        },
        now,
      ),
    ).toBe(true);
  });
  it("retire la commission affiliée du solde vendeur sans changer le total payé", () => {
    const order = {
      status: "paid",
      total: 10_000,
      sellerNetTotal: 9_500,
      createdAt: 0,
      paidAt: now - 3 * DAY,
      items: [{ type: "ebook" }],
    };
    expect(escrowTotals([order], now)).toEqual({ held: 0, released: 9_500 });
  });
  it("un vendeur qui marque « livrée » lui-même ne débloque rien", () => {
    expect(
      isReleased(
        { status: "delivered", total: 1, createdAt: 0, paidAt: now, items: [{ type: "physique" }] },
        now,
      ),
    ).toBe(false);
  });
});
