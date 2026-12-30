// Saved delivery addresses and coupon codes of a buyer (stored in the buyer's own profile).
import { z } from "zod";

export const savedAddressSchema = z.object({
  label: z.string().catch(""),
  country: z.string().catch(""),
  region: z.string().catch(""),
  city: z.string().catch(""),
  zone: z.string().catch(""),
  details: z.string().catch(""),
  phone: z.string().catch(""),
  createdAt: z.number().catch(0),
});
export type SavedAddress = z.infer<typeof savedAddressSchema>;

export const MAX_ADDRESSES = 5;

/** Why an address cannot be saved, or "" when it can. */
export function addressProblem(a: Pick<SavedAddress, "label" | "country" | "city" | "details">, count: number): string {
  if (count >= MAX_ADDRESSES) return `Vous pouvez enregistrer ${MAX_ADDRESSES} adresses au maximum.`;
  if (a.label.trim().length < 2) return "Donnez un nom à cette adresse (Maison, Bureau…).";
  if (a.country.trim() === "") return "Choisissez le pays.";
  if (a.city.trim().length < 2) return "Indiquez la ville.";
  if (a.details.trim().length < 5) return "Ajoutez la rue ou un repère proche.";
  return "";
}

/** A coupon code as the cart expects it, or "" when it cannot be one. */
export function cleanCoupon(code: string): string {
  const c = code.trim().toUpperCase();
  return /^[A-Z0-9_-]{3,24}$/u.test(c) ? c : "";
}

export const COUPON_STORAGE_KEY = "msdn_shop_coupon";
