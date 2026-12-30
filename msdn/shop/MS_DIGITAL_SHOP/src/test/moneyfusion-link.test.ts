import { describe, expect, it } from "vitest";
import {
  moneyFusionPayinUrl,
  parseMoneyFusionInitiationReply,
  parseMoneyFusionStatusReply,
} from "@/lib/payment-providers.server";
import { evidenceMatches } from "@/lib/payment-logic";
import type { PaymentRecord } from "@/lib/payment-logic";

describe("lien MoneyFusion", () => {
  it("suit exactement le format payin court", () => {
    expect(moneyFusionPayinUrl("6b0d917d0cbcdef8a3ed7e70", 3500)).toBe(
      "https://payin.moneyfusion.net/payment/6b0d917d0cbcdef8a3ed7e70/3500/MS%20Digital%20Network%20%28MSDN%29",
    );
  });

  it("utilise le token renvoyé par MoneyFusion et refuse un token différent dans l’URL", () => {
    const token = "6b0d917d0cbcdef8a3ed7e70";
    const reply = {
      statut: true,
      token,
      message: "Payment link created",
      url: `https://payin.moneyfusion.net/payment/${token}/3900/MS%20Digital%20Network%20%28MSDN%29`,
    };
    expect(parseMoneyFusionInitiationReply(reply, 3900)?.redirectUrl).toBe(
      moneyFusionPayinUrl(token, 3900),
    );
    expect(
      parseMoneyFusionInitiationReply(
        { ...reply, url: reply.url.replace(token, "other-token") },
        3900,
      ),
    ).toBeNull();
  });

  it("vérifie l’identité réelle et compare Montant + frais au total enregistré", () => {
    const payment: PaymentRecord = {
      id: "payment-123",
      uid: "buyer-123",
      purpose: "verified_badge",
      provider: "moneyfusion",
      amount: 3900,
      currency: "XOF",
      status: "pending",
      items: [],
      phone: "+22790000000",
      address: "",
      email: "buyer@example.com",
      createdAt: 1,
      expiresAt: 2,
      providerToken: "provider-token-123",
    };
    const reply = {
      statut: true,
      data: {
        tokenPay: payment.providerToken,
        Montant: 3850,
        frais: 50,
        statut: "paid",
        numeroTransaction: "MF-transaction-1",
        personal_Info: [{ userId: payment.uid, orderId: payment.id }],
      },
    };
    const evidence = parseMoneyFusionStatusReply(reply, payment);
    expect(evidence?.amount).toBe(3900);
    expect(evidence !== null && evidenceMatches(payment, evidence)).toBe(true);
    expect(
      parseMoneyFusionStatusReply(
        {
          ...reply,
          data: { ...reply.data, personal_Info: [{ userId: "other", orderId: payment.id }] },
        },
        payment,
      ),
    ).toBeNull();
  });
});
