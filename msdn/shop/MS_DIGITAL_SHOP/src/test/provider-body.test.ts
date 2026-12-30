import { describe, expect, it } from "vitest";

import { parseProviderBody, usableProviderReference } from "@/lib/provider-body";

const reply = {
  code: 200,
  statut: true,
  etat: "ATTENTE",
  dataTransaction: { carte: "MASTERCARD", reference_transaction: "KP2026ABC123" },
  redirect_portail_auth: "https://komipay.com/auth/xyz",
};
const json = JSON.stringify(reply);

describe("réponse KomiPay", () => {
  it("lit la réponse documentée", () => {
    expect(parseProviderBody(json)).toEqual(reply);
  });

  it("garde la référence et la page OTP quand un avertissement précède le JSON", () => {
    const noisy = `\uFEFF<br />\n<b>Notice</b>: Undefined index {x} on line 12<br />\n${json}`;
    expect(parseProviderBody(noisy)).toEqual(reply);
  });

  it("lit un JSON encodé deux fois et un dataTransaction en texte", () => {
    expect(parseProviderBody(JSON.stringify(json))).toEqual(reply);
    const flat = JSON.stringify({
      ...reply,
      dataTransaction: JSON.stringify(reply.dataTransaction),
    });
    expect(parseProviderBody(flat)).toEqual(reply);
  });

  it("n'invente rien pour un corps vide ou une page HTML", () => {
    expect(parseProviderBody("")).toBeUndefined();
    expect(parseProviderBody("<html><title>502</title></html>")).toBeUndefined();
  });

  it("accepte une référence encodée, pas une adresse", () => {
    expect(usableProviderReference("KP/2026/00012")).toBe(true);
    expect(usableProviderReference("aGVsbG8rd29ybGQ=")).toBe(true);
    expect(usableProviderReference("https://komipay.com/x")).toBe(false);
    // KomiPay peut renvoyer une référence courte ou numérique.
    expect(usableProviderReference("57")).toBe(true);
    expect(usableProviderReference("")).toBe(false);
  });
});
