import { describe, expect, it } from "vitest";
import {
  isNigerPhone,
  meanRequest,
  meansFor,
  methodAllowed,
  phoneProblem,
} from "@/lib/payment-means";

describe("moyens de paiement MS CHOP", () => {
  it("MyNITA et AmanaTa n'acceptent que les numéros du Niger (+227)", () => {
    expect(phoneProblem("mynita", "+227 90 00 00 00")).toBeNull();
    expect(phoneProblem("amanata", "90000000")).toBeNull();
    expect(phoneProblem("mynita", "+229 90 00 00 00")).toMatch(/Niger/u);
    expect(phoneProblem("amanata", "+225 07 00 00 00 00")).toMatch(/Niger/u);
    expect(isNigerPhone("22790000000")).toBe(true);
    expect(isNigerPhone("+22890000000")).toBe(false);
  });

  it("Mobile Money accepte les numéros des autres pays africains", () => {
    expect(phoneProblem("mobile_money", "+229 90 00 00 00")).toBeNull();
    expect(phoneProblem("mobile_money", "+225 07 00 00 00 00")).toBeNull();
    expect(phoneProblem("mobile_money", "123")).not.toBeNull();
  });

  it("la carte bancaire est supprimée", () => {
    expect(methodAllowed("bank_card")).toBe(false);
    expect(methodAllowed("nita_transfert")).toBe(true);
    expect(meansFor(["komipay", "moneyfusion"])).toEqual(["mobile_money", "mynita", "amanata"]);
    expect(meansFor(["komipay"])).toEqual(["mynita", "amanata"]);
    expect(meanRequest("mynita")).toEqual({ provider: "komipay", komipayMethod: "nita_transfert" });
    expect(meanRequest("mobile_money")).toEqual({ provider: "moneyfusion" });
  });
});
