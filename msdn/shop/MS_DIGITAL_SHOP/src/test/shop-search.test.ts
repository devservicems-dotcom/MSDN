import { describe, expect, it } from "vitest";
import { searchProducts, soldLabel } from "@/lib/shop-search";

const items = [
  { title: "Robe rouge en pagne", description: "", storeName: "Awa", category: "mode" },
  { title: "Chaussures", description: "cuir rouge", storeName: "Bata", category: "mode" },
  { title: "E-book cuisine", description: "", storeName: "Chef", category: "livre" },
];

describe("product search", () => {
  it("keeps every product when nothing is typed", () => {
    expect(searchProducts(items, "  ")).toHaveLength(3);
  });
  it("ranks the product matching the most words first and drops the others", () => {
    expect(searchProducts(items, "robe rouge").map((p) => p.title)).toEqual(["Robe rouge en pagne", "Chaussures"]);
  });
  it("ignores accents and capitals", () => {
    expect(searchProducts(items, "É-BOOK")).toHaveLength(1);
  });
});

describe("sales label", () => {
  it("shows nothing before the first sale", () => {
    expect(soldLabel(0)).toBe("");
    expect(soldLabel(undefined)).toBe("");
  });
  it("counts sales", () => {
    expect(soldLabel(1)).toBe("1 vendu");
    expect(soldLabel(37)).toBe("37 vendus");
    expect(soldLabel(1250)).toBe("1,2 k vendus");
  });
});
