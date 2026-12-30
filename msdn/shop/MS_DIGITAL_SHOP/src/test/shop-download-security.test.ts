import { describe, expect, it } from "vitest";

import {
  isExpectedProductFilePublicId,
  isExpectedProductStoragePath,
  isPaidDigitalProductEntitlement,
  isTrustedFileFetchUrl,
  isTrustedLegacyFileUrl,
} from "@/lib/shop-download-security";

describe("trusted legacy file URLs", () => {
  it("accepts Cloudinary and the configured Firebase Storage bucket", () => {
    expect(isTrustedLegacyFileUrl("https://res.cloudinary.com/example/raw/upload/book.pdf")).toBe(
      true,
    );
    expect(
      isTrustedLegacyFileUrl(
        "https://firebasestorage.googleapis.com/v0/b/ms-digital-network.firebasestorage.app/o/file.pdf?alt=media",
      ),
    ).toBe(true);
    expect(
      isTrustedLegacyFileUrl(
        "https://storage.googleapis.com/ms-digital-network.firebasestorage.app/products/book.pdf",
      ),
    ).toBe(true);
  });

  it("rejects untrusted hosts, other Firebase buckets, credentials, and non-HTTPS URLs", () => {
    expect(isTrustedLegacyFileUrl("https://127.0.0.1/private")).toBe(false);
    expect(isTrustedLegacyFileUrl("https://evil.example/file.pdf")).toBe(false);
    expect(
      isTrustedLegacyFileUrl("https://firebasestorage.googleapis.com/v0/b/other-bucket/o/file.pdf"),
    ).toBe(false);
    expect(isTrustedLegacyFileUrl("https://user@res.cloudinary.com/file.pdf")).toBe(false);
    expect(isTrustedLegacyFileUrl("http://res.cloudinary.com/file.pdf")).toBe(false);
  });
});


describe("Cloudinary product file IDs", () => {
  const seller = "seller_123";
  const product = "product_456";
  const prefix = `msdn/shop/files/${seller}/${product}/file-`;

  it("accepts authenticated PDF public IDs with or without the extension", () => {
    expect(isExpectedProductFilePublicId(`${prefix}123e4567-e89b-12d3-a456-426614174000`, seller, product, "pdf")).toBe(true);
    expect(isExpectedProductFilePublicId(`${prefix}123e4567-e89b-12d3-a456-426614174000.pdf`, seller, product, "pdf")).toBe(true);
  });

  it("requires a generated file ID and the expected extension for non-PDF assets", () => {
    expect(isExpectedProductFilePublicId(`${prefix}123e4567-e89b-12d3-a456-426614174000.epub`, seller, product, "epub")).toBe(true);
    expect(isExpectedProductFilePublicId(`${prefix}123e4567-e89b-12d3-a456-426614174000.pdf`, seller, product, "epub")).toBe(false);
    expect(isExpectedProductFilePublicId(`msdn/shop/files/other/${product}/file-123e4567-e89b-12d3-a456-426614174000.pdf`, seller, product, "pdf")).toBe(false);
    expect(isExpectedProductFilePublicId(`${prefix}../other.pdf`, seller, product, "pdf")).toBe(false);
  });
});


describe("sécurité des téléchargements corrigée", () => {
  it("limite les chemins Firebase au vendeur et au produit attendus", () => {
    expect(isExpectedProductStoragePath("shop/seller_123/products/product_456/file-cloudinary.pdf", "seller_123", "product_456")).toBe(true);
    expect(isExpectedProductStoragePath("shop/seller_123/products/product_456/file-123e4567-e89b-12d3-a456-426614174000.epub", "seller_123", "product_456")).toBe(true);
    expect(isExpectedProductStoragePath("shop/other/products/product_456/file-cloudinary.pdf", "seller_123", "product_456")).toBe(false);
    expect(isExpectedProductStoragePath("shop/seller_123/products/other/file-cloudinary.pdf", "seller_123", "product_456")).toBe(false);
    expect(isExpectedProductStoragePath("shop/seller_123/products/product_456/file-../secret.pdf", "seller_123", "product_456")).toBe(false);
    expect(isExpectedProductStoragePath("shop/seller_123/products/product_456/file-one/two.pdf", "seller_123", "product_456")).toBe(false);
  });

  it("accepte uniquement des URLs HTTPS dans le bucket MSDN pour les téléchargements redirigés", () => {
    expect(isTrustedFileFetchUrl("https://storage.googleapis.com/storage/v1/b/ms-digital-network.firebasestorage.app/o/book.pdf?alt=media")).toBe(true);
    expect(isTrustedFileFetchUrl("https://firebasestorage.googleapis.com/v0/b/ms-digital-network.firebasestorage.app/o/book.pdf?alt=media")).toBe(true);
    expect(isTrustedFileFetchUrl("https://evil.example/book.pdf")).toBe(false);
    expect(isTrustedFileFetchUrl("https://storage.googleapis.com/storage/v1/b/other-bucket/o/book.pdf")).toBe(false);
    expect(isTrustedFileFetchUrl("https://user:pass@storage.googleapis.com/ms-digital-network.firebasestorage.app/book.pdf")).toBe(false);
    expect(isTrustedFileFetchUrl("http://storage.googleapis.com/ms-digital-network.firebasestorage.app/book.pdf")).toBe(false);
  });

  it("exige un paiement confirmé contenant précisément le produit numérique demandé", () => {
    expect(isPaidDigitalProductEntitlement({ status: "paid", items: [{ productId: "ebook-1", type: "ebook" }] }, "ebook-1")).toBe(true);
    expect(isPaidDigitalProductEntitlement({ status: "pending", items: [{ productId: "ebook-1", type: "ebook" }] }, "ebook-1")).toBe(false);
    expect(isPaidDigitalProductEntitlement({ status: "paid", items: [{ productId: "other", type: "ebook" }] }, "ebook-1")).toBe(false);
    expect(isPaidDigitalProductEntitlement({ status: "paid", items: [{ productId: "ebook-1", type: "physique" }] }, "ebook-1")).toBe(false);
    expect(isPaidDigitalProductEntitlement(null, "ebook-1")).toBe(false);
  });
});
