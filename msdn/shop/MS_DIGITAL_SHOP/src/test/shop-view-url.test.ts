import { describe, expect, it } from "vitest";
import { viewFromSearch, viewToSearch, type ShopView } from "@/lib/shop-view-url";

describe("MS CHOP screen URLs", () => {
  it("gives every important screen its own address that reopens the same screen", () => {
    const views: ShopView[] = [
      { name: "about" },
      { name: "product", id: "abc 1" },
      { name: "stores" },
      { name: "stores", id: "s1" },
      { name: "cart" },
      { name: "orders" },
      { name: "seller" },
      { name: "affiliate" },
      { name: "account" },
      { name: "favorites" },
      { name: "notifications" },
      { name: "support" },
      { name: "admin" },
      { name: "ai" },
      { name: "categories" },
      { name: "categories", type: "formation" },
      { name: "africa" },
      { name: "africa", country: "cote-d-ivoire" },
      { name: "messages" },
    ];
    for (const v of views) {
      expect(viewFromSearch(viewToSearch(v))).toEqual(v);
    }
  });
  it("keeps the historical shared links working", () => {
    expect(viewFromSearch("?vue=panier")).toEqual({ name: "cart" });
    expect(viewFromSearch("?vue=achats")).toEqual({ name: "orders" });
    expect(viewFromSearch("?produit=p9")).toEqual({ name: "product", id: "p9" });
  });
  it("sends the home and unknown addresses back to the home", () => {
    expect(viewToSearch({ name: "home" })).toBe("");
    expect(viewFromSearch("")).toBeNull();
    expect(viewFromSearch("?vue=inconnue")).toBeNull();
  });
  it("puts the screen asked for in the address while the sign-in is shown", () => {
    expect(viewToSearch({ name: "login", next: { name: "orders" } })).toBe("?vue=achats");
  });
});
