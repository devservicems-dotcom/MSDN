import { z } from "zod";

import { postShop, shopPath } from "./shop-api-client";

export type PaymentProvider = "komipay" | "moneyfusion";
export type KomiPayMethod = "bank_card" | "nita_transfert" | "amana_transfert" | "gateway";
export type PaymentPurpose = "shop_creation" | "verified_badge" | "cart";
export type DeliveryMode = "courier" | "pickup";

export interface CardDetailsInput {
  number: string;
  expiry: string;
  cvv: string;
}

export interface BrowserInfoInput {
  javaEnabled: boolean;
  screenHeight: number;
  screenWidth: number;
  TZ: number;
}

export interface PaymentInput {
  purpose: PaymentPurpose;
  provider: PaymentProvider;
  komipayMethod?: KomiPayMethod | undefined;
  payerName?: string | undefined;
  guestEmail?: string | undefined;
  phone: string;
  address?: string | undefined;
  deliveryCountry?: string | undefined;
  deliveryRegion?: string | undefined;
  deliveryCity?: string | undefined;
  deliveryZone?: string | undefined;
  deliveryMode?: DeliveryMode | undefined;
  deliveryQuoteId?: string | undefined;
  items?: Array<{ productId: string; quantity: number; serviceBrief?: string }> | undefined;
  coupon?: string | undefined;
  affiliateCode?: string | undefined;
  affiliateCapturedAt?: number | undefined;
  card?: CardDetailsInput | undefined;
  browserInfo?: BrowserInfoInput | undefined;
}

const responseSchema = z.object({
  message: z.string().exactOptional(),
  redirectUrl: z.string().exactOptional(),
  redirectPortalAuth: z.string().exactOptional(),
  paymentId: z.string().exactOptional(),
  status: z.string().exactOptional(),
  expiresAt: z.number().exactOptional(),
  providerReference: z.string().exactOptional(),
  referenceExterne: z.string().exactOptional(),
  codeAchat: z.string().exactOptional(),
  cardBrand: z.string().exactOptional(),
  protocol3ds: z.number().exactOptional(),
  montantTotal: z.number().exactOptional(),
  commissionTotale: z.number().exactOptional(),
});
export type PaymentResponse = z.infer<typeof responseSchema>;

const providerSchema = z.enum(["komipay", "moneyfusion"]);
const availabilitySchema = z.object({
  providers: z.array(providerSchema).default([]),
  all: z.array(providerSchema).optional(),
  stores: z
    .array(
      z.object({
        storeId: z.string(),
        name: z.string(),
        methods: z.array(z.string()).nullable(),
      }),
    )
    .default([]),
  komipayCardEnabled: z.boolean().default(false),
});
export type ClientAvailability = z.infer<typeof availabilitySchema>;

// The payment means the platform offers, for the stores of a cart when given; null when unreachable.
export async function fetchAvailability(
  storeIds: Array<string> = [],
): Promise<ClientAvailability | null> {
  const query = storeIds.map((storeId) => `storeId=${encodeURIComponent(storeId)}`).join("&");
  try {
    const response = await fetch(
      `${shopPath("/api/public/shop-payments")}${query === "" ? "" : `?${query}`}`,
    );
    const body: unknown = await response.json();
    const parsed = availabilitySchema.safeParse(body);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function collectBrowserInfo(): BrowserInfoInput {
  if (!("window" in globalThis)) {
    return { javaEnabled: false, screenHeight: 844, screenWidth: 390, TZ: 1 };
  }
  const { height, width } = globalThis.screen;
  return {
    javaEnabled: false,
    screenHeight: height > 0 ? height : 844,
    screenWidth: width > 0 ? width : 390,
    TZ: -Math.round(new Date().getTimezoneOffset() / 60),
  };
}

export async function paymentRequest(
  input: PaymentInput | { paymentId: string },
): Promise<PaymentResponse> {
  let outgoing: PaymentInput | { paymentId: string } = input;
  if ("purpose" in input && input.purpose === "cart" && typeof window !== "undefined") {
    const code = (window.localStorage.getItem("msds-affiliate-code") ?? "").trim().toUpperCase();
    const capturedAt = Number(window.localStorage.getItem("msds-affiliate-code-at") ?? 0);
    const age = Date.now() - capturedAt;
    if (/^[A-Z0-9]{6,20}$/u.test(code) && Number.isSafeInteger(capturedAt) && capturedAt > 0 && age >= 0 && age <= 30 * 86_400_000) {
      outgoing = { ...input, affiliateCode: code, affiliateCapturedAt: capturedAt };
    } else {
      window.localStorage.removeItem("msds-affiliate-code");
      window.localStorage.removeItem("msds-affiliate-code-at");
    }
  }
  const reply = await postShop("/api/public/shop-payments", JSON.stringify(outgoing), responseSchema);
  if (!reply.sent) {
    throw new Error(
      reply.reason === "signed_out"
        ? "Connectez-vous avant de payer."
        : "Paiement indisponible. Aucun montant n’a été débité.",
    );
  }
  if (!reply.ok || reply.data === null) {
    throw new Error(reply.data?.message ?? "Paiement indisponible. Aucun montant n’a été débité.");
  }
  return reply.data;
}

// Lien d'authentification 3-D Secure / OTP renvoyé par KomiPay dans `redirect_portail_auth`.
// Cette page est souvent hébergée par la banque émettrice, donc hors de komipay.com :
// on exige seulement HTTPS, le port standard et aucune donnée d'identification dans l'adresse.
export function safeCardAuthRedirect(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      (url.port === "" || url.port === "443") &&
      url.hostname.includes(".")
    );
  } catch {
    return false;
  }
}

export function safePaymentRedirect(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      (url.port === "" || url.port === "443") &&
      (/^(?:[a-z0-9-]+\.)*komipay\.com$/u.test(url.hostname) ||
        ["pay.moneyfusion.net", "payin.moneyfusion.net", "www.pay.moneyfusion.net"].includes(
          url.hostname,
        ))
    );
  } catch {
    return false;
  }
}
