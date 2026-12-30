import { describe, expect, it } from "vitest";
import { cartProviderSupport, storeAccepts } from "@/lib/payment-availability";

describe("moyens de paiement du panier", () => {
  it("une boutique sans restriction accepte tout", () => {
    expect(storeAccepts(undefined, "komipay")).toBe(true);
  });
  it("un moyen refusé par une seule boutique est désactivé et la boutique est nommée", () => {
    const r = cartProviderSupport(
      ["komipay", "moneyfusion"],
      [
        { storeId: "a", name: "A", methods: ["komipay", "moneyfusion"] },
        { storeId: "b", name: "B", methods: ["KomiPay"] },
      ],
    );
    expect(r).toEqual([
      { provider: "komipay", available: true, blockedBy: [] },
      { provider: "moneyfusion", available: false, blockedBy: ["B"] },
    ]);
  });
});
