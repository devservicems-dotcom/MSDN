import { MSDN_URL } from "./firebase";

/** A public, reloadable product detail page. Affiliate links retain the 30-day referral code. */
export function productPublicUrl(productId: string, affiliateCode?: string): string {
  // Product shares always open the canonical product page and checkout in MS CHOP.
  const url = new URL("/shop/", new URL(MSDN_URL).origin);
  url.searchParams.set("produit", productId);
  const code = (affiliateCode ?? "").trim().toUpperCase();
  if (/^[A-Z0-9]{6,20}$/u.test(code)) url.searchParams.set("ref", code);
  return url.toString();
}

export async function copyPublicUrl(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("Copie impossible. Sélectionnez le lien pour le copier.");
}

export async function sharePublicProduct(title: string, url: string): Promise<"shared" | "copied"> {
  if (typeof navigator.share === "function") {
    await navigator.share({ title, text: `Découvrez ${title} sur MS CHOP.`, url });
    return "shared";
  }
  await copyPublicUrl(url);
  return "copied";
}
