import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");

describe("MS CHOP category catalogue presentation", () => {
  const view = source("../components/shop/DiscoverViews.tsx");
  const search = source("../components/shop/Catalog.tsx");
  const styles = source("../styles.css");

  it("presents the selected category, count and safe shopping cues", () => {
    expect(view).toContain("LA SÉLECTION MS CHOP");
    expect(view).toContain("selectedCategory.label");
    expect(view).toContain("category-hero-stat");
    expect(view).toContain("Achat protégé");
  });

  it("imports the icons rendered in the category summary", () => {
    const lucideImports = view.match(/import\s*{([^}]+)}\s*from "lucide-react"/s)?.[1] ?? "";
    expect(lucideImports).toContain("ShieldCheck");
    expect(lucideImports).toContain("ShoppingBag");
  });

  it("keeps all department, theme and product filters usable", () => {
    expect(view).toContain('aria-label="Rayons"');
    expect(view).toContain('aria-current={active ? "page" : undefined}');
    expect(view).toContain('aria-label="Filtrer par thème"');
    expect(view).toContain("onType(c.value)");
    expect(view).toContain("p.category.trim() === niche");
    expect(view).toContain("<ProductCard");
  });

  it("does not expose the browser's raw ‘no file chosen’ label in the search row", () => {
    expect(search).toContain('className="sr-only shop-photo-input"');
    expect(styles).toContain(".shop-photo-input");
    expect(styles).toContain("clip-path:inset(50%)!important");
  });

  it("defines responsive spacing for the hero, category rail, search and product cards", () => {
    for (const selector of [
      ".category-hero",
      ".category-search-panel",
      ".category-rail",
      ".category-results",
      ".category-theme-chip[aria-pressed=true]",
    ]) {
      expect(styles).toContain(selector);
    }
    expect(styles).toContain("@media(max-width:620px)");
    expect(styles).toContain("prefers-reduced-motion:reduce");
  });
});
