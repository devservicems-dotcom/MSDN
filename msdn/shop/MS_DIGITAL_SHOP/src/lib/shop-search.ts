// Product search of the home: every word typed (or found on a photo) counts; products matching more
// words come first, and a product matching no word is left out.
import type { Product } from "./shop-logic";

function plain(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "");
}

export function searchWords(query: string): Array<string> {
  return [...new Set(plain(query).split(/[^a-z0-9]+/u).filter((w) => w.length >= 2))];
}

export function searchProducts<T extends Pick<Product, "title" | "description" | "storeName" | "category">>(
  products: ReadonlyArray<T>,
  query: string,
): Array<T> {
  const words = searchWords(query);
  if (words.length === 0) {
    return [...products];
  }
  const scored: Array<{ p: T; score: number; index: number }> = [];
  products.forEach((p, index) => {
    const title = plain(p.title);
    const rest = plain(`${p.description} ${p.storeName} ${p.category}`);
    let score = 0;
    for (const w of words) {
      if (title.includes(w)) {
        score += 2;
      } else if (rest.includes(w)) {
        score += 1;
      }
    }
    if (score > 0) {
      scored.push({ p, score, index });
    }
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((s) => s.p);
}

/** "12 vendus", "1,2 k vendus" ; empty below one sale. */
export function soldLabel(count: number | null | undefined): string {
  if (count === null || count === undefined || !Number.isFinite(count) || count < 1) {
    return "";
  }
  const n = Math.floor(count);
  if (n >= 1000) {
    return `${(Math.floor(n / 100) / 10).toLocaleString("fr-FR")} k vendus`;
  }
  return n === 1 ? "1 vendu" : `${n} vendus`;
}
