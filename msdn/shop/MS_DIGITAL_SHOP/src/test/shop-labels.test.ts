import { describe, expect, it } from "vitest";
import { orderNumber, paymentStatusLabel, providerLabel } from "@/lib/shop-labels";

describe("shop labels", () => {
  it("gives two orders of the same shop different numbers", () => {
    const seller = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
    expect(orderNumber(`aaaa-bbbb-3fd84364-${seller}`)).toBe("3fd84364");
    expect(orderNumber(`aaaa-bbbb-e2a3f79b-${seller}`)).toBe("e2a3f79b");
  });
  it("keeps the end of an id that has no seller part", () => {
    expect(orderNumber("abcdefghijkl")).toBe("efghijkl");
  });
  it("never shows an unverified payment as confirmed", () => {
    expect(paymentStatusLabel("initiation_unknown")).toBe("À vérifier");
    expect(paymentStatusLabel("something_new")).toBe("En attente");
    // Owner rule (Dec. 2026): no payment partner name is shown to users.
    expect(providerLabel("moneyfusion")).toBe("Mobile Money");
    expect(providerLabel("komipay")).toBe("MyNITA / AmanaTa");
  });
});
