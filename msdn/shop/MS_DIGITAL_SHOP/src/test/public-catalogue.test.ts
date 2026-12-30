import { describe, expect, it } from "vitest";

import {
  filterProducts,
  publicProducts,
  renderAfrica,
  renderCatalogue,
  renderCountry,
  renderDepartment,
  renderProduct,
  renderSitemap,
} from "@/lib/public-catalogue.server";

const NODE = {
  a1: {
    title: "Ebook Business",
    description: "Guide <b>pratique</b>",
    price: 3000,
    promoPrice: 2500,
    storeName: "Nova",
    active: true,
  },
  b2: { title: "Brouillon", price: 1000, status: "draft" },
  c3: { title: "Bloqué", price: 1000, status: "blocked" },
  d4: { title: "Hors boutique", price: 1000, destinations: { shop: false } },
  e5: { title: "Sans prix", price: 0 },
};

describe("public catalogue for search engines", () => {
  it("lists only published, approved shop products with the promo price", () => {
    const items = publicProducts(NODE);
    expect(items.map((item) => item.id)).toEqual(["a1"]);
    expect(items[0]?.price).toBe(2500);
  });

  it("lists free e-books at 0 FCFA but hides zero-priced non e-books", () => {
    const items = publicProducts({
      freeBook: { title: "Guide gratuit", price: 0, type: "ebook", status: "published", active: true },
      freeService: { title: "Service gratuit", price: 0, type: "service", status: "published", active: true },
      freeFile: { title: "Fichier gratuit", price: 0, type: "fichier", status: "published", active: true },
    });
    expect(items.map((item) => item.id)).toEqual(["freeBook"]);
    expect(items[0]?.price).toBe(0);
  });

  it("escapes seller text and links each product to the shop", () => {
    const html = renderCatalogue(publicProducts(NODE), "");
    expect(html).toContain("Guide &lt;b&gt;pratique&lt;/b&gt;");
    expect(html).toContain("https://msdigitalnetwork.site/shop/?produit=a1");
    expect(html).toContain("2 500 FCFA");
    expect(html).toContain('content="index,follow');
  });

  it("filters by search words and keeps search result pages out of the index", () => {
    const items = publicProducts(NODE);
    expect(filterProducts(items, "nova")).toHaveLength(1);
    expect(filterProducts(items, "introuvable")).toHaveLength(0);
    expect(renderCatalogue(items, "nova")).toContain('content="noindex,follow"');
  });

  it("gives every product its own indexable page with price data for search engines", () => {
    const items = publicProducts({ ...NODE, f6: { title: "Formation Vente", price: 5000, type: "formation" } });
    const html = renderProduct(items, "a1") ?? "";
    expect(html).toContain('<link rel="canonical" href="https://msdigitalnetwork.site/shop/produit/a1">');
    expect(html).toContain('content="index,follow');
    expect(html).toContain('"@type":"Product"');
    expect(html).toContain('"priceCurrency":"XOF"');
    expect(html).toContain("https://msdigitalnetwork.site/shop/?produit=a1");
    expect(renderProduct(items, "b2")).toBeNull();
  });

  it("builds one page per department and per African country", () => {
    const items = publicProducts({ ...NODE, f6: { title: "Formation Vente", price: 5000, type: "formation" } });
    const formations = renderDepartment(items, "formations") ?? "";
    expect(formations).toContain("Formation Vente");
    expect(formations).not.toContain("Ebook Business");
    expect(renderDepartment(items, "inconnu")).toBeNull();
    const niger = renderCountry(items, "niger") ?? "";
    expect(niger).toContain("MyNITA et AmanaTa avec un numéro du Niger (+227)");
    const senegal = renderCountry(items, "senegal") ?? "";
    expect(senegal).toContain("+221");
    expect(senegal).not.toContain("MyNITA et AmanaTa avec un numéro");
    expect(renderCountry(items, "atlantide")).toBeNull();
    expect(renderAfrica(items)).toContain('href="/shop/pays/cote-d-ivoire"');
  });

  it("lists the home, departments, the 54 countries and every product in the sitemap", () => {
    const xml = renderSitemap(publicProducts(NODE), "2026-12-22");
    expect(xml).toContain("<loc>https://msdigitalnetwork.site/shop/</loc>");
    expect(xml).toContain("<loc>https://msdigitalnetwork.site/shop/rayon/ebooks</loc>");
    expect(xml).toContain("<loc>https://msdigitalnetwork.site/shop/produit/a1</loc>");
    expect(xml.match(/\/shop\/pays\//gu)).toHaveLength(54);
    expect(xml).not.toContain("b2");
  });

  it("never offers bank cards or names a payment company on a public page", () => {
    const items = publicProducts(NODE);
    const pages = [
      renderCatalogue(items, ""),
      renderProduct(items, "a1") ?? "",
      renderDepartment(items, "ebooks") ?? "",
      renderCountry(items, "niger") ?? "",
      renderAfrica(items),
    ].join(" ");
    expect(pages).not.toMatch(/carte bancaire|visa|mastercard|komipay|moneyfusion|à venir|motion design/iu);
  });
});
