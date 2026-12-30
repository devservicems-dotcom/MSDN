import { describe, expect, it } from "vitest";

import { sortedBy } from "@/lib/shop-logic";
import { decodeShopState } from "@/lib/shop-state";

const product = {
  id: "p1",
  sellerUid: "seller",
  storeName: "Boutique",
  title: "Ebook",
  description: "",
  type: "ebook",
  category: "Livres",
  price: 2000,
  destinations: { shop: true, marketplace: false, ebooks: true },
  active: true,
  createdAt: 1,
  updatedAt: 1,
  video: "https://example.com/v.mp4",
};

describe("shop state read for a payment transaction", () => {
  it("hides a malformed record from the payment rules and writes it back unchanged", () => {
    const broken = { id: "p2", price: "2000" };
    const raw = {
      products: { p1: product, p2: broken },
      reviews: { p1: { buyer: { rating: 5 } } },
    };
    const decoded = decodeShopState(raw);
    expect(Object.keys(decoded.state.products ?? {})).toEqual(["p1"]);
    expect(decoded.encode()).toMatchObject({
      products: { p1: product, p2: broken },
      reviews: raw.reviews,
    });
  });

  it("keeps the fields this app does not know when a record is changed", () => {
    const decoded = decodeShopState({ products: { p1: { ...product, stock: 3 } } });
    const stored = decoded.state.products?.["p1"];
    if (stored !== undefined) {
      stored.stock = 2;
    }
    expect(decoded.encode()).toMatchObject({
      products: { p1: { stock: 2, video: "https://example.com/v.mp4" } },
    });
  });

  it("keeps product affiliate settings in the validated transaction state", () => {
    const affiliateProduct = { ...product, affiliateEnabled: true, affiliateRate: 7 };
    const decoded = decodeShopState({ products: { p1: affiliateProduct } });
    expect(decoded.state.products?.["p1"]).toMatchObject({
      affiliateEnabled: true,
      affiliateRate: 7,
    });
    expect(decoded.encode()).toMatchObject({ products: { p1: affiliateProduct } });
  });

  it("refuses a collection that is not a map instead of overwriting it", () => {
    expect(() => decodeShopState({ products: "corrupted" })).toThrow();
  });
});

describe("sortedBy", () => {
  it("sorts a copy and keeps the order of equal items", () => {
    const list = [
      { id: "a", rank: 2 },
      { id: "b", rank: 1 },
      { id: "c", rank: 2 },
    ];
    expect(sortedBy(list, (x, y) => x.rank - y.rank).map((x) => x.id)).toEqual(["b", "a", "c"]);
    expect(list.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});
