import { describe, expect, it } from "vitest";
import { addressProblem, cleanCoupon, MAX_ADDRESSES } from "@/lib/account-extras";

const ok = { label: "Maison", country: "Niger", city: "Niamey", details: "Rue du marché, près de la pharmacie" };

describe("saved addresses", () => {
  it("accepts a complete address", () => {
    expect(addressProblem(ok, 0)).toBe("");
  });
  it("asks for the missing part", () => {
    expect(addressProblem({ ...ok, city: "" }, 0)).toContain("ville");
    expect(addressProblem({ ...ok, country: "" }, 0)).toContain("pays");
  });
  it("stops at the maximum number of addresses", () => {
    expect(addressProblem(ok, MAX_ADDRESSES)).toContain("maximum");
  });
});

describe("coupon codes", () => {
  it("normalises a code", () => {
    expect(cleanCoupon(" promo10 ")).toBe("PROMO10");
  });
  it("rejects what cannot be a code", () => {
    expect(cleanCoupon("a")).toBe("");
    expect(cleanCoupon("code avec espace")).toBe("");
  });
});
