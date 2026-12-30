import type { ReactElement } from "react";
import { z } from "zod";
import { useEffect, useMemo, useState } from "react";
import { get, ref } from "firebase/database";
import { db, SHOP_ROOT } from "@/lib/firebase";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BookOpen,
  Camera,
  Loader2,
  Check,
  ChevronRight,
  FileText,
  GraduationCap,
  LayoutGrid,
  Mic,
  Star,
  Package,
  Plus,
  Search,
  Sparkles,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  Wrench,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { searchProducts } from "@/lib/shop-search";
import { photoSearchWords } from "@/lib/shop-ai-client";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  effectivePrice,
  fcfa,
  hasVerifiedBadge,
  productAvailability,
  PRODUCT_TYPES,
} from "@/lib/shop-logic";
import type { CartItem, Product, ProductType } from "@/lib/shop-logic";
import ebookPhoto from "@/assets/landing-ebook.webp";
import deliveryPhoto from "@/assets/landing-delivery.webp";
import sellerPhoto from "@/assets/landing-seller.webp";
import heroPhoto from "@/assets/shop-hero-2027.webp";
import { useShop } from "./ShopContext";
import { isListed, useProducts, usePublishedStores } from "./useProducts";

export const TYPE_ICON: Record<ProductType, typeof BookOpen> = {
  ebook: BookOpen,
  fichier: FileText,
  formation: GraduationCap,
  service: Wrench,
  physique: Package,
};

const CATEGORIES: Array<{ value: ProductType; label: string; hint: string; photo?: string }> = [
  { value: "ebook", label: "E-books", hint: "Guides et livres PDF", photo: ebookPhoto },
  { value: "formation", label: "Formations", hint: "Apprendre en ligne" },
  { value: "fichier", label: "Numérique", hint: "Fichiers et modèles" },
  { value: "service", label: "Services", hint: "Prestations sur mesure", photo: sellerPhoto },
  { value: "physique", label: "Produits", hint: "Livrés chez vous", photo: deliveryPhoto },
];

export function cartItemFrom(p: Product): Omit<CartItem, "quantity"> {
  const item: Omit<CartItem, "quantity"> = {
    productId: p.id,
    sellerUid: p.sellerUid,
    title: p.title,
    unitPrice: effectivePrice(p),
    type: p.type,
    image: p.image,
  };
  if (p.storeId !== undefined && p.storeId !== "") {
    item.storeId = p.storeId;
  }
  if (p.type === "physique" && (p.shippingFee ?? 0) !== 0) {
    item.shippingFee = p.shippingFee ?? 0;
  }
  return item;
}

export function ProductCard({ p, onOpen }: { p: Product; onOpen: () => void }): ReactElement {
  const Icon = TYPE_ICON[p.type] ?? ShoppingBag;
  const price = effectivePrice(p);
  const { badges, add, cart } = useShop();
  const stock = productAvailability(p);
  const inCart = cart.some((c) => c.productId === p.id);
  const discount = price < p.price && p.price > 0 ? Math.round((1 - price / p.price) * 100) : 0;
  return (
    <article className="product-card group relative flex flex-col text-left">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Voir ${p.title}`}
        className="flex flex-1 flex-col text-left"
      >
        <div className="relative aspect-square w-full overflow-hidden bg-secondary">
          {p.image !== undefined && p.image !== "" ? (
            <img
              src={p.image}
              alt={p.title}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full items-center justify-center">
              <Icon className="h-10 w-10 text-primary/50" aria-hidden />
            </div>
          )}
          {discount > 0 && (
            <span className="absolute left-2 top-2 rounded-full bg-deal px-2 py-0.5 text-[11px] font-bold text-deal-foreground">
              -{discount}%
            </span>
          )}
          {!stock.available && (
            <span className="absolute inset-x-0 bottom-0 bg-night/85 py-1 text-center text-[11px] font-semibold text-night-foreground">
              {stock.label}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1 p-3 pb-2">
          <p className="flex min-w-0 items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <Icon className="h-3 w-3 shrink-0 text-primary" aria-hidden />
            <span className="truncate">{PRODUCT_TYPES.find((t) => t.value === p.type)?.label}</span>
          </p>
          <h3 className="line-clamp-2 min-h-10 break-words text-sm font-semibold leading-5">
            {p.title}
          </h3>
          <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <Store className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">{p.storeName}</span>
            {hasVerifiedBadge(badges[p.sellerUid]) && (
              <BadgeCheck
                className="h-3.5 w-3.5 shrink-0 text-primary"
                aria-label="Vendeur vérifié"
              />
            )}
          </p>
          <RatingLine id={p.id} />
        </div>
      </button>
      <div className="flex items-end justify-between gap-1.5 px-3 pb-3">
        <p className="min-w-0 font-display text-[15px] font-extrabold leading-tight text-foreground">
          {price < p.price && (
            <span className="block whitespace-nowrap text-[11px] font-normal text-muted-foreground line-through">
              {fcfa(p.price)}
            </span>
          )}
          <span className="block whitespace-nowrap">{price === 0 ? "Gratuit" : fcfa(price)}</span>
        </p>
        <button
          type="button"
          disabled={!stock.available || inCart}
          aria-label={inCart ? `${p.title} est dans le panier` : `Ajouter ${p.title} au panier`}
          onClick={() => {
            add(cartItemFrom(p));
            toast.success("Ajouté au panier");
          }}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:bg-secondary disabled:text-primary"
        >
          {inCart ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
        </button>
      </div>
    </article>
  );
}

const sortSchema = z.enum(["new", "low", "high"]);
const PAGE = 12;

// Average rating of a product, read once per product and kept for the visit.
const ratingCache = new Map<string, { average: number; count: number } | null>();
const ratingSchema = z.record(z.string(), z.looseObject({ rating: z.coerce.number().catch(0) }));

export function useProductRating(id: string): { average: number; count: number } | null {
  const [rating, setRating] = useState(() => ratingCache.get(id) ?? null);
  useEffect(() => {
    if (ratingCache.has(id)) {
      setRating(ratingCache.get(id) ?? null);
      return;
    }
    let active = true;
    get(ref(db(), `${SHOP_ROOT}/reviews/${id}`)).then(
      (snap) => {
        const parsed = ratingSchema.safeParse(snap.val() ?? {});
        const notes = parsed.success
          ? Object.values(parsed.data)
              .map((r) => r.rating)
              .filter((n) => n >= 1 && n <= 5)
          : [];
        const value =
          notes.length > 0
            ? { average: notes.reduce((sum, n) => sum + n, 0) / notes.length, count: notes.length }
            : null;
        ratingCache.set(id, value);
        if (active) {
          setRating(value);
        }
      },
      () => {
        ratingCache.set(id, null);
      },
    );
    return () => {
      active = false;
    };
  }, [id]);
  return rating;
}

export function RatingLine({ id }: { id: string }): ReactElement | null {
  const rating = useProductRating(id);
  if (rating === null) {
    return null;
  }
  return (
    <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
      <Star className="h-3 w-3 fill-gold text-gold" aria-hidden />
      <span className="font-semibold text-foreground">
        {rating.average.toFixed(1).replace(".", ",")}
      </span>
      <span>· {rating.count} avis</span>
    </p>
  );
}

type SpeechCtor = new () => {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
};

function speechCtor(): SpeechCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Search field of the shop: text, and voice on phones that support dictation. */
export function ShopSearch({
  value,
  onChange,
  placeholder = "Que cherchez-vous ?",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}): ReactElement {
  const [voice, setVoice] = useState(false);
  const [looking, setLooking] = useState(false);
  const { user } = useShop();
  const fromPhoto = async (file: File): Promise<void> => {
    if (user === null) {
      toast.error("Connectez-vous pour chercher avec une photo.");
      return;
    }
    setLooking(true);
    const found = await photoSearchWords(file);
    setLooking(false);
    if (found.ok && found.text.trim() !== "") {
      onChange(found.text.trim());
      toast.success(`Recherche : ${found.text.trim()}`);
    } else {
      toast.error(found.text);
    }
  };
  const [listening, setListening] = useState(false);
  useEffect(() => {
    setVoice(speechCtor() !== null);
  }, []);
  const listen = (): void => {
    const Ctor = speechCtor();
    if (Ctor === null || listening) {
      return;
    }
    const rec = new Ctor();
    rec.lang = "fr-FR";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = e.results[0]?.[0]?.transcript ?? "";
      if (said.trim() !== "") {
        onChange(said.trim());
      }
    };
    rec.onerror = () => {
      setListening(false);
      toast.error("Le micro n’a pas pu être utilisé. Autorisez-le puis réessayez.");
    };
    rec.onend = () => {
      setListening(false);
    };
    setListening(true);
    rec.start();
  };
  return (
    <div className="shop-search">
      <Search className="ml-3 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        type="search"
        aria-label="Rechercher un produit"
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
        className="h-11 min-w-0 flex-1 bg-transparent px-2 text-base outline-hidden placeholder:text-muted-foreground"
      />
      {value !== "" && (
        <button
          type="button"
          aria-label="Effacer la recherche"
          onClick={() => {
            onChange("");
          }}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      )}
      <label
        aria-label="Chercher avec une photo"
        className={`grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-primary hover:bg-secondary ${looking ? "pointer-events-none opacity-60" : ""}`}
      >
        {looking ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
        <input
          type="file"
          accept="image/*"
          className="sr-only shop-photo-input"
          disabled={looking}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              void fromPhoto(f);
            }
            e.target.value = "";
          }}
        />
      </label>
      {voice && (
        <button
          type="button"
          aria-label={listening ? "Écoute en cours" : "Dicter ma recherche"}
          aria-pressed={listening}
          onClick={listen}
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${listening ? "animate-pulse bg-deal text-deal-foreground" : "text-primary hover:bg-secondary"}`}
        >
          <Mic className="h-5 w-5" />
        </button>
      )}
      <span
        className="mr-1 grid h-9 w-11 shrink-0 place-items-center rounded-full bg-brand text-primary-foreground"
        aria-hidden
      >
        <Search className="h-4 w-4" />
      </span>
    </div>
  );
}

export const CATEGORY_LIST = CATEGORIES;

export function Catalog({
  onOpen,
  onStores,
  onAfrica,
  onSell,
  onCategories,
}: {
  onOpen: (id: string) => void;
  onOpenStore?: (id: string) => void;
  onStores?: () => void;
  onLogin?: () => void;
  onAbout?: () => void;
  onAfrica?: () => void;
  onSell?: () => void;
  onCategories?: () => void;
}): ReactElement {
  const { products, loading, error } = useProducts();
  const { ids } = usePublishedStores();
  // A visitor arriving from a search (…/shop/?q=mot) starts with that search applied.
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get("q") ?? "");
  const [type, setType] = useState<ProductType | "all">("all");
  const [sort, setSort] = useState<"new" | "low" | "high">("new");
  const [page, setPage] = useState(0);
  const [promo, setPromo] = useState(false);

  const listed = useMemo(() => products.filter((p) => isListed(p, ids)), [products, ids]);
  const promos = useMemo(() => listed.filter((p) => effectivePrice(p) < p.price), [listed]);
  const list = useMemo(() => {
    const r = searchProducts(
      listed.filter(
        (p) => (!promo || effectivePrice(p) < p.price) && (type === "all" || p.type === type),
      ),
      q,
    );
    if (sort === "low") {
      r.sort((a, b) => effectivePrice(a) - effectivePrice(b));
    }
    if (sort === "high") {
      r.sort((a, b) => effectivePrice(b) - effectivePrice(a));
    }
    return r;
  }, [listed, q, type, sort, promo]);
  const pages = Math.ceil(list.length / PAGE);
  const currentPage = Math.min(page, Math.max(0, pages - 1));
  const browsing = q.trim() !== "" || type !== "all" || promo;
  const busy = loading || ids === null;
  const reset = () => {
    setQ("");
    setType("all");
    setPromo(false);
    setPage(0);
  };
  const banners: Array<{
    title: string;
    text: string;
    cta: string;
    photo: string;
    run: (() => void) | undefined;
  }> = [
    {
      title: "Toute l’Afrique, une seule boutique",
      text: "Des vendeurs et des acheteurs dans 54 pays. Prix en FCFA.",
      cta: "Voir par pays",
      photo: heroPhoto,
      run: onAfrica,
    },
    {
      title: "Ouvrez votre boutique",
      text: "Vendez e-books, formations, services et produits.",
      cta: "Commencer à vendre",
      photo: sellerPhoto,
      run: onSell,
    },
    {
      title: "Livraison suivie",
      text: "Un livreur vérifié, un suivi à chaque étape.",
      cta: "Découvrir les boutiques",
      photo: deliveryPhoto,
      run: onStores,
    },
  ];

  return (
    <div className="space-y-5">
      <h1 className="sr-only">MS CHOP, la marketplace de toute l’Afrique</h1>
      <ShopSearch
        value={q}
        onChange={(v) => {
          setQ(v);
          setPage(0);
        }}
      />

      {!browsing && (
        <section aria-label="À la une" className="banner-row">
          {banners.map((b, i) => (
            <article key={b.title} className="banner-card night-panel">
              <img
                src={b.photo}
                alt=""
                {...(i === 0 ? { fetchPriority: "high" as const } : { loading: "lazy" as const })}
                decoding="async"
                className="pointer-events-none absolute inset-y-0 right-0 h-full w-1/2 object-cover opacity-70 [mask-image:linear-gradient(to_right,transparent,black_60%)]"
              />
              <div className="relative max-w-[70%] p-4 sm:p-6">
                <span className="gold-rule" aria-hidden />
                <h2 className="mt-2 text-lg font-extrabold leading-tight sm:text-2xl">{b.title}</h2>
                <p className="mt-1 text-xs text-night-muted sm:text-sm">{b.text}</p>
                {b.run !== undefined && (
                  <button
                    type="button"
                    onClick={b.run}
                    className="mt-3 inline-flex h-9 items-center gap-1 rounded-full bg-gold px-4 text-xs font-bold text-gold-foreground"
                  >
                    {b.cta} <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
      )}

      {!browsing && promos.length > 0 && (
        <section aria-label="Réduction immédiate" className="deal-panel">
          <div className="flex items-center justify-between gap-3 px-1">
            <h2 className="text-base font-extrabold text-deal-foreground">Réduction immédiate</h2>
            <button
              type="button"
              onClick={() => {
                setPromo(true);
                setPage(0);
              }}
              className="inline-flex items-center gap-0.5 text-xs font-bold text-deal-foreground"
            >
              Tout voir <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
            {promos.slice(0, 10).map((p) => {
              const price = effectivePrice(p);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onOpen(p.id);
                  }}
                  aria-label={`Voir ${p.title}, ${fcfa(price)}`}
                  className="w-28 shrink-0 overflow-hidden rounded-xl bg-card text-left sm:w-36"
                >
                  <span className="relative block aspect-square w-full bg-secondary">
                    {p.image !== undefined && p.image !== "" && (
                      <img
                        src={p.image}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                    )}
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-deal px-1.5 py-0.5 text-[10px] font-bold text-deal-foreground">
                      -{Math.round((1 - price / p.price) * 100)}%
                    </span>
                  </span>
                  <span className="block px-2 py-1.5">
                    <span className="block truncate text-sm font-extrabold text-deal">
                      {fcfa(price)}
                    </span>
                    <span className="block truncate text-[10px] text-muted-foreground line-through">
                      {fcfa(p.price)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Catégories : une rangée d'icônes qui défile, comme sur les grandes places de marché. */}
      <nav aria-label="Catégories" className="category-row">
        {[{ value: "all" as const, label: "Pour vous" }, ...CATEGORIES].map((c) => {
          const active = !promo && type === c.value;
          const Icon = c.value === "all" ? Sparkles : TYPE_ICON[c.value];
          return (
            <button
              key={c.value}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setType(c.value);
                setPromo(false);
                setPage(0);
              }}
              className="category-chip"
            >
              <span aria-hidden>
                <Icon className="h-6 w-6" />
              </span>
              <span className="max-w-full truncate">{c.label}</span>
            </button>
          );
        })}
        {promos.length > 0 && (
          <button
            type="button"
            aria-pressed={promo}
            onClick={() => {
              setPromo(!promo);
              setPage(0);
            }}
            className="category-chip"
          >
            <span aria-hidden>
              <Tag className="h-6 w-6" />
            </span>
            <span className="max-w-full truncate">Promos</span>
          </button>
        )}
        {onCategories !== undefined && (
          <button type="button" onClick={onCategories} className="category-chip">
            <span aria-hidden>
              <LayoutGrid className="h-6 w-6" />
            </span>
            <span className="max-w-full truncate">Tout</span>
          </button>
        )}
      </nav>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold sm:text-xl">
            {promo
              ? "Promotions"
              : q.trim() !== ""
                ? "Résultats"
                : type === "all"
                  ? "Sélection pour vous"
                  : (CATEGORIES.find((c) => c.value === type)?.label ?? "Produits")}
            {!busy && (
              <span className="ml-2 text-sm font-normal text-muted-foreground">{list.length}</span>
            )}
          </h2>
          <div className="flex items-center gap-2">
            {browsing && (
              <Button variant="ghost" size="sm" onClick={reset}>
                <X /> Effacer
              </Button>
            )}
            <select
              aria-label="Trier"
              value={sort}
              onChange={(e) => {
                const next = sortSchema.safeParse(e.target.value);
                if (next.success) {
                  setSort(next.data);
                }
              }}
              className="h-10 rounded-full border border-border bg-card px-3 text-sm font-medium"
            >
              <option value="new">Plus récents</option>
              <option value="low">Prix croissant</option>
              <option value="high">Prix décroissant</option>
            </select>
          </div>
        </div>
        {busy ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="aspect-[3/4] rounded-[1.15rem]" />
            ))}
          </div>
        ) : error && listed.length === 0 ? (
          <div className="space-y-3 text-center">
            <Empty
              title="Catalogue momentanément indisponible"
              text="Le catalogue ne peut pas être chargé. Vérifiez votre connexion puis réessayez."
            />
            <Button
              variant="outline"
              onClick={() => {
                window.location.reload();
              }}
            >
              Réessayer
            </Button>
          </div>
        ) : list.length === 0 ? (
          <Empty
            title={browsing ? "Aucun résultat" : "Aucun produit pour le moment"}
            text={
              browsing
                ? "Essayez un autre mot ou une autre catégorie."
                : "Les produits publiés par les boutiques apparaîtront ici."
            }
          />
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
            {list.slice(currentPage * PAGE, (currentPage + 1) * PAGE).map((p) => (
              <ProductCard
                key={p.id}
                p={p}
                onOpen={() => {
                  onOpen(p.id);
                }}
              />
            ))}
          </div>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-center gap-3 pt-2">
            <Button
              size="icon"
              variant="outline"
              aria-label="Page précédente"
              disabled={currentPage === 0}
              onClick={() => {
                setPage(currentPage - 1);
              }}
            >
              <ArrowLeft />
            </Button>
            <span className="text-sm">
              {currentPage + 1} / {pages}
            </span>
            <Button
              size="icon"
              variant="outline"
              aria-label="Page suivante"
              disabled={currentPage + 1 === pages}
              onClick={() => {
                setPage(currentPage + 1);
              }}
            >
              <ArrowRight />
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

export function Empty({ title, text }: { title: string; text: string }): ReactElement {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-10 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-secondary text-primary">
        <ShoppingBag className="h-7 w-7" aria-hidden />
      </span>
      <p className="mt-3 font-display font-bold">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
