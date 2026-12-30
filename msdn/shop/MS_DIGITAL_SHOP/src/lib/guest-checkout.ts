export interface GuestCartLine {
  type: string;
}

/** A visitor may check out without an MSDN account only when every selected item is an e-book. */
export function isGuestEbookCart(items: readonly GuestCartLine[]): boolean {
  return items.length > 0 && items.every((item) => item.type === "ebook");
}

export function isValidGuestEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(email);
}

export interface GuestPaidItem {
  productId: string;
  type: string;
}

/** Anonymous buyers may download only an e-book included in their paid order. */
export function canGuestDownloadEbook(items: readonly GuestPaidItem[], productId: string): boolean {
  return items.some((item) => item.productId === productId && item.type === "ebook");
}
