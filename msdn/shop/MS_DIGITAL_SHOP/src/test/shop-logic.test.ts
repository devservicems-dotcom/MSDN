import { describe, expect, it } from "vitest";
import {
  addToCart,
  cartTotal,
  effectivePrice,
  isVip,
  splitBySeller,
  shopCreationPrice,
  canCreateShop,
  canCreateOwnerShop,
  ADMIN_UID,
  shopMcpKeyPath,
  shopMcpUidFromKey,
  shopMcpOwnsProduct,
  VERIFIED_BADGE_PRICE,
  badgeExpiresAt,
  hasVerifiedBadge,
  canPurchase,
  cartShipping,
  normalizeProductType,
} from "@/lib/shop-logic";
import { shopPath } from "@/lib/shop-api-client";

describe("seller-scoped Claude MCP access", () => {
  it("uses an isolated deterministic Firebase key path and /shop endpoint", () => {
    expect(shopMcpKeyPath("seller_A-1")).toBe("msdn/v3/shop/mcpKeys/seller_A-1");
    expect(shopPath("/api/public/shop-mcp")).toBe("/shop/api/public/shop-mcp");
  });
  it("extracts the UID from an opaque high-entropy key and refuses malformed or absent keys", () => {
    expect(shopMcpUidFromKey(`msdn_seller_A-1_${"a".repeat(64)}`)).toBe("seller_A-1");
    expect(shopMcpUidFromKey("")).toBeNull();
    expect(shopMcpUidFromKey(`msdn_seller_${"z".repeat(64)}`)).toBeNull();
  });
  it("does not authorize a seller to read or change another seller's product", () => {
    expect(
      shopMcpOwnsProduct("seller-a", "seller-a", { sellerUid: "seller-b", storeId: "seller-b" }),
    ).toBe(false);
    expect(
      shopMcpOwnsProduct("seller-a", "seller-a", { sellerUid: "seller-a", storeId: "seller-a" }),
    ).toBe(true);
  });
  it("allows the first free store for every non-banned member and blocks banned sellers", () => {
    expect(canCreateShop({ banned: true, planStatus: "active", planId: "vip" }, null, false)).toBe(
      false,
    );
    expect(canCreateShop(null, null, false)).toBe(true);
  });
});

describe("shop endpoint paths", () => {
  it("publishes the Claude MCP endpoint below /shop", () => {
    expect(shopPath("/api/public/shop-mcp")).toBe("/shop/api/public/shop-mcp");
    expect(shopPath("/api/public/shop-mcp?action=key")).toBe(
      "/shop/api/public/shop-mcp?action=key",
    );
  });
});

describe("VIP shop access", () => {
  it("allows an active VIP plan", () => {
    expect(isVip({ planStatus: "active", planId: "vip_mensuel" })).toBe(true);
  });
  it("refuses an expired VIP plan", () => {
    expect(isVip({ planStatus: "inactive", planId: "vip" })).toBe(false);
  });
  it("refuses a non-VIP plan", () => {
    expect(isVip({ planStatus: "active", planId: "starter" })).toBe(false);
  });
  it("refuses a banned VIP", () => {
    expect(isVip({ planStatus: "active", planId: "VIP", banned: true })).toBe(false);
  });
});

describe("shop and badge commercial rules", () => {
  it("authorizes the free first owner shop and blocks banned accounts", () => {
    expect(canCreateOwnerShop(ADMIN_UID, null, null, false)).toBe(true);
    expect(
      canCreateOwnerShop(
        ADMIN_UID,
        { banned: true },
        { shopCreation: { status: "paid", amount: 2000, paymentId: "p" } },
        false,
      ),
    ).toBe(false);
    expect(
      canCreateOwnerShop(ADMIN_UID, { planStatus: "active", planId: "VIP" }, null, false),
    ).toBe(true);
    expect(
      canCreateOwnerShop(
        ADMIN_UID,
        null,
        { shopCreation: { status: "paid", amount: 2000, paymentId: "p" } },
        false,
      ),
    ).toBe(true);
    expect(
      canCreateOwnerShop("other-user", { planStatus: "active", planId: "VIP" }, null, false),
    ).toBe(false);
    expect(canCreateOwnerShop(ADMIN_UID, { planStatus: "active", planId: "VIP" }, null, true)).toBe(
      true,
    );
  });
  it("makes the first store free and charges 2000 FCFA for the second store", () => {
    expect(shopCreationPrice(null, 0)).toBe(0);
    expect(shopCreationPrice(null, 1)).toBe(2000);
    expect(shopCreationPrice({ planStatus: "active", planId: "VIP" }, 1)).toBe(2000);
    expect(shopCreationPrice(null, 2)).toBe(2000);
  });
  it("keeps third and later stores free for an active MSDN VIP", () => {
    expect(shopCreationPrice({ planStatus: "active", planId: "VIP" }, 2)).toBe(0);
    expect(canCreateShop({ planStatus: "active", planId: "VIP" }, null, true)).toBe(true);
  });
  it("requires verified payment for a non-VIP", () => {
    expect(
      canCreateShop(
        null,
        { shopCreation: { status: "pending", amount: 2000, paymentId: "p" } },
        true,
      ),
    ).toBe(false);
    expect(
      canCreateShop(
        null,
        { shopCreation: { status: "paid", amount: 2000, paymentId: "p" } },
        true,
      ),
    ).toBe(true);
  });
  it("prices the verified badge at 10000 FCFA", () => {
    expect(VERIFIED_BADGE_PRICE).toBe(10_000);
  });
  it("grants exactly one calendar year", () => {
    expect(badgeExpiresAt(Date.UTC(2026, 10, 30))).toBe(Date.UTC(2027, 10, 30));
  });
  it("expires the badge at the anniversary", () => {
    expect(
      hasVerifiedBadge(
        { status: "active", startsAt: Date.UTC(2026, 10, 30), expiresAt: Date.UTC(2027, 10, 30) },
        Date.UTC(2027, 10, 30),
      ),
    ).toBe(false);
  });
  it("does not authorize purchases without a session", () => {
    expect(canPurchase(null)).toBe(false);
    expect(canPurchase("signed-in-user")).toBe(true);
  });
});

describe("pricing and cart", () => {
  it("uses the promo price only when lower", () => {
    expect(effectivePrice({ price: 5000, promoPrice: 3000 })).toBe(3000);
    expect(effectivePrice({ price: 5000, promoPrice: 6000 })).toBe(5000);
  });
  it("keeps digital products at quantity 1", () => {
    const item = {
      productId: "a",
      sellerUid: "s",
      title: "E",
      unitPrice: 1000,
      type: "ebook" as const,
    };
    expect(addToCart(addToCart([], item), item)[0]?.quantity).toBe(1);
  });
  it("totals and splits by seller", () => {
    const cart = [
      {
        productId: "a",
        sellerUid: "s1",
        title: "A",
        unitPrice: 1000,
        quantity: 2,
        type: "physique" as const,
      },
      {
        productId: "b",
        sellerUid: "s2",
        title: "B",
        unitPrice: 500,
        quantity: 1,
        type: "ebook" as const,
      },
    ];
    expect(cartTotal(cart)).toBe(2500);
    expect(Object.keys(splitBySeller(cart))).toEqual(["s1", "s2"]);
  });
});

describe("frais de livraison", () => {
  it("ajoute les frais une fois par produit physique et jamais pour le numérique", () => {
    expect(
      cartShipping([
        { type: "physique", shippingFee: 1500 },
        { type: "physique", shippingFee: 1000 },
        { type: "ebook", shippingFee: 900 },
      ]),
    ).toBe(2500);
  });
});

import { cartGroups, productAvailability } from "@/lib/shop-logic";

describe("panier multiboutique", () => {
  const base = { title: "x", type: "ebook" as const };
  it("sépare les articles par boutique avec un sous-total par boutique", () => {
    const groups = cartGroups([
      { ...base, productId: "a", sellerUid: "s1", storeId: "b1", unitPrice: 2500, quantity: 1 },
      { ...base, productId: "b", sellerUid: "s2", unitPrice: 1000, quantity: 1 },
      {
        productId: "c",
        sellerUid: "s1",
        storeId: "b1",
        title: "colis",
        type: "physique",
        unitPrice: 3000,
        quantity: 2,
        shippingFee: 500,
      },
    ]);
    expect(groups.map((g) => g.key)).toEqual(["b1", "s2"]);
    expect(groups[0]).toMatchObject({
      sellerUid: "s1",
      subtotal: 8500,
      shipping: 500,
      total: 9000,
    });
    expect(groups[1]).toMatchObject({ sellerUid: "s2", subtotal: 1000, shipping: 0, total: 1000 });
  });
  it("ne mélange jamais deux boutiques du même vendeur", () => {
    const groups = cartGroups([
      { ...base, productId: "a", sellerUid: "s1", storeId: "b1", unitPrice: 100, quantity: 1 },
      { ...base, productId: "b", sellerUid: "s1", storeId: "b2", unitPrice: 200, quantity: 1 },
    ]);
    expect(groups.map((g) => g.total)).toEqual([100, 200]);
  });
});

describe("disponibilité affichée", () => {
  it("indique le stock d'un produit physique et la rupture", () => {
    expect(productAvailability({ type: "physique", stock: 4 })).toEqual({
      label: "4 en stock",
      available: true,
    });
    expect(productAvailability({ type: "physique", stock: 0 }).available).toBe(false);
  });
  it("un produit numérique est accessible immédiatement", () => {
    expect(productAvailability({ type: "ebook" })).toEqual({
      label: "Accès immédiat",
      available: true,
    });
  });
});

describe("badge bleu payant", () => {
  it("coûte 10 000 FCFA dès la première souscription et au renouvellement", () => {
    expect(VERIFIED_BADGE_PRICE).toBe(10_000);
  });
});


describe("shared product type normalization", () => {
  it("classifies legacy clothing entries as physical products even when old data says service", () => {
    expect(normalizeProductType("service", "Vêtements/chaussettes", "Chaussettes de sport montantes")).toBe("physique");
    expect(normalizeProductType("service", "Vêtements/pantalon", "Pantalon Cargo Oversize")).toBe("physique");
    expect(normalizeProductType("service", "Vêtements/capuche", "Sweat à capuche")).toBe("physique");
    expect(normalizeProductType("service", "Vêtements/gants", "Gants longs")).toBe("physique");
  });
  it("keeps creative and digital offers classified as services", () => {
    expect(normalizeProductType("service", "Services numériques – Design graphique", "Création de logo professionnel")).toBe("service");
    expect(normalizeProductType("service", "Services numériques", "Création de CV professionnel")).toBe("service");
  });
  it("preserves explicit ebook and training types", () => {
    expect(normalizeProductType("ebook", "E-books", "Livre numérique")).toBe("ebook");
    expect(normalizeProductType("formation", "Éducation", "Formation en ligne")).toBe("formation");
  });
});
