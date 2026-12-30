import { describe, expect, it } from "vitest";

import { canGuestDownloadEbook, isGuestEbookCart, isValidGuestEmail } from "../lib/guest-checkout";

describe("guest e-book checkout", () => {
  it("allows a cart made only of e-books", () => {
    expect(isGuestEbookCart([{ type: "ebook" }])).toBe(true);
    expect(isGuestEbookCart([{ type: "ebook" }, { type: "ebook" }])).toBe(true);
  });

  it("rejects empty carts and every non e-book item", () => {
    expect(isGuestEbookCart([])).toBe(false);
    expect(isGuestEbookCart([{ type: "fichier" }])).toBe(false);
    expect(isGuestEbookCart([{ type: "ebook" }, { type: "physique" }])).toBe(false);
    expect(isGuestEbookCart([{ type: "ebook" }, { type: "formation" }])).toBe(false);
  });

  it("allows an anonymous buyer to download only an e-book in the paid order", () => {
    const paidItems = [
      { productId: "ebook-1", type: "ebook" },
      { productId: "file-1", type: "fichier" },
    ];
    expect(canGuestDownloadEbook(paidItems, "ebook-1")).toBe(true);
    expect(canGuestDownloadEbook(paidItems, "file-1")).toBe(false);
    expect(canGuestDownloadEbook(paidItems, "unknown")).toBe(false);
  });

  it("validates the delivery e-mail address", () => {
    expect(isValidGuestEmail("acheteur@example.com")).toBe(true);
    expect(isValidGuestEmail("  achat@example.ne  ")).toBe(true);
    expect(isValidGuestEmail("adresse-invalide")).toBe(false);
    expect(isValidGuestEmail("a@b.c")).toBe(false);
    expect(isValidGuestEmail("x".repeat(250) + "@example.com")).toBe(false);
  });
});
