import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";

import { db, DB_ROOT, SHOP_ROOT } from "@/lib/firebase";
import { snapshotEntries } from "@/lib/firebase-read";
import { normalizeProductType, sortedBy, textOr } from "@/lib/shop-logic";
import type { Product } from "@/lib/shop-logic";
import { listedProductSchema, readStores } from "@/lib/shop-records";
import type { ListedProduct, StoreInfo } from "@/lib/shop-records";
import { firstText, marketplaceItemSchema } from "@/lib/shop-state";
import { shopPath } from "@/lib/shop-api-client";
import { readOffline, writeOffline } from "@/lib/offline-cache";

function fromShop(id: string, x: ListedProduct): Product {
  const type = normalizeProductType(x.type, x.category, x.title, x.description);
  const createdAt = Number(firstText(x.createdAt));
  return {
    ...x,
    id,
    sellerUid: firstText(x.sellerUid, x.ownerUid),
    storeName: textOr(firstText(x.storeName, x.sellerName), "Boutique MSDN"),
    title: textOr(firstText(x.title, x.name), "Produit"),
    description: firstText(x.description),
    type,
    category: x.category ?? "",
    price: Number(firstText(x.price)),
    promoPrice: x.promoPrice ?? null,
    active: x.active !== false && x.status !== "draft" && x.status !== "removed",
    destinations: {
      shop: x.destinations?.shop !== false,
      marketplace: x.destinations?.marketplace === true,
      ebooks: x.destinations?.ebooks === true,
    },
    moderationStatus: textOr(x.moderationStatus, x.status === "blocked" ? "blocked" : "approved"),
    createdAt,
    updatedAt: Number(textOr(firstText(x.updatedAt), String(createdAt))),
  };
}

function fromMarketplace(id: string, x: import("@/lib/shop-state").MarketplaceItem): Product {
  const category = firstText(x.category);
  const type: Product["type"] = normalizeProductType(firstText(x.type, x.productType), category, firstText(x.title, x.name), firstText(x.description));
  const createdAt = Number(firstText(x.createdAt));
  const image = firstText(x.image);
  return {
    id,
    source: "member-marketplace",
    sellerUid: firstText(x.sellerUid, x.ownerUid),
    storeName: textOr(firstText(x.storeName, x.sellerName), "Marketplace MSDN"),
    title: textOr(firstText(x.title, x.name), "Produit"),
    description: firstText(x.description),
    type,
    category: category || "Marketplace",
    price: Number(firstText(x.price)),
    promoPrice: x.promoPrice === undefined ? null : Number(x.promoPrice),
    image: /^https:\/\//iu.test(image) ? image : "",
    destinations: { shop: true, marketplace: true, ebooks: type === "ebook" },
    active: x.active !== false && firstText(x.status).toLowerCase() !== "removed" && firstText(x.status).toLowerCase() !== "paused" && firstText(x.status).toLowerCase() !== "draft",
    moderationStatus: firstText(x.status).toLowerCase() === "blocked" ? "blocked" : "approved",
    createdAt,
    updatedAt: Number(firstText(x.updatedAt)) || createdAt,
  };
}

function fromPublicMemberEbook(value: unknown): Product | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const scalar = (v: unknown): string | number | undefined => (typeof v === "string" || typeof v === "number" ? v : undefined);
  const row = Object.fromEntries(Object.entries(raw).map(([key, v]) => [key, scalar(v)])) as Record<string, string | number | undefined>;
  const id = firstText(row.id);
  const sellerUid = firstText(row.sellerUid);
  const title = firstText(row.title);
  const price = Number(row.price);
  if (!id || !sellerUid || !title || !Number.isSafeInteger(price) || price < 0) return null;
  const image = firstText(row.image);
  return {
    id,
    source: "member-marketplace",
    sellerUid,
    storeName: textOr(firstText(row.storeName), "E-books MSDN"),
    title,
    description: firstText(row.description),
    type: "ebook",
    category: firstText(row.category, "E-books"),
    price,
    promoPrice: null,
    image: image.startsWith("https://") ? image : "",
    destinations: { shop: true, marketplace: false, ebooks: true },
    active: raw.active !== false,
    moderationStatus: "approved",
    createdAt: Number(row.createdAt) || 0,
    updatedAt: Number(row.updatedAt) || Number(row.createdAt) || 0,
  };
}

export interface ProductsState {
  products: Array<Product>;
  loading: boolean;
  error: boolean;
  /** True while the live catalogue has not answered yet (saved copy on screen). */
  syncing: boolean;
}

export function useProducts(): ProductsState {
  const [products, setProducts] = useState<Array<Product>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [syncing, setSyncing] = useState(true);
  useEffect(() => {
    let shopProducts: Array<Product> = [];
    let memberProducts: Array<Product> = [];
    let memberEbooks: Array<Product> = [];
    let shopReady = false;
    let memberReady = false;
    let hasError = false;
    const cachedShop = readOffline<Array<Product>>("shop");
    const cachedMember = readOffline<Array<Product>>("member");
    const cachedEbooks = readOffline<Array<Product>>("ebooks");
    if (Array.isArray(cachedShop)) shopProducts = cachedShop;
    if (Array.isArray(cachedMember)) memberProducts = cachedMember;
    if (Array.isArray(cachedEbooks)) memberEbooks = cachedEbooks;
    let timedOut = false;
    const publish = () => {
      const merged = new Map<string, Product>();
      for (const product of memberProducts) merged.set(product.id, product);
      for (const product of memberEbooks) merged.set(product.id, product);
      // The Shop's canonical record wins when the same ID also exists in the Member Marketplace.
      for (const product of shopProducts) merged.set(product.id, product);
      setProducts(sortedBy([...merged.values()], (a, b) => b.createdAt - a.createdAt));
      const settled = (shopReady && memberReady) || timedOut;
      setLoading(!settled && merged.size === 0);
      setSyncing(!settled);
      // A single failing source must never hide the products that did load.
      setError((hasError || timedOut) && merged.size === 0 && !(shopReady && memberReady && !hasError));
    };
    let ebookRefreshBusy = false;
    const refreshMemberEbooks = async () => {
      if (ebookRefreshBusy) return;
      ebookRefreshBusy = true;
      try {
        const response = await fetch(shopPath("/api/public/shop-product"), { cache: "no-store" });
        if (!response.ok) throw new Error("Catalogue e-books indisponible");
        const payload: unknown = await response.json();
        if (payload === null || typeof payload !== "object" || Array.isArray(payload) || !("items" in payload) || !Array.isArray(payload.items)) return;
        memberEbooks = payload.items.map(fromPublicMemberEbook).filter((product): product is Product => product !== null);
        writeOffline("ebooks", memberEbooks);
        publish();
      } catch {
        // The other public catalogues remain usable if the legacy e-book catalogue is offline.
      } finally {
        ebookRefreshBusy = false;
      }
    };
    if (shopProducts.length + memberProducts.length + memberEbooks.length > 0) publish();
    const giveUp = window.setTimeout(() => { timedOut = true; publish(); }, 8_000);
    const onOnline = () => void refreshMemberEbooks();
    window.addEventListener("online", onOnline);
    void refreshMemberEbooks();
    const ebookRefreshTimer = window.setInterval(() => void refreshMemberEbooks(), 60_000);
    const stopShop = onValue(
      ref(db(), `${SHOP_ROOT}/products`),
      (snapshot) => {
        shopProducts = snapshotEntries(snapshot, listedProductSchema).map(([id, value]) => fromShop(id, value));
        shopReady = true;
        writeOffline("shop", shopProducts);
        publish();
      },
      () => { hasError = true; shopReady = true; publish(); },
    );
    const stopMember = onValue(
      ref(db(), `${DB_ROOT}/publicMarketplace`),
      (snapshot) => {
        memberProducts = snapshotEntries(snapshot, marketplaceItemSchema)
          .map(([id, value]) => fromMarketplace(id, value))
          .filter((product) => product.sellerUid !== "" && product.active);
        memberReady = true;
        writeOffline("member", memberProducts);
        publish();
      },
      () => { hasError = true; memberReady = true; publish(); },
    );
    return () => { window.clearInterval(ebookRefreshTimer); window.clearTimeout(giveUp); window.removeEventListener("online", onOnline); stopShop(); stopMember(); };
  }, []);
  return { products, loading, error, syncing };
}

export interface PublishedStores {
  /** Stores open to the public, each with its id. */
  stores: Array<StoreInfo>;
  /** Every id (store key and owner UID) a public product may point to; null while loading. */
  ids: Set<string> | null;
}

// Stores the public may see: published or active, never paused.
export function usePublishedStores(): PublishedStores {
  const [state, setState] = useState<PublishedStores>({ stores: [], ids: null });
  useEffect(() => {
    const toState = (stores: Array<StoreInfo>): PublishedStores => ({
      stores,
      // A store is keyed by its owner UID; older records may lack ownerUid, so the key counts too.
      ids: new Set(stores.flatMap((x) => [x.storeId ?? "", x.ownerUid].filter((id) => id !== ""))),
    });
    const cached = readOffline<Array<StoreInfo>>("stores");
    if (Array.isArray(cached)) setState(toState(cached));
    const giveUp = window.setTimeout(
      () => setState((current) => (current.ids === null ? toState([]) : current)),
      8_000,
    );
    const stop = onValue(
      ref(db(), `${SHOP_ROOT}/stores`),
      (snap) => {
        const stores = readStores(snap).filter(
          (x) =>
            (x.status === "published" || x.status === "active" || x.active === true) &&
            x.status !== "paused",
        );
        writeOffline("stores", stores);
        setState(toState(stores));
      },
      () => setState((current) => (current.ids === null ? toState([]) : current)),
    );
    return () => {
      window.clearTimeout(giveUp);
      stop();
    };
  }, []);
  return state;
}

// A product the public may see and buy: active, allowed, sent to the shop, in an open store.
export function isListed(p: Product, ids: Set<string> | null): boolean {
  return (
    p.active &&
    p.moderationStatus !== "blocked" &&
    p.destinations.shop &&
    (p.source === "member-marketplace" || ids?.has(p.storeId ?? p.sellerUid) === true || ids?.has(p.sellerUid) === true)
  );
}
