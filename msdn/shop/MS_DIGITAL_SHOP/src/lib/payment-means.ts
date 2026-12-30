// What the buyer chooses on a payment screen. The buyer never sees which payment partner
// handles the request: this module maps a visible choice to the internal request.
import type { KomiPayMethod, PaymentProvider } from "./shop-payment-client";

export type PayMean = "mobile_money" | "mynita" | "amanata";

export interface PayMeanInfo {
  id: PayMean;
  label: string;
  hint: string;
  /** MyNITA and AmanaTa only work with a Niger number (+227). */
  nigerOnly: boolean;
  logo: string;
}

export const PAY_MEANS: ReadonlyArray<PayMeanInfo> = [
  {
    id: "mobile_money",
    label: "Mobile Money",
    hint: "MTN MoMo, Moov, Airtel, Orange, Wave, Mixx by Yas…",
    nigerOnly: false,
    logo: "",
  },
  {
    id: "mynita",
    label: "MyNITA",
    hint: "Numéros du Niger (+227)",
    nigerOnly: true,
    logo: "/shop/logos/payment/mynita.webp",
  },
  {
    id: "amanata",
    label: "AmanaTa",
    hint: "Numéros du Niger (+227)",
    nigerOnly: true,
    logo: "/shop/logos/payment/amanata.webp",
  },
];

export const MOBILE_MONEY_BRANDS: ReadonlyArray<{ file: string; label: string }> = [
  { file: "mtn-momo.webp", label: "MTN MoMo" },
  { file: "moov-money.webp", label: "Moov Money" },
  { file: "airtel-money.webp", label: "Airtel Money" },
  { file: "orange-money.webp", label: "Orange Money" },
  { file: "wave.webp", label: "Wave" },
  { file: "mixx-by-yas.webp", label: "Mixx by Yas (ex T-Money)" },
];

/** Official logos, served below the shop path (the shop is not at the domain root). */
export const PAY_LOGO_DIR = "/shop/logos/payment";

/** Every accepted brand with its official logo: Mobile Money first, then the Niger-only means. */
export const ALL_PAY_BRANDS: ReadonlyArray<{ file: string; label: string }> = [
  ...MOBILE_MONEY_BRANDS,
  { file: "mynita.webp", label: "MyNITA (Niger)" },
  { file: "amanata.webp", label: "AmanaTa (Niger)" },
];

/** The choices to show, from the payment partners the platform and the stores accept. */
export function meansFor(providers: ReadonlyArray<string>): Array<PayMean> {
  const means: Array<PayMean> = [];
  if (providers.includes("moneyfusion")) {
    means.push("mobile_money");
  }
  if (providers.includes("komipay")) {
    means.push("mynita", "amanata");
  }
  return means;
}

export function meanRequest(mean: PayMean): {
  provider: PaymentProvider;
  komipayMethod?: KomiPayMethod;
} {
  if (mean === "mynita") {
    return { provider: "komipay", komipayMethod: "nita_transfert" };
  }
  if (mean === "amanata") {
    return { provider: "komipay", komipayMethod: "amana_transfert" };
  }
  return { provider: "moneyfusion" };
}

/** True for a Niger number: +227 or 227 followed by 8 digits, or the 8 local digits alone. */
export function isNigerPhone(raw: string): boolean {
  const s = raw.trim().replaceAll(/[\s().-]/gu, "");
  return /^(?:\+?227)?\d{8}$/u.test(s);
}

/** Why this number cannot be used with this choice, or null when it can. */
export function phoneProblem(mean: PayMean, phone: string): string | null {
  const digits = phone.replaceAll(/\D/gu, "");
  if (digits.length < 8) {
    return "Saisissez votre numéro de téléphone.";
  }
  const info = PAY_MEANS.find((m) => m.id === mean);
  if (info?.nigerOnly === true && !isNigerPhone(phone)) {
    return `${info.label} fonctionne uniquement avec un numéro du Niger (+227).`;
  }
  return null;
}

/** Card payment was removed from MS CHOP: the server refuses it whatever the screen sends. */
export function methodAllowed(method: string | undefined): boolean {
  return method !== "bank_card";
}
