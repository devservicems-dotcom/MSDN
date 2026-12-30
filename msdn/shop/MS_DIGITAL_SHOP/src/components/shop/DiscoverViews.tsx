import type { ReactElement } from "react";
import { useMemo, useState } from "react";
import {
  BadgeCheck,
  Bell,
  ChevronRight,
  Globe2,
  LifeBuoy,
  LogIn,
  PlayCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  ShoppingBag,
  Store,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AFRICAN_COUNTRIES, countryFromSlug, countrySlug, findCountry, flagOf } from "@/lib/africa";
import type { AfricanCountry } from "@/lib/africa";
import { askAi } from "@/lib/shop-ai-client";
import { effectivePrice, fcfa, hasVerifiedBadge } from "@/lib/shop-logic";
import type { Product, ProductType } from "@/lib/shop-logic";
import type { StoreInfo } from "@/lib/shop-records";
import { ChatThread } from "./AssistantWidget";
import { CATEGORY_LIST, Empty, ProductCard, ShopSearch, TYPE_ICON } from "./Catalog";
import { SupportView } from "./CommunityViews";
import { MyRequests } from "./MyRequests";
import { NotificationsView } from "./NotificationsView";
import { useShop } from "./ShopContext";
import { isListed, useProducts, usePublishedStores } from "./useProducts";

function storeKey(s: StoreInfo): string {
  return s.storeId ?? s.ownerUid;
}

/** How long a store has been open, in plain words; empty when the date is unknown. */
export function storeAge(createdAt: number, now = Date.now()): string {
  if (!Number.isFinite(createdAt) || createdAt <= 0 || createdAt > now) {
    return "";
  }
  const days = Math.floor((now - createdAt) / 86_400_000);
  if (days < 30) {
    return "Nouvelle boutique";
  }
  if (days < 365) {
    return `${Math.floor(days / 30)} mois`;
  }
  const years = Math.floor(days / 365);
  return `${years} an${years > 1 ? "s" : ""}`;
}

/** Store summary with a preview of its products, used on the Africa and stores lists. */
export function StoreCard({
  store,
  products,
  onOpenStore,
  onOpenProduct,
}: {
  store: StoreInfo;
  products: Array<Product>;
  onOpenStore: (id: string) => void;
  onOpenProduct: (id: string) => void;
}): ReactElement {
  const { badges } = useShop();
  const country = findCountry(store.country);
  const countryLabel = country ? `${flagOf(country.code)} ${country.name}` : store.country;
  return (
    <article className="store-discovery-card space-y-3 rounded-3xl border border-border bg-card p-5 shadow-sm transition-shadow hover:shadow-md">
      <button
        type="button"
        onClick={() => {
          onOpenStore(storeKey(store));
        }}
        className="grid w-full justify-items-center gap-3 text-center"
      >
        <span className="grid h-24 w-24 place-items-center overflow-hidden rounded-full border-2 border-primary/20 bg-secondary font-display text-3xl font-extrabold text-primary shadow-sm">
          {store.logo !== undefined && store.logo !== "" ? (
            <img
              src={store.logo}
              alt={`Logo de ${store.name}`}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : (
            store.name.trim().slice(0, 1).toUpperCase()
          )}
        </span>
        <span className="flex min-w-0 flex-wrap items-center justify-center gap-1.5">
          <span className="font-display text-xl font-extrabold leading-tight">{store.name}</span>
          {hasVerifiedBadge(badges[store.ownerUid]) && (
            <BadgeCheck className="h-5 w-5 shrink-0 text-primary" aria-label="Boutique vérifiée" />
          )}
        </span>
        <span className="text-sm text-muted-foreground">
          {store.sellerName || "Vendeur MS CHOP"} · {countryLabel}
        </span>
        <span className="line-clamp-3 max-w-2xl text-sm leading-6 text-muted-foreground">
          {store.description ||
            "Découvrez les produits et ressources proposés dans cette boutique."}
        </span>
        {store.presentationVideo !== undefined && store.presentationVideo !== "" && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-sm font-semibold text-primary">
            <PlayCircle className="h-4 w-4" aria-hidden /> Vidéo
          </span>
        )}
        <span className="text-xs font-medium text-primary">
          Voir la boutique <ChevronRight className="inline h-3.5 w-3.5" aria-hidden />
        </span>
      </button>
      <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <Store className="h-3.5 w-3.5" aria-hidden /> {products.length} produit
        {products.length > 1 ? "s" : ""}
        {store.createdAt > 0 && (
          <>
            <span aria-hidden>·</span> Sur MS CHOP depuis{" "}
            {new Date(store.createdAt).toLocaleDateString("fr-FR", {
              month: "short",
              year: "numeric",
            })}
          </>
        )}
      </div>
      {products.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {products.slice(0, 3).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                onOpenProduct(p.id);
              }}
              aria-label={`Voir ${p.title}`}
              className="min-w-0 text-left"
            >
              <span className="relative block aspect-square w-full overflow-hidden rounded-xl bg-secondary">
                {p.image !== undefined && p.image !== "" && (
                  <img
                    src={p.image}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                )}
              </span>
              <span className="mt-1 block truncate text-sm font-bold">
                {fcfa(effectivePrice(p))}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">{p.title}</span>
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

function productsOf(store: StoreInfo, listed: Array<Product>): Array<Product> {
  return listed.filter(
    (p) => p.sellerUid === store.ownerUid && (p.storeId ?? p.sellerUid) === storeKey(store),
  );
}

/** "Afrique" tab: stores and products country by country. */
export function AfricaView({
  country,
  onCountry,
  onOpenStore,
  onOpenProduct,
}: {
  country?: string | undefined;
  onCountry: (slug: string | undefined) => void;
  onOpenStore: (id: string) => void;
  onOpenProduct: (id: string) => void;
}): ReactElement {
  const { products } = useProducts();
  const { stores, ids } = usePublishedStores();
  const [showAll, setShowAll] = useState(false);
  const listed = useMemo(() => products.filter((p) => isListed(p, ids)), [products, ids]);
  const byCountry = useMemo(() => {
    const map = new Map<string, Array<StoreInfo>>();
    for (const s of stores) {
      const c = findCountry(s.country);
      if (c) {
        map.set(c.code, [...(map.get(c.code) ?? []), s]);
      }
    }
    return map;
  }, [stores]);
  const selected: AfricanCountry | null = country !== undefined ? countryFromSlug(country) : null;
  const withStores = AFRICAN_COUNTRIES.filter((c) => byCountry.has(c.code));
  const others = AFRICAN_COUNTRIES.filter((c) => !byCountry.has(c.code));
  const shown = selected ? (byCountry.get(selected.code) ?? []) : stores;
  const chip = (c: AfricanCountry): ReactElement => (
    <button
      key={c.code}
      type="button"
      aria-pressed={selected?.code === c.code}
      onClick={() => {
        onCountry(countrySlug(c));
      }}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
    >
      <span aria-hidden>{flagOf(c.code)}</span> {c.name}
      {byCountry.has(c.code) && (
        <span className="text-xs opacity-70">{byCountry.get(c.code)?.length}</span>
      )}
    </button>
  );
  return (
    <div className="space-y-5">
      <section className="night-panel rounded-3xl p-5">
        <span className="gold-rule" aria-hidden />
        <h1 className="mt-2 text-2xl font-extrabold leading-tight">
          Les boutiques de <span className="text-gold">toute l’Afrique</span>
        </h1>
        <p className="mt-1 text-sm text-night-muted">
          {AFRICAN_COUNTRIES.length} pays · choisissez un pays pour voir ses boutiques et ses
          produits.
        </p>
      </section>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Pays">
        <button
          type="button"
          aria-pressed={selected === null}
          onClick={() => {
            onCountry(undefined);
          }}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
        >
          <Globe2 className="h-4 w-4" aria-hidden /> Toute l’Afrique
        </button>
        {withStores.map(chip)}
        {(showAll || (selected !== null && !byCountry.has(selected.code)) ? others : []).map(chip)}
        {!showAll && others.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setShowAll(true);
            }}
            className="inline-flex shrink-0 items-center rounded-full border border-dashed border-border px-3 py-1.5 text-sm font-medium text-primary"
          >
            + {others.length} autres pays
          </button>
        )}
      </div>
      <section className="space-y-4">
        <h2 className="text-lg font-bold">
          {selected ? `${flagOf(selected.code)} ${selected.name}` : "Toutes les boutiques"}
          <span className="ml-2 text-sm font-normal text-muted-foreground">{shown.length}</span>
        </h2>
        {shown.length === 0 ? (
          <Empty
            title={
              selected
                ? `Pas encore de boutique : ${selected.name}`
                : "Aucune boutique pour le moment"
            }
            text="Soyez le premier à ouvrir une boutique dans ce pays, ou explorez les autres pays."
          />
        ) : (
          shown.map((s) => (
            <StoreCard
              key={storeKey(s)}
              store={s}
              products={productsOf(s, listed)}
              onOpenStore={onOpenStore}
              onOpenProduct={onOpenProduct}
            />
          ))
        )}
      </section>
    </div>
  );
}

/** Catalogue par catégories, avec navigation tactile et filtres conservés. */
export function CategoriesView({
  type,
  onType,
  onOpen,
}: {
  type?: string | undefined;
  onType: (type: string) => void;
  onOpen: (id: string) => void;
}): ReactElement {
  const { products } = useProducts();
  const { ids } = usePublishedStores();
  const [q, setQ] = useState("");
  const [niche, setNiche] = useState("");
  const current: ProductType = CATEGORY_LIST.find((c) => c.value === type)?.value ?? "ebook";
  const listed = useMemo(() => products.filter((p) => isListed(p, ids)), [products, ids]);
  const inType = listed.filter((p) => p.type === current);
  const niches = [...new Set(inType.map((p) => p.category.trim()).filter((c) => c !== ""))].sort(
    (a, b) => a.localeCompare(b, "fr"),
  );
  const t = q.trim().toLowerCase();
  const list = inType.filter(
    (p) =>
      (niche === "" || p.category.trim() === niche) &&
      (t === "" || `${p.title} ${p.description} ${p.category}`.toLowerCase().includes(t)),
  );
  const selectedCategory = CATEGORY_LIST.find((c) => c.value === current) ?? CATEGORY_LIST[0]!;
  const SelectedIcon = TYPE_ICON[current];
  return (
    <div className="category-page space-y-6">
      <section className="category-hero night-panel relative overflow-hidden rounded-[1.75rem] p-5 sm:p-8">
        <div className="category-hero-glow" aria-hidden="true" />
        <div className="relative z-10 max-w-2xl">
          <span className="category-eyebrow">
            <Sparkles className="h-3.5 w-3.5" aria-hidden /> LA SÉLECTION MS CHOP
          </span>
          <div className="mt-4 flex items-start gap-3 sm:gap-4">
            <span className="category-hero-icon" aria-hidden>
              <SelectedIcon className="h-6 w-6 sm:h-7 sm:w-7" />
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-extrabold leading-tight sm:text-4xl">
                {selectedCategory.label}
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-night-muted sm:text-base">
                {selectedCategory.hint}. Découvrez les articles des boutiques MS CHOP, comparez les
                offres et trouvez votre prochain coup de cœur.
              </p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2 text-xs font-semibold sm:text-sm">
            <span className="category-hero-stat">
              <ShoppingBag className="h-4 w-4" aria-hidden /> {inType.length} article
              {inType.length > 1 ? "s" : ""}
            </span>
            <span className="category-hero-stat">
              <ShieldCheck className="h-4 w-4" aria-hidden /> Achat protégé
            </span>
            <span className="category-hero-stat">
              <Store className="h-4 w-4" aria-hidden /> Boutiques vérifiées
            </span>
          </div>
        </div>
      </section>

      <section className="category-search-panel" aria-label="Rechercher dans la catégorie">
        <div className="category-search-copy">
          <p className="font-display text-sm font-extrabold">Que recherchez-vous ?</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Titre, sujet ou mot-clé</p>
        </div>
        <ShopSearch
          value={q}
          onChange={setQ}
          placeholder="Ex. business, marketing, guide pratique…"
        />
      </section>

      <nav aria-label="Rayons" className="category-rail">
        {CATEGORY_LIST.map((c) => {
          const Icon = TYPE_ICON[c.value];
          const count = listed.filter((p) => p.type === c.value).length;
          const active = c.value === current;
          return (
            <button
              key={c.value}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => {
                setNiche("");
                onType(c.value);
              }}
              className="category-rail-card"
            >
              <span className="category-rail-icon" aria-hidden>
                <Icon className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-bold">{c.label}</span>
                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                  {c.hint}
                </span>
              </span>
              <span className="category-rail-count">{count}</span>
            </button>
          );
        })}
      </nav>

      <section
        className="category-results space-y-4"
        aria-label={`Articles : ${selectedCategory.label}`}
      >
        <header className="category-results-heading">
          <div>
            <p className="category-section-kicker">À PARCOURIR</p>
            <h2 className="mt-1 text-xl font-extrabold sm:text-2xl">
              {q.trim() ? "Résultats de recherche" : niche || selectedCategory.hint}
            </h2>
          </div>
          <span className="category-result-count">
            {list.length} résultat{list.length > 1 ? "s" : ""}
          </span>
        </header>
        {niches.length > 0 && (
          <div className="category-themes" role="group" aria-label="Filtrer par thème">
            {["", ...niches].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={niche === n}
                onClick={() => {
                  setNiche(n);
                }}
                className="category-theme-chip"
              >
                {n === "" ? "Tous les thèmes" : n}
              </button>
            ))}
          </div>
        )}
        {list.length === 0 ? (
          <Empty
            title="Aucun produit ici pour le moment"
            text="Essayez un autre mot-clé ou explorez un autre rayon."
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
            {list.map((p) => (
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
      </section>
    </div>
  );
}

const AI_IDEAS = [
  "Trouve-moi un e-book pour lancer un petit commerce",
  "Quelle formation pour vendre sur les réseaux sociaux ?",
  "Je cherche un cadeau à moins de 5 000 FCFA",
  "Compare les produits en promotion",
];

/** "Mode IA" tab: describe a need, the assistant answers from the shop catalogue. */
export function AiModeView({
  onOpen,
  onLogin,
}: {
  onOpen: (id: string) => void;
  onLogin: () => void;
}): ReactElement {
  const { user } = useShop();
  const { products } = useProducts();
  const { ids } = usePublishedStores();
  const [round, setRound] = useState(0);
  const trending = useMemo(() => {
    const listed = products.filter((p) => isListed(p, ids));
    const promos = listed.filter((p) => effectivePrice(p) < p.price);
    return [...promos, ...listed.filter((p) => !promos.includes(p))].slice(0, 6);
  }, [products, ids]);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">
        Trouvez le bon produit avec le <span className="text-primary">Mode IA</span>
      </h1>
      {trending.length > 0 && (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {trending.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                onOpen(p.id);
              }}
              className="w-40 shrink-0 overflow-hidden rounded-2xl border border-border bg-card p-2 text-left shadow-frame"
            >
              <span className="relative block aspect-square w-full overflow-hidden rounded-xl bg-secondary">
                {p.image !== undefined && p.image !== "" && (
                  <img
                    src={p.image}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                )}
              </span>
              <span className="mt-2 inline-block rounded-md bg-gold/20 px-1.5 py-0.5 text-[10px] font-bold text-gold-foreground">
                {effectivePrice(p) < p.price ? "En promotion" : "À découvrir"}
              </span>
              <span className="mt-1 line-clamp-2 block min-h-10 text-sm font-semibold leading-5">
                {p.title}
              </span>
              <span className="mt-1 block text-sm font-extrabold">{fcfa(effectivePrice(p))}</span>
            </button>
          ))}
        </div>
      )}
      {user ? (
        <section
          aria-label="Discussion avec l’assistant"
          className="flex max-h-[34rem] flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-frame"
        >
          <header className="flex items-center gap-2 border-b border-border px-4 py-3">
            <Sparkles className="h-5 w-5 text-primary" aria-hidden />
            <p className="min-w-0 flex-1 truncate font-display text-sm font-bold">
              Décrivez votre besoin
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setRound(round + 1);
              }}
            >
              <RotateCcw /> Nouvelle demande
            </Button>
          </header>
          <ChatThread
            key={round}
            welcome="Bonjour ! Dites-moi ce que vous cherchez, votre budget ou votre projet : je vous propose des produits de MS CHOP."
            suggestions={AI_IDEAS}
            ask={(messages) => askAi({ mode: "assistant", messages })}
          />
        </section>
      ) : (
        <section className="rounded-3xl border border-border bg-card p-5 text-center shadow-frame">
          <Sparkles className="mx-auto h-8 w-8 text-primary" aria-hidden />
          <p className="mt-2 font-display font-bold">
            Connectez-vous pour discuter avec l’assistant
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Il répond à partir des produits et des boutiques de MS CHOP.
          </p>
          <Button className="mt-4 bg-brand text-primary-foreground" onClick={onLogin}>
            <LogIn /> Connexion ou inscription
          </Button>
        </section>
      )}
    </div>
  );
}

/** "Messages" tab: notifications, requests and support in one place. */
export function MessagesView({ onLogin }: { onLogin: () => void }): ReactElement {
  const { user } = useShop();
  if (!user) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-bold">Messages</h1>
        <section className="rounded-3xl border border-border bg-card p-5 text-center shadow-frame">
          <Bell className="mx-auto h-8 w-8 text-primary" aria-hidden />
          <p className="mt-2 font-display font-bold">Vos messages vous attendent</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Connectez-vous pour voir vos notifications, vos demandes et vos échanges avec
            l’assistance.
          </p>
          <Button className="mt-4 bg-brand text-primary-foreground" onClick={onLogin}>
            <LogIn /> Connexion ou inscription
          </Button>
        </section>
        <SupportView />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Messages</h1>
      <Tabs defaultValue="notices">
        <TabsList className="w-full">
          <TabsTrigger value="notices" className="flex-1">
            <Bell className="h-4 w-4" /> Notifications
          </TabsTrigger>
          <TabsTrigger value="requests" className="flex-1">
            <Store className="h-4 w-4" /> Demandes
          </TabsTrigger>
          <TabsTrigger value="support" className="flex-1">
            <LifeBuoy className="h-4 w-4" /> Assistance
          </TabsTrigger>
        </TabsList>
        <TabsContent value="notices" className="mt-4">
          <NotificationsView />
        </TabsContent>
        <TabsContent value="requests" className="mt-4">
          <MyRequests />
        </TabsContent>
        <TabsContent value="support" className="mt-4">
          <SupportView />
        </TabsContent>
      </Tabs>
    </div>
  );
}
