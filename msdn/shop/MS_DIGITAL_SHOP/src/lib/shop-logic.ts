// Pure shop rules shared by the UI and tests. The first shop is free; the second costs 2,000 FCFA for everyone; from the third onward, an active VIP is exempt.
export type ProductType = "ebook" | "fichier" | "formation" | "service" | "physique";

export const PRODUCT_TYPES: Array<{ value: ProductType; label: string }> = [
  { value: "ebook", label: "Ebook" },
  { value: "fichier", label: "Fichier numérique" },
  { value: "formation", label: "Formation" },
  { value: "service", label: "Service" },
  { value: "physique", label: "Produit physique" },
];

/**
 * Normalise les anciennes fiches importées depuis MS Members.
 * Un type « service » historique ne doit pas transformer un pantalon ou des chaussettes en prestation.
 * Une valeur explicite reste prioritaire, sauf indice physique fort dans la catégorie.
 */
export function normalizeProductType(
  explicit: unknown,
  category: unknown,
  title: unknown = "",
  description: unknown = "",
): ProductType {
  const clean = (value: unknown): string => String(value ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/gu, "").toLowerCase();
  const raw = clean(explicit).trim();
  const categoryText = clean(category);
  const allText = `${categoryText} ${clean(title)} ${clean(description)}`;
  const physicalCategory = /\b(vetements?|habillement|chaussures?|chaussettes?|pantalons?|jeans?|robes?|chemises?|vestes?|sweats?|capuches?|gants?|sacs?|textiles?|cosmetiques?|parfums?|bijoux|accessoires? de mode|electroniques?|telephones?|produits physiques?)\b/u.test(categoryText);
  const physicalTitle = /\b(pantalon|cargo|chaussettes?|chaussures?|baskets?|sneakers?|robe|chemise|veste|sweat|hoodie|gants?|sac a main|t-shirt|tee shirt)\b/u.test(allText);
  if ((physicalCategory || physicalTitle) && (raw === "" || raw === "service" || raw === "produit")) return "physique";
  if (["ebook", "fichier", "formation", "service", "physique"].includes(raw)) return raw as ProductType;
  if (/\b(e-?book|livre numerique)\b/u.test(allText)) return "ebook";
  if (/\b(formation|cours en ligne|module pedagogique)\b/u.test(allText)) return "formation";
  if (/\b(fichier numerique|modele a telecharger|template|document pdf)\b/u.test(allText)) return "fichier";
  return "service";
}

export interface Product {
  id: string;
  /** Source marker for public Member Marketplace records imported into the Shop UI. */
  source?: "member-marketplace" | undefined;
  sellerUid: string;
  /** Identifiant de la boutique ; absent sur les anciens produits de la boutique historique. */
  storeId?: string | undefined;
  storeName: string;
  title: string;
  description: string;
  type: ProductType;
  category: string;
  price: number;
  promoPrice?: number | null | undefined;
  /** Seller opt-in for affiliate promotion; commission is funded from this seller's order proceeds. */
  affiliateEnabled?: boolean | undefined;
  affiliateRate?: number | undefined;
  stock?: number | null | undefined;
  /** Units sold, counted by the server when a payment is confirmed. */
  soldCount?: number | undefined;
  /** Frais de livraison fixes par ligne de produit physique, fixés par le vendeur. */
  shippingFee?: number | null | undefined;
  image?: string | undefined;
  destinations: { shop: boolean; marketplace: boolean; ebooks: boolean };
  active: boolean;
  createdAt: number;
  updatedAt: number;
  moderationStatus?: string | undefined;
  syncErrors?: string | undefined;
  /** Optional event reservation sold as a single digitally delivered ticket. */
  ticketingEnabled?: boolean | undefined;
  eventDate?: string | undefined;
  eventLocation?: string | undefined;
}

export interface MsdnMember {
  planStatus?: string | undefined;
  planId?: string | undefined;
  planName?: string | undefined;
  banned?: boolean | undefined;
  name?: string | undefined;
}

// The text when it has content, otherwise the fallback: an empty value counts as missing.
export function textOr(value: string | null | undefined, fallback: string): string {
  return value === null || value === undefined || value === "" ? fallback : value;
}

export const SHOP_CREATION_PRICE = 2000;
export const VERIFIED_BADGE_PRICE = 10_000;
export const ADMIN_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";

export function shopMcpKeyPath(uid: string): string {
  return `msdn/v3/shop/mcpKeys/${uid}`;
}

export function shopMcpUidFromKey(secret: string): string | null {
  return /^msdn_([A-Za-z0-9_-]{1,128})_[a-f0-9]{64}$/u.exec(secret)?.[1] ?? null;
}

export function shopMcpOwnsProduct(
  uid: string,
  storeId: string,
  product: Pick<Product, "sellerUid" | "storeId">,
): boolean {
  return product.sellerUid === uid && (product.storeId ?? uid) === storeId;
}
export interface ShopEntitlements {
  shopCreation?: { status: string; amount: number; paymentId: string };
}
export interface VerifiedBadge {
  status: string;
  expiresAt: number;
  startsAt: number;
}
export function shopCreationPrice(
  member: MsdnMember | null | undefined,
  existingStoreCount = 0,
): number {
  if (existingStoreCount === 0) return 0;
  if (existingStoreCount === 1) return SHOP_CREATION_PRICE;
  return isVip(member) ? 0 : SHOP_CREATION_PRICE;
}
export function canCreateShop(
  member: MsdnMember | null | undefined,
  rights: ShopEntitlements | null,
  hasStore: boolean,
): boolean {
  if (member?.banned === true) return false;
  return !hasStore || canManageShop(member, rights);
}

export function canCreateOwnerShop(
  uid: string,
  member: MsdnMember | null | undefined,
  rights: ShopEntitlements | null,
  hasStore: boolean,
): boolean {
  return uid === ADMIN_UID && canCreateShop(member, rights, hasStore);
}
// Un VIP peut gérer ses boutiques ; un paiement confirmé ouvre aussi le droit vendeur.
export function canManageShop(
  member: MsdnMember | null | undefined,
  rights?: ShopEntitlements | null,
  ownsStore = false,
): boolean {
  if (member?.banned === true) {
    return false;
  }
  return ownsStore || isVip(member) || rights?.shopCreation?.status === "paid";
}
export function badgeExpiresAt(startsAt: number): number {
  const date = new Date(startsAt);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  if (date.getUTCMonth() !== month) {
    date.setUTCDate(0);
  }
  return date.getTime();
}
export function hasVerifiedBadge(
  badge: VerifiedBadge | null | undefined,
  now = Date.now(),
): boolean {
  return badge?.status === "active" && badge.startsAt <= now && badge.expiresAt > now;
}
export function canPurchase(uid: string | null | undefined): boolean {
  return uid !== null && uid !== undefined && uid.length > 0;
}

// VIP = active plan whose id contains "vip", account not banned (same rule as MSDN Marketplace).
export function isVip(m: MsdnMember | null | undefined): boolean {
  if (!m || m.banned === true) {
    return false;
  }
  return m.planStatus === "active" && m.planId !== undefined && /vip/iu.test(m.planId);
}

// Price the buyer pays: the promo price only when it is a real discount.
export function effectivePrice(p: Pick<Product, "price" | "promoPrice">): number {
  const promo = p.promoPrice;
  if (promo !== null && promo !== undefined && promo >= 0 && promo < p.price) {
    return promo;
  }
  return p.price;
}

export interface CartItem {
  productId: string;
  sellerUid: string;
  storeId?: string;
  title: string;
  unitPrice: number;
  quantity: number;
  type: ProductType;
  image?: string | undefined;
  shippingFee?: number | undefined;
  ticketingEnabled?: boolean | undefined;
  eventDate?: string | undefined;
  eventLocation?: string | undefined;
  /** Brief fourni par l'acheteur pour préciser une prestation. */
  serviceBrief?: string | undefined;
}

export function addToCart(
  cart: Array<CartItem>,
  item: Omit<CartItem, "quantity">,
  qty = 1,
): Array<CartItem> {
  const found = cart.find((c) => c.productId === item.productId);
  // Digital goods are bought once; only physical products take a quantity.
  const max = item.type === "physique" ? 99 : 1;
  if (found) {
    return cart.map((c) =>
      c.productId === item.productId ? { ...c, quantity: Math.min(max, c.quantity + qty) } : c,
    );
  }
  return [...cart, { ...item, quantity: Math.min(max, Math.max(1, qty)) }];
}

export function cartTotal(cart: Array<CartItem>): number {
  return cart.reduce((s, c) => s + c.unitPrice * c.quantity, 0);
}

// Frais de livraison : une fois par ligne de produit physique, jamais pour le numérique.
export function cartShipping(cart: Array<Pick<CartItem, "type" | "shippingFee">>): number {
  return cart.reduce(
    (s, c) =>
      s +
      (c.type === "physique" && c.shippingFee !== undefined && c.shippingFee > 0
        ? Math.floor(c.shippingFee)
        : 0),
    0,
  );
}

// One order per seller, as each shop handles its own orders.
export function splitBySeller(cart: Array<CartItem>): Record<string, Array<CartItem>> {
  return cart.reduce<Record<string, Array<CartItem>>>((acc, c) => {
    (acc[c.sellerUid] ??= []).push(c);
    return acc;
  }, {});
}

export interface CartGroup {
  /** Store id, or the seller UID for the older single-store sellers. */
  key: string;
  sellerUid: string;
  items: Array<CartItem>;
  subtotal: number;
  shipping: number;
  total: number;
}

// The cart shown and paid shop by shop: each group belongs to exactly one store.
export function cartGroups(cart: Array<CartItem>): Array<CartGroup> {
  const groups = new Map<string, Array<CartItem>>();
  for (const item of cart) {
    const key = item.storeId ?? item.sellerUid;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.entries()].map(([key, items]) => {
    const subtotal = cartTotal(items);
    const shipping = cartShipping(items);
    return {
      key,
      sellerUid: items[0]?.sellerUid ?? key,
      items,
      subtotal,
      shipping,
      total: subtotal + shipping,
    };
  });
}

export type Availability = { label: string; available: boolean };

// What the buyer reads on a product card: stock for physical goods, instant access for digital ones.
export function productAvailability(p: Pick<Product, "type" | "stock">): Availability {
  if (p.type === "physique") {
    const stock = p.stock ?? null;
    if (stock === null) {
      return { label: "Disponible", available: true };
    }
    return stock <= 0
      ? { label: "Rupture de stock", available: false }
      : { label: `${stock} en stock`, available: true };
  }
  if (p.type === "service") {
    return { label: "Sur demande", available: true };
  }
  return { label: "Accès immédiat", available: true };
}

export function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036F]/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "")
    .slice(0, 40);
}

export function fcfa(n: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(Math.round(n))} FCFA`;
}

// A sorted copy, stable like Array#sort. Array#toSorted is missing on the older phones the shop serves.
export function sortedBy<T>(list: ReadonlyArray<T>, compare: (a: T, b: T) => number): Array<T> {
  if (list.length < 2) {
    return [...list];
  }
  const middle = Math.floor(list.length / 2);
  const left = sortedBy(list.slice(0, middle), compare);
  const right = sortedBy(list.slice(middle), compare);
  const merged: Array<T> = [];
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    const a = left[i];
    const b = right[j];
    if (b === undefined || (a !== undefined && compare(a, b) <= 0)) {
      if (a !== undefined) {
        merged.push(a);
      }
      i += 1;
    } else {
      merged.push(b);
      j += 1;
    }
  }
  return merged;
}
