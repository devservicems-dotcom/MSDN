import { describe, expect, it } from "vitest";

import { normalizeProviderUrl, providerUrlInText } from "@/lib/provider-body";

describe("lien de la page OTP KomiPay", () => {
  it("garde le lien documenté tel quel", () => {
    expect(normalizeProviderUrl("https://komipay.com/portail/xyz")).toBe(
      "https://komipay.com/portail/xyz",
    );
  });
  it("répare un lien échappé, en http, sans protocole ou relatif", () => {
    expect(normalizeProviderUrl("https:\\/\\/komipay.com\\/p\\/1")).toBe("https://komipay.com/p/1");
    expect(normalizeProviderUrl(" http://www.komipay.com/p/2 ")).toBe(
      "https://www.komipay.com/p/2",
    );
    expect(normalizeProviderUrl("komipay.com/p/3")).toBe("https://komipay.com/p/3");
    expect(normalizeProviderUrl("/index.php/portail/9")).toBe(
      "https://www.komipay.com/index.php/portail/9",
    );
  });
  it("ne repasse pas en https un site autre que KomiPay", () => {
    expect(normalizeProviderUrl("http://autre-site.com/otp")).toBe("http://autre-site.com/otp");
  });
  it("retrouve un lien KomiPay cité dans le message", () => {
    expect(providerUrlInText("Rediriger sur https://www.komipay.com/3ds/tok123.")).toBe(
      "https://www.komipay.com/3ds/tok123",
    );
    expect(providerUrlInText("Aucun lien ici")).toBe("");
  });
});
