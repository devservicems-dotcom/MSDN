import { useEffect } from "react";
import type { ReactElement } from "react";
import type { ProductType } from "@/lib/shop-logic";
import { ArrowLeft, BadgeCheck, ChevronRight, Copy, Heart, Share2, ShoppingCart, ShieldCheck, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  effectivePrice,
  fcfa,
  hasVerifiedBadge,
  productAvailability,
  PRODUCT_TYPES,
} from "@/lib/shop-logic";
import { cartItemFrom, TYPE_ICON, Empty } from "./Catalog";
import { isListed, useProducts, usePublishedStores } from "./useProducts";
import { useShop } from "./ShopContext";
import { ReviewsView } from "./ReviewsView";
import { SellerContact } from "./SellerContact";
import { SellerAvatar } from "./SellerAvatar";
import { ReportBox } from "./ReportBox";
import { ProductAssistant } from "./AssistantWidget";
import { copyPublicUrl, productPublicUrl, sharePublicProduct } from "@/lib/product-share";
import { trackShopView } from "@/lib/shop-analytics-client";
import { ref, set } from "firebase/database";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { SellerMarketingPixels } from "./SellerMarketingPixels";

const DELIVERY = {
  ebook: "Téléchargement sécurisé après confirmation du paiement.",
  fichier: "Téléchargement sécurisé après confirmation du paiement.",
  formation: "Accès à la formation après confirmation du paiement.",
  service: "Le vendeur vous contacte pour réaliser le service.",
  physique: "Livraison organisée par le vendeur.",
} satisfies Record<ProductType, string>;

export function ProductDetail({
  id,
  onBack,
  onCart,
  onStore,
  onLogin,
}: {
  id: string;
  onBack: () => void;
  onCart: () => void;
  onStore: (uid: string, storeId?: string) => void;
  onLogin?: (() => void) | undefined;
}): ReactElement {
  const { products, loading, syncing } = useProducts();
  const { ids: publishedStoreIds, stores: publishedStores } = usePublishedStores();
  const { add, cart, user, favorites, toggleFavorite, badges } = useShop();
  const p = products.find((x) => x.id === id);
  useEffect(() => {
    if (p?.id) trackShopView("product", p.id);
  }, [p?.id]);
  const viewerUid = user?.uid;
  useEffect(() => {
    // Keeps the buyer's own "Produits consultés" list; a failed write only skips the entry.
    if (p?.id !== undefined && viewerUid !== undefined && /^[A-Za-z0-9_-]+$/u.test(p.id)) {
      void set(ref(db(), `${SHOP_ROOT}/profiles/${viewerUid}/viewed/${p.id}`), Date.now()).catch(() => {});
    }
  }, [p?.id, viewerUid]);
  // A shared link may point to a product newer than the saved copy: wait for the live catalogue.
  if (loading || publishedStoreIds === null || (syncing && (!p || !isListed(p, publishedStoreIds)))) {
    return (
      <div
        className="grid gap-6 md:grid-cols-2"
        aria-busy="true"
        aria-label="Chargement du produit"
      >
        <div className="aspect-square animate-pulse rounded-3xl bg-muted" />
        <div className="space-y-3">
          <div className="h-8 w-3/4 animate-pulse rounded-lg bg-muted" />
          <div className="h-6 w-1/3 animate-pulse rounded-lg bg-muted" />
          <div className="h-24 animate-pulse rounded-lg bg-muted" />
        </div>
      </div>
    );
  }
  if (!p || !isListed(p, publishedStoreIds)) {
    // Produit supprimé, masqué ou boutique dépubliée : message clair et retour au catalogue.
    return (
      <div className="mx-auto max-w-md space-y-4 text-center">
        <Empty
          title="Produit introuvable"
          text="Ce produit n’est plus disponible : il a peut-être été retiré ou masqué par son vendeur."
        />
        <Button onClick={onBack} className="bg-brand text-primary-foreground">
          Voir le catalogue
        </Button>
      </div>
    );
  }
  const pixelStore = publishedStores.find((store) =>
    (store.storeId ?? store.ownerUid) === (p.storeId ?? p.sellerUid) || store.ownerUid === p.sellerUid,
  );
  const Icon = TYPE_ICON[p.type];
  const price = effectivePrice(p);
  const availability = productAvailability(p);
  const soldOut = !availability.available;
  const inCart = cart.some((c) => c.productId === p.id);
  const publicUrl = productPublicUrl(p.id);
  const productTitle = p.title;
  async function copyLink() {
    try { await copyPublicUrl(publicUrl); toast.success("Lien du produit copié."); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Copie impossible."); }
  }
  async function shareLink() {
    try {
      const result = await sharePublicProduct(productTitle, publicUrl);
      if (result === "copied") toast.success("Lien du produit copié.");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) toast.error(error instanceof Error ? error.message : "Partage impossible.");
    }
  }

  const discount = price < p.price && p.price > 0 ? Math.round((1 - price / p.price) * 100) : 0;
  const favorite = favorites.includes(p.id);

  return (
    <div className="min-w-0 space-y-5">
      {pixelStore && <SellerMarketingPixels storeId={pixelStore.storeId ?? pixelStore.ownerUid} metaPixelId={pixelStore.metaPixelId} tiktokPixelId={pixelStore.tiktokPixelId} />}
      <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2">
        <ArrowLeft /> Retour au catalogue
      </Button>
      <div className="grid min-w-0 gap-5 md:grid-cols-2 md:gap-8">
        <div className="product-image-frame relative aspect-square min-w-0 w-full overflow-hidden rounded-3xl border border-border bg-card shadow-frame md:sticky md:top-20">
          {p.image !== undefined && p.image !== "" ? (
            <img
              src={p.image}
              alt={p.title}
              className="product-image max-h-full max-w-full object-contain object-center"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-secondary">
              <Icon className="h-20 w-20 text-primary/50" />
            </div>
          )}
          {discount > 0 && (
            <span className="absolute left-3 top-3 rounded-full bg-deal px-2.5 py-1 text-xs font-bold text-deal-foreground">
              -{discount}%
            </span>
          )}
          {user && (
            <button
              type="button"
              aria-label={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
              aria-pressed={favorite}
              onClick={() => {
                void toggleFavorite(p.id).catch(() => toast.error("Favori non enregistré. Réessayez."));
              }}
              className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full border border-border bg-card/95 text-foreground shadow-frame backdrop-blur"
            >
              <Heart className={`h-5 w-5 ${favorite ? "fill-deal text-deal" : ""}`} />
            </button>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{PRODUCT_TYPES.find((t) => t.value === p.type)?.label}</Badge>
            <span className="status-pill" data-tone={availability.available ? "success" : "danger"}>
              {availability.label}
            </span>
          </div>
          <h1 className="min-w-0 break-words text-2xl font-bold sm:text-3xl">{p.title}</h1>
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-display text-3xl font-extrabold text-foreground">
            {price === 0 ? "Gratuit" : fcfa(price)}
            {price < p.price && (
              <span className="text-base font-normal text-muted-foreground line-through">
                {fcfa(p.price)}
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={() => {
              onStore(p.sellerUid, p.storeId);
            }}
            className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-border bg-card p-3 text-left transition hover:border-primary/50"
          >
            <SellerAvatar uid={p.sellerUid} className="h-11 w-11" />
            <span className="min-w-0">
              <span className="flex min-w-0 items-center gap-1 text-sm font-semibold">
                <span className="truncate">{p.storeName}</span>
                {hasVerifiedBadge(badges[p.sellerUid]) && (
                  <BadgeCheck className="h-4 w-4 shrink-0 text-primary" aria-label="Vendeur vérifié" />
                )}
              </span>
              <span className="block text-xs text-muted-foreground">Voir la boutique et ses produits</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
          </button>
          {p.description.trim() !== "" && (
            <section className="space-y-1.5">
              <h2 className="text-sm font-bold">Description</h2>
              <p className="whitespace-pre-line break-words text-sm leading-6 text-muted-foreground">{p.description}</p>
            </section>
          )}
          <div className="info-note flex gap-2.5">
            <Truck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <p>
              {DELIVERY[p.type]}
              {p.type === "physique" && (
                <span className="mt-1 block font-semibold">
                  {p.shippingFee !== null && p.shippingFee !== undefined && p.shippingFee !== 0
                    ? `Livraison : ${fcfa(p.shippingFee)}`
                    : "Livraison offerte"}{" "}
                  · suivi du colis inclus
                </span>
              )}
            </p>
          </div>
          <div className="info-note flex gap-2.5" data-tone="gold">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <p>Paiement protégé : le vendeur n’est payé qu’après la livraison.</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => void copyLink()}>
              <Copy className="h-4 w-4" />
              Copier le lien
            </Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => void shareLink()}>
              <Share2 className="h-4 w-4" />
              Partager
            </Button>
          </div>
          <SellerContact
            sellerUid={p.sellerUid}
            {...(p.storeId !== undefined && p.storeId !== "" ? { storeId: p.storeId } : {})}
            productTitle={p.title}
          />
          <ReportBox targetType="product" targetId={p.id} targetUid={p.sellerUid} />
          <div className="sticky bottom-[4.5rem] z-10 -mx-1 flex gap-2 rounded-2xl border border-border bg-card/95 p-2 shadow-frame backdrop-blur lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
            <Button
              disabled={soldOut}
              variant="outline"
              className="h-12 min-w-0 flex-1"
              onClick={() => {
                add(cartItemFrom(p));
                toast.success("Ajouté au panier", { action: { label: "Voir", onClick: onCart } });
              }}
            >
              <ShoppingCart /> <span className="truncate">{inCart ? "Dans le panier" : "Ajouter"}</span>
            </Button>
            <Button
              disabled={soldOut}
              className="h-12 min-w-0 flex-[1.4] bg-brand font-bold text-primary-foreground"
              onClick={() => {
                if (!inCart) {
                  add(cartItemFrom(p));
                }
                onCart();
              }}
            >
              {soldOut ? "Indisponible" : "Acheter maintenant"}
            </Button>
          </div>
        </div>
      </div>
      <ProductAssistant productId={p.id} productTitle={p.title} onLogin={onLogin} />
      <ReviewsView productId={p.id} />
    </div>
  );
}
