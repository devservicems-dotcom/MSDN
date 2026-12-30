import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("KomiPay status fallback source contract", () => {
  const source = readFileSync(resolve(process.cwd(), "src/lib/payment-providers.server.ts"), "utf8");
  it("tries the provider reference first and the MSDN external reference second", () => {
    expect(source).toMatch(/hasProviderRef[\s\S]*reference_transaction: rawProviderRef[\s\S]*reference_externe: payment\.id/);
  });
  it("retries an empty or unknown transaction state instead of treating it as settled", () => {
    expect(source).toMatch(/if \(!komiStatusLookupMiss\(d\)\) break/);
    expect(source).toMatch(/function komiStatusLookupMiss[\s\S]*if \(!state\) return true/);
  });
  it("only accepts success with an explicit provider confirmation", () => {
    expect(source).toMatch(/const confirmedReply = httpOk && d\.statut === true && codeOk/);
    expect(source).toMatch(/isSuccess && confirmedReply/);
  });
  it("keeps terminal provider failures distinct from ambiguous pending responses", () => {
    const logic = readFileSync(resolve(process.cwd(), "src/lib/payment-logic.ts"), "utf8");
    const payments = readFileSync(resolve(process.cwd(), "src/lib/shop-payments.server.ts"), "utf8");
    expect(logic).toMatch(/"rejected"[\s\S]*"echec"[\s\S]*"annule"/);
    expect(payments).toMatch(/if \(evidenceIsFailed\(evidence\)\)/);
    expect(payments).toMatch(/const providerName = payment\.provider === "moneyfusion" \? "MoneyFusion" : "KomiPay"/);
  });
});
