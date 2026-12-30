// Stable URLs for the MS CHOP screens, so Back, reload and shared links follow the visible screen.
// Keeps the historical parameters (?produit=, ?boutique=, ?vue=panier|achats|compte|boutique).

export type ShopView =
  | { name: "home" }
  | { name: "ai" }
  | { name: "categories"; type?: string }
  | { name: "africa"; country?: string }
  | { name: "messages" }
  | { name: "about" }
  | { name: "product"; id: string }
  | { name: "stores"; id?: string }
  | { name: "cart" }
  | { name: "orders" }
  | { name: "seller" }
  | { name: "affiliate" }
  | { name: "account" }
  | { name: "favorites" }
  | { name: "notifications" }
  | { name: "support" }
  | { name: "admin" }
  | { name: "login"; next?: ShopView };

const VUE_BY_NAME: Partial<Record<ShopView["name"], string>> = {
  about: "apropos",
  ai: "ia",
  categories: "categories",
  africa: "afrique",
  messages: "messages",
  stores: "boutiques",
  cart: "panier",
  orders: "achats",
  seller: "boutique",
  affiliate: "affiliation",
  account: "compte",
  favorites: "favoris",
  notifications: "notifications",
  support: "assistance",
  admin: "admin",
};

const NAME_BY_VUE: Record<string, ShopView> = {
  apropos: { name: "about" },
  ia: { name: "ai" },
  categories: { name: "categories" },
  afrique: { name: "africa" },
  messages: { name: "messages" },
  boutiques: { name: "stores" },
  panier: { name: "cart" },
  achats: { name: "orders" },
  boutique: { name: "seller" },
  affiliation: { name: "affiliate" },
  compte: { name: "account" },
  favoris: { name: "favorites" },
  notifications: { name: "notifications" },
  assistance: { name: "support" },
  admin: { name: "admin" },
};

/** Query string (with leading "?", or "" for the home) that identifies a screen. */
export function viewToSearch(view: ShopView): string {
  if (view.name === "login") {
    return view.next ? viewToSearch(view.next) : "";
  }
  if (view.name === "home") return "";
  if (view.name === "product") return `?produit=${encodeURIComponent(view.id)}`;
  if (view.name === "stores" && view.id) return `?boutique=${encodeURIComponent(view.id)}`;
  if (view.name === "africa" && view.country) return `?vue=afrique&pays=${encodeURIComponent(view.country)}`;
  if (view.name === "categories" && view.type) return `?vue=categories&rayon=${encodeURIComponent(view.type)}`;
  const vue = VUE_BY_NAME[view.name];
  return vue ? `?vue=${vue}` : "";
}

/** Screen described by a query string, or null when it names none. */
export function viewFromSearch(search: string): ShopView | null {
  const params = new URLSearchParams(search);
  const produit = params.get("produit");
  if (produit) return { name: "product", id: produit };
  const boutique = params.get("boutique");
  if (boutique) return { name: "stores", id: boutique };
  const vue = params.get("vue");
  const pays = params.get("pays");
  if (vue === "afrique" && pays) return { name: "africa", country: pays };
  const rayon = params.get("rayon");
  if (vue === "categories" && rayon) return { name: "categories", type: rayon };
  if (vue && Object.prototype.hasOwnProperty.call(NAME_BY_VUE, vue)) return NAME_BY_VUE[vue] ?? null;
  return null;
}
