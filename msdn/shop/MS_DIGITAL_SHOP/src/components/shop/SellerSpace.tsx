import type { ReactElement, SubmitEvent } from "react";
import { productTypeSchema } from "@/lib/shop-state";
import { readStores } from "@/lib/shop-records";
import { noCleanup } from "@/lib/firebase-read";
import type { StoreInfo } from "@/lib/shop-records";
import { orderAction } from "@/lib/shop-orders-client";
import { useEffect, useMemo, useState } from "react";
import { onValue, push, ref, update } from "firebase/database";
import {
  BadgeCheck,
  Copy,
  Crown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Package,
  Plus,
  Power,
  PowerOff,
  Share2,
  ShoppingBag,
  Trash2,
  Video,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { db, MSDN_VIP_URL, SHOP_ROOT } from "@/lib/firebase";
import {
  effectivePrice,
  fcfa,
  hasVerifiedBadge,
  PRODUCT_TYPES,
  slugify,
  shopCreationPrice,
  textOr,
} from "@/lib/shop-logic";
import type { Product, ProductType } from "@/lib/shop-logic";
import { Empty } from "./Catalog";
import { OrderRow, STATUS, useOrders } from "./OrdersView";
import { SellerOrderTools, SellerPickupCode } from "./OrderTracking";
import { AiDescriptionButton, AiProductDraft } from "./AssistantWidget";
import { useProducts } from "./useProducts";
import { useShop } from "./ShopContext";
import { StoreContact } from "./StoreContact";
import { QrCodeWidget } from "./QrCodeWidget";
import { PromotionsView } from "./PromotionsView";
import { synchronizeProduct } from "@/lib/shop-sync-client";
import { uploadShopMedia, uploadShopProductFile } from "@/lib/cloudinary-client";
import { deleteShopProduct, saveShopProduct } from "@/lib/shop-product-client";
import { notifyEvent, notifyPromotion } from "@/lib/shop-notify-client";
import { WalletBox } from "./WalletBox";
import { PaymentPanel } from "./PaymentPanel";
import { saveShopStore, setShopStoreStatus } from "@/lib/shop-store-client";
import { ClaudeConnectorPanel } from "./ClaudeConnectorPanel";
import { copyPublicUrl, productPublicUrl, sharePublicProduct } from "@/lib/product-share";

export type { StoreInfo } from "@/lib/shop-records";

const DEFAULT_CATEGORIES: Array<ProductType> = ["ebook"];

function filledText(value: string): boolean {
  return value.trim() !== "";
}

// A stored number as the text of a form field; empty when there is none.
function numberText(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

async function syncNow(productId: string): Promise<void> {
  try {
    const result = await synchronizeProduct(productId);
    if ((result.errors?.length ?? 0) > 0) {
      toast.warning(result.message);
    } else {
      toast.success("Synchronisation terminée");
    }
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Synchronisation indisponible");
  }
}

export function SellerSpace(): ReactElement | null {
  const { user, seller, member } = useShop();
  const [stores, setStores] = useState<Array<StoreInfo> | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState("");
  const [creating, setCreating] = useState(false);
  const [creationPaid, setCreationPaid] = useState(false);
  const [draftStoreId, setDraftStoreId] = useState("");

  useEffect(() => {
    if (!user) {
      return noCleanup;
    }
    return onValue(
      ref(db(), `${SHOP_ROOT}/stores`),
      (s) => {
        const list = readStores(s).filter((value) => value.ownerUid === user.uid);
        setStores(list);
        setSelectedStoreId((current) =>
          current && list.some((store) => store.storeId === current)
            ? current
            : (list[0]?.storeId ?? ""),
        );
      },
      () => {
        setStores([]);
      },
    );
  }, [user]);

  if (!user) {
    return null;
  }
  if (stores === null) {
    return <p className="text-muted-foreground">Chargement…</p>;
  }
  const price = shopCreationPrice(member, stores.length);
  if (creating) {
    if (price > 0 && !creationPaid) {
      return (
        <div className="mx-auto max-w-md space-y-4 py-6">
          <h1 className="text-2xl font-bold">Ajouter une boutique</h1>
          <p className="text-sm text-muted-foreground">
            Chaque boutique supplémentaire coûte {fcfa(price)}. Le paiement est vérifié avant la
            publication.
          </p>
          <PaymentPanel
            purpose="shop_creation"
            amount={price}
            title="Droit de création de boutique"
            onPaid={() => {
              setCreationPaid(true);
            }}
          />
          <Button
            variant="ghost"
            onClick={() => {
              setCreating(false);
            }}
          >
            Annuler
          </Button>
        </div>
      );
    }
    return (
      <StoreWizard
        storeId={draftStoreId || user.uid}
        onDone={() => {
          setCreating(false);
          setCreationPaid(false);
          setDraftStoreId("");
        }}
      />
    );
  }
  if (stores.length === 0) {
    return (
      <div className="space-y-5">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-sm font-semibold">Première boutique · 100 % gratuite</p>
          <p className="mt-1 text-sm text-muted-foreground">Créez votre première vitrine sans Pass VIP et sans frais de création. Les commissions sur ventes réussies restent celles affichées avant chaque transaction.</p>
        </div>
        <StoreWizard storeId={user.uid} onDone={() => {}} />
        <ClaudeConnectorPanel storeName="Ma boutique" storeId={user.uid} />
      </div>
    );
  }
  const store = stores.find((value) => value.storeId === selectedStoreId) ?? stores[0];
  if (!store) {
    return null;
  }
  return (
    <SellerDashboard
      store={store}
      storeId={store.storeId ?? user.uid}
      stores={stores}
      onSelectStore={setSelectedStoreId}
      onNewStore={() => {
        setCreationPaid(false);
        setDraftStoreId(crypto.randomUUID().replaceAll("-", ""));
        setCreating(true);
      }}
      limited={!seller}
    />
  );
}

const STEPS = [
  "Identité",
  "Boutique",
  "Catégories",
  "Livraison",
  "Paiements",
  "Politiques",
  "Vérification",
  "Publication",
];

function StoreWizard({
  initial,
  onDone,
  storeId,
}: {
  initial?: StoreInfo;
  onDone?: () => void;
  storeId?: string;
}) {
  const { user } = useShop();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState(initial?.logo ?? "");
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState(initial?.presentationVideo ?? "");
  const [f, setF] = useState({
    sellerName: initial?.sellerName ?? user?.displayName ?? "",
    country: initial?.country ?? "Côte d'Ivoire",
    support: initial?.support ?? user?.email ?? "",
    name: initial?.name ?? "",
    description: initial?.description ?? "",
    metaPixelId: initial?.metaPixelId ?? "",
    tiktokPixelId: initial?.tiktokPixelId ?? "",
    categories: initial?.categories ?? DEFAULT_CATEGORIES,
    delivery: initial?.delivery ?? "Téléchargement immédiat après paiement confirmé.",
    policies:
      initial?.policies ??
      "Produits numériques : pas de remboursement après téléchargement, sauf fichier défectueux.",
    paymentMethods: initial?.paymentMethods ?? [],
    whatsapp: initial?.whatsapp ?? "",
    phone: initial?.phone ?? "",
    contactEmail: initial?.contactEmail ?? user?.email ?? "",
    location: initial?.location ?? "",
    hours: initial?.hours ?? "",
    deliveryMode: initial?.deliveryMode ?? "delivery",
    paymentRelease:
      initial?.paymentRelease ??
      "Le paiement est confirmé automatiquement par le fournisseur. Les fonds sont ensuite disponibles selon les délais de retrait de la plateforme de paiement.",
  });
  const set1 = (k: keyof typeof f, v: string) => {
    setF((x) => ({ ...x, [k]: v }));
  };
  const hasLogo = logoFile !== null || (initial?.logo ?? "") !== "";
  const hasVideo = videoFile !== null || (initial?.presentationVideo ?? "") !== "";
  const valid = [
    filledText(f.sellerName) &&
      filledText(f.support) &&
      (filledText(f.whatsapp) || filledText(f.phone)) &&
      filledText(f.contactEmail) &&
      filledText(f.location),
    f.name.trim().length >= 2 && hasLogo && hasVideo,
    f.categories.length > 0,
    filledText(f.delivery),
    true,
    filledText(f.policies) && filledText(f.paymentRelease),
    filledText(f.name) &&
      filledText(f.sellerName) &&
      hasLogo &&
      hasVideo &&
      f.categories.length > 0,
    true,
  ][step];

  async function save(status: "draft" | "published") {
    if (!user) {
      return;
    }
    if (!hasLogo || !hasVideo) {
      toast.error("Le logo et la vidéo de présentation de la boutique sont obligatoires.");
      return;
    }
    setBusy(true);
    setUploadPct(5);
    try {
      const targetStoreId = storeId ?? initial?.storeId ?? user.uid;
      const logo = logoFile
        ? await uploadShopMedia(logoFile, "store_logo", (p) => {
            setUploadPct(Math.round(p * 0.25));
          })
        : (initial?.logo ?? "");
      const banner = bannerFile
        ? await uploadShopMedia(bannerFile, "store_banner", (p) => {
            setUploadPct(25 + Math.round(p * 0.2));
          })
        : (initial?.banner ?? "");
      const presentationVideo = videoFile
        ? await uploadShopMedia(videoFile, "store_video", (p) => {
            setUploadPct(45 + Math.round(p * 0.5));
          })
        : (initial?.presentationVideo ?? "");
      const now = Date.now();
      await saveShopStore({
        ...f,
        storeId: targetStoreId,
        ownerUid: user.uid,
        slug: slugify(f.name),
        logo,
        banner,
        presentationVideo,
        status,
        createdAt: initial?.createdAt ?? now,
        updatedAt: now,
      });
      toast.success(status === "published" ? "Boutique publiée 🎉" : "Brouillon enregistré");
      if (status === "published") {
        void notifyEvent("store_published");
      }
      onDone?.();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Enregistrement refusé : vos droits vendeur n’ont pas pu être vérifiés.",
      );
    } finally {
      setBusy(false);
      setUploadPct(null);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-5 py-4">
      <div>
        <p className="text-sm text-muted-foreground">
          Étape {step + 1} / {STEPS.length} · {STEPS[step]}
        </p>
        <Progress value={((step + 1) / STEPS.length) * 100} className="mt-2" />
      </div>
      <h1 className="text-2xl font-bold">
        {initial ? "Modifier ma boutique" : "Créer ma boutique"}
      </h1>

      {step === 0 && (
        <div className="space-y-3">
          <Field
            label="Nom du vendeur ou de l'entreprise"
            value={f.sellerName}
            onChange={(v) => {
              set1("sellerName", v);
            }}
          />
          <Field
            label="Pays"
            value={f.country}
            onChange={(v) => {
              set1("country", v);
            }}
          />
          <Field
            label="Contact support (e-mail ou WhatsApp)"
            value={f.support}
            onChange={(v) => {
              set1("support", v);
            }}
          />
          <Field
            label="Numéro WhatsApp (avec indicatif)"
            value={f.whatsapp}
            onChange={(v) => {
              set1("whatsapp", v);
            }}
          />
          <Field
            label="Numéro de téléphone (avec indicatif)"
            value={f.phone}
            onChange={(v) => {
              set1("phone", v);
            }}
          />
          <Field
            label="E-mail de contact"
            value={f.contactEmail}
            onChange={(v) => {
              set1("contactEmail", v);
            }}
          />
          <Field
            label="Lieu (ville, quartier, point de retrait)"
            value={f.location}
            onChange={(v) => {
              set1("location", v);
            }}
          />
          <Field
            label="Horaires (ex. Lun–Sam 9h–19h)"
            value={f.hours}
            onChange={(v) => {
              set1("hours", v);
            }}
          />
          <p className="text-xs text-muted-foreground">
            Au moins un numéro (WhatsApp ou téléphone), l’e-mail et le lieu sont obligatoires.
          </p>
        </div>
      )}
      {step === 1 && (
        <div className="space-y-4">
          <Field
            label="Nom de la boutique *"
            value={f.name}
            onChange={(v) => {
              set1("name", v);
            }}
          />
          <p className="text-xs text-muted-foreground">
            Identifiant public : {slugify(f.name) || "…"}
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="desc">Description</Label>
            <Textarea
              id="desc"
              value={f.description}
              maxLength={600}
              onChange={(e) => {
                set1("description", e.target.value);
              }}
            />
          </div>
          <div className="space-y-1.5 rounded-2xl border border-border bg-card p-4">
            <Label htmlFor="logo" className="flex items-center gap-1.5 font-semibold">
              <ImagePlus className="h-4 w-4 text-primary" /> Logo de la boutique * (obligatoire)
            </Label>
            <Input
              id="logo"
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setLogoFile(file);
                if (file) {
                  setLogoPreview(URL.createObjectURL(file));
                }
              }}
            />
            {logoPreview && (
              <img
                src={logoPreview}
                alt="Aperçu du logo"
                className="mt-2 aspect-square h-16 w-16 rounded-xl border border-border object-cover"
              />
            )}
          </div>
          <div className="space-y-1.5 rounded-2xl border border-border bg-card p-4">
            <Label htmlFor="pres-video" className="flex items-center gap-1.5 font-semibold">
              <Video className="h-4 w-4 text-primary" /> Vidéo de présentation * (obligatoire)
            </Label>
            <p className="text-xs text-muted-foreground">
              Présentez votre boutique et ce que vous vendez en vidéo (MP4, WebM ou MOV · 60 Mo
              max).
            </p>
            <Input
              id="pres-video"
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/*"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setVideoFile(file);
                if (file) {
                  setVideoPreview(URL.createObjectURL(file));
                }
              }}
            />
            {videoPreview && (
              <video
                src={videoPreview}
                controls
                playsInline
                preload="metadata"
                className="mt-2 aspect-video w-full rounded-xl border border-border bg-muted"
              />
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="banner">Bannière (facultative)</Label>
            <Input
              id="banner"
              type="file"
              accept="image/*"
              onChange={(e) => {
                setBannerFile(e.target.files?.[0] ?? null);
              }}
            />
          </div>
        </div>
      )}
      {step === 2 && (
        <div className="grid gap-2">
          {PRODUCT_TYPES.map((t) => (
            <label
              key={t.value}
              className="flex items-center gap-3 rounded-xl border border-border p-3"
            >
              <Checkbox
                checked={f.categories.includes(t.value)}
                onCheckedChange={(v) => {
                  setF((x) => ({
                    ...x,
                    categories:
                      v === true
                        ? [...x.categories, t.value]
                        : x.categories.filter((c) => c !== t.value),
                  }));
                }}
              />
              {t.label}
            </label>
          ))}
        </div>
      )}
      {step === 3 && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="deliv-mode">Mode de remise</Label>
            <select
              id="deliv-mode"
              className="h-10 w-full rounded-lg border border-input bg-card px-3"
              value={f.deliveryMode}
              onChange={(e) => {
                set1("deliveryMode", e.target.value);
              }}
            >
              <option value="delivery">Livraison à domicile possible</option>
              <option value="pickup">Retrait sur place uniquement</option>
              <option value="both">Livraison ou retrait sur place</option>
              <option value="none">Aucune livraison physique (produits numériques)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="deliv">Détails de livraison et délais</Label>
            <Textarea
              id="deliv"
              value={f.delivery}
              onChange={(e) => {
                set1("delivery", e.target.value);
              }}
            />
          </div>
        </div>
      )}
      {step === 4 && (
        <div className="space-y-3">
          <h2 className="font-semibold">Moyens de paiement proposés</h2>
          {["moneyfusion", "komipay"].map((p) => (
            <label key={p} className="flex items-center gap-2">
              <Checkbox
                checked={f.paymentMethods.includes(p)}
                onCheckedChange={(v) => {
                  setF((x) => ({
                    ...x,
                    paymentMethods:
                      v === true
                        ? [...x.paymentMethods, p]
                        : x.paymentMethods.filter((m) => m !== p),
                  }));
                }}
              />
              {p === "moneyfusion" ? "Mobile Money" : "MyNITA / AmanaTa"}
            </label>
          ))}
          <p className="text-sm text-muted-foreground">
            Si vous ne sélectionnez aucun moyen, aucun moyen de paiement ne sera affiché pour vos
            clients. Seuls les moyens réellement activés seront disponibles au paiement.
          </p>
        </div>
      )}
      {step === 5 && (
        <div className="space-y-1.5">
          <Label htmlFor="pol">Conditions, retours et remboursements</Label>
          <Textarea
            id="pol"
            rows={5}
            value={f.policies}
            onChange={(e) => {
              set1("policies", e.target.value);
            }}
          />
          <Label htmlFor="pay-rel">Quand le paiement est versé et quand il peut être retiré</Label>
          <Textarea
            id="pay-rel"
            rows={4}
            value={f.paymentRelease}
            onChange={(e) => {
              set1("paymentRelease", e.target.value);
            }}
          />
          <div className="mt-4 space-y-3 rounded-2xl border border-border bg-secondary/40 p-4">
            <div>
              <h3 className="font-semibold">Mesure publicitaire (facultatif)</h3>
              <p className="text-xs text-muted-foreground">Ajoutez vos identifiants Meta Pixel et TikTok Pixel. Les scripts ne se chargent sur vos pages produit qu'après le consentement explicite du visiteur. N'insérez jamais de code JavaScript ici.</p>
            </div>
            <Field label="ID Meta Pixel (chiffres uniquement)" value={f.metaPixelId} onChange={(v) => set1("metaPixelId", v.replaceAll(/\D/gu, "").slice(0, 32))} />
            <Field label="ID TikTok Pixel (chiffres uniquement)" value={f.tiktokPixelId} onChange={(v) => set1("tiktokPixelId", v.replaceAll(/\D/gu, "").slice(0, 32))} />
          </div>
        </div>
      )}
      {step === 6 && (
        <div className="space-y-3">
          <h2 className="font-semibold">Vérification de la boutique</h2>
          <p className="text-sm text-muted-foreground">
            {f.name} · {f.sellerName} · {f.country}
          </p>
          <p className="text-sm">
            Contact : {f.support} · WhatsApp {f.whatsapp || "—"} · Tél. {f.phone || "—"} ·{" "}
            {f.contactEmail}
          </p>
          <p className="text-sm">
            Lieu : {f.location} · Horaires : {f.hours || "—"}
          </p>
          <p className="text-sm">
            Moyens sélectionnés :{" "}
            {f.paymentMethods.map((m) => (m === "komipay" ? "MyNITA / AmanaTa" : "Mobile Money")).join(", ")}
          </p>
          <p className="text-sm">
            Livraison : {f.deliveryMode} · {f.delivery}
          </p>
          <p className="text-sm">Conditions : {f.policies}</p>
          <p className="text-sm">Paiement et retrait : {f.paymentRelease}</p>
          <p className="text-sm">Pixels : Meta {f.metaPixelId || "non configuré"} · TikTok {f.tiktokPixelId || "non configuré"}</p>
        </div>
      )}
      {step === 7 && (
        <div className="space-y-2 rounded-xl bg-secondary p-4 text-sm">
          <p className="font-display text-lg font-bold">{f.name}</p>
          <p className="text-muted-foreground">{f.description || "Pas de description"}</p>
          <p>
            Vendeur : {f.sellerName} · {f.country}
          </p>
          <p>
            Catégories :{" "}
            {f.categories.map((c) => PRODUCT_TYPES.find((t) => t.value === c)?.label).join(", ")}
          </p>
          <p>
            Logo : {hasLogo ? "Prêt" : "Manquant"} · Vidéo de présentation :{" "}
            {hasVideo ? "Prête" : "Manquante"}
          </p>
          {uploadPct !== null && (
            <div className="space-y-1 pt-2">
              <p className="text-xs text-muted-foreground">Envoi en cours… {uploadPct}%</p>
              <Progress value={uploadPct} />
            </div>
          )}
        </div>
      )}

      <div className="flex gap-2">
        {step > 0 && (
          <Button
            variant="secondary"
            onClick={() => {
              setStep(step - 1);
            }}
          >
            Retour
          </Button>
        )}
        {step < STEPS.length - 1 ? (
          <Button
            disabled={valid !== true}
            className="ml-auto bg-brand text-primary-foreground"
            onClick={() => {
              setStep(step + 1);
            }}
          >
            Continuer
          </Button>
        ) : (
          <div className="ml-auto flex gap-2">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void save("draft");
              }}
            >
              Brouillon
            </Button>
            <Button
              disabled={busy}
              className="bg-brand text-primary-foreground"
              onClick={() => {
                void save("published");
              }}
            >
              {busy && <Loader2 className="animate-spin" />} Publier
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  const id = label.replaceAll(/\W+/gu, "-");
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
    </div>
  );
}

function SellerDashboard({
  store,
  storeId,
  stores,
  onSelectStore,
  onNewStore,
  limited = false,
}: {
  store: StoreInfo;
  storeId: string;
  stores: Array<StoreInfo>;
  onSelectStore: (id: string) => void;
  onNewStore: () => void;
  limited?: boolean;
}) {
  const { user, badges } = useShop();
  const { products } = useProducts();
  const mine = useMemo(
    () => products.filter((p) => p.sellerUid === user?.uid && (p.storeId ?? user?.uid) === storeId),
    [products, user, storeId],
  );
  const orders = useOrders(user ? `${SHOP_ROOT}/sellerOrders/${user.uid}` : null);
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [editStore, setEditStore] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [period, setPeriod] = useState("30");
  const revenue = orders
    .filter((o) => o.status === "paid" || o.status === "delivered")
    .reduce((s, o) => s + o.total, 0);

  const storeSlug = store.slug || slugify(store.name || "");
  const storeLink = `${window.location.origin}/s/${encodeURIComponent(storeSlug)}`;
  async function shareMyStore() {
    try {
      // Desktop browsers have no share sheet.
      if (Object.hasOwn(Navigator.prototype, "share")) {
        await navigator.share({ title: store.name, url: storeLink });
      } else {
        await navigator.clipboard.writeText(storeLink);
        toast.success("Lien de la boutique copié");
      }
    } catch {
      /* partage annulé */
    }
  }
  async function deleteMyStore() {
    if (
      !window.confirm(
        "Supprimer votre boutique et tous ses produits ? Les commandes déjà payées restent visibles par les acheteurs.",
      )
    ) {
      return;
    }
    try {
      await Promise.all(
        mine
          .filter((p) => p.destinations.marketplace || p.destinations.ebooks)
          .map(async (p) => {
            await update(ref(db(), `${SHOP_ROOT}/products/${p.id}`), {
              active: false,
              updatedAt: Date.now(),
            });
            try {
              await synchronizeProduct(p.id);
            } catch {
              // The store is deleted even when the MSDN listing cannot be withdrawn right now.
            }
          }),
      );
      const removed = new Map<string, null>([[`stores/${storeId}`, null]]);
      for (const p of mine) {
        removed.set(`products/${p.id}`, null);
      }
      await update(ref(db(), SHOP_ROOT), Object.fromEntries(removed));
      toast.success("Boutique supprimée");
    } catch {
      toast.error("Suppression refusée");
    }
  }
  async function toggleMyStore() {
    const next = store.status === "published" ? "paused" : "published";
    try {
      await setShopStoreStatus(storeId, next);
      toast.success(next === "paused" ? "Boutique désactivée" : "Boutique activée");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Modification refusée");
    }
  }

  if (editStore) {
    return (
      <StoreWizard
        initial={store}
        storeId={storeId}
        onDone={() => {
          setEditStore(false);
        }}
      />
    );
  }
  if (editing !== null && !limited) {
    return (
      <ProductForm
        store={store}
        storeId={storeId}
        product={editing === "new" ? null : editing}
        duplicate={duplicate}
        onDone={() => {
          setEditing(null);
          setDuplicate(false);
        }}
      />
    );
  }
  const recent = orders.filter(
    (o) => period === "all" || o.createdAt >= Date.now() - Number(period) * 86_400_000,
  );
  const clients = Object.values(
    orders.reduce<Record<string, { email: string; count: number; total: number }>>((acc, o) => {
      const c = acc[o.buyerUid] ?? { email: o.buyerEmail, count: 0, total: 0 };
      c.count++;
      if (["paid", "delivered"].includes(o.status)) {
        c.total += o.total;
      }
      acc[o.buyerUid] = c;
      return acc;
    }, {}),
  );
  function exportOrders() {
    const rows = [
      ["Commande", "Date", "Statut", "Total brut FCFA", "Commission affiliée FCFA", "Net vendeur FCFA"],
      ...recent.map((o) => [
        o.id,
        new Date(o.createdAt).toISOString(),
        o.status,
        String(o.total),
        String(o.affiliateCommission ?? 0),
        String(o.sellerNetTotal ?? o.total),
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob(
        [
          "\uFEFF" +
            rows.map((r) => r.map((v) => `"${v.replaceAll('"', '""')}"`).join(";")).join("\n"),
        ],
        { type: "text/csv;charset=utf-8" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "commandes-msdn.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      {limited && (
        <p className="rounded-lg border border-border bg-secondary p-4 text-sm">
          Accès vendeur limité : vos commandes et votre historique restent disponibles. Renouvelez
          votre VIP ou activez le droit de création pour publier.
        </p>
      )}
      {stores.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3">
          <Label htmlFor="seller-store-select" className="text-sm font-semibold">
            Mes boutiques
          </Label>
          <select
            id="seller-store-select"
            className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
            value={storeId}
            onChange={(event) => {
              onSelectStore(event.target.value);
            }}
          >
            {stores.map((item) => (
              <option key={item.storeId} value={item.storeId}>
                {item.name}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" disabled={limited} onClick={onNewStore}>
            <Plus /> Nouvelle boutique
          </Button>
        </div>
      )}
      {stores.length === 1 && (
        <div className="flex justify-end">
          <Button variant="outline" size="sm" disabled={limited} onClick={onNewStore}>
            <Plus /> Nouvelle boutique
          </Button>
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {store.logo !== undefined && store.logo !== "" ? (
            <img src={store.logo} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
          ) : (
            <div className="h-12 w-12 shrink-0 rounded-xl bg-brand" />
          )}
          <div className="min-w-0">
            <h1 className="line-clamp-2 text-lg font-bold leading-tight sm:text-2xl">{store.name}</h1>
            <p className="flex items-center gap-1 text-sm text-muted-foreground">
              {store.status === "published"
                ? "Publiée"
                : store.status === "paused"
                  ? "En pause"
                  : "Brouillon"}
              {user && hasVerifiedBadge(badges[user.uid]) && (
                <BadgeCheck className="h-4 w-4 text-primary" />
              )}
            </p>
          </div>
        </div>
        {!limited && (
          <Button
            onClick={() => {
              setDuplicate(false);
              setEditing("new");
            }}
            className="bg-brand text-primary-foreground"
          >
            <Plus /> Produit
          </Button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <a
            href={storeLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink />
            Voir ma boutique
          </a>
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void shareMyStore();
          }}
        >
          <Share2 />
          Partager le lien
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={limited}
          onClick={() => {
            void toggleMyStore();
          }}
        >
          {store.status === "published" ? (
            <>
              <PowerOff />
              Désactiver la boutique
            </>
          ) : (
            <>
              <Power />
              Activer la boutique
            </>
          )}
        </Button>
      </div>
      <QrCodeWidget url={storeLink} label={`Boutique ${store.name}`} />

      <Tabs defaultValue="board">
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="board">Tableau de bord</TabsTrigger>
          <TabsTrigger value="products">Produits</TabsTrigger>
          <TabsTrigger value="orders">Commandes</TabsTrigger>
          <TabsTrigger value="store">Boutique</TabsTrigger>
          <TabsTrigger value="stats">Statistiques</TabsTrigger>
          <TabsTrigger value="clients">Clients</TabsTrigger>
          <TabsTrigger value="promotions">Promotions</TabsTrigger>
          <TabsTrigger value="claude">Connecter Claude</TabsTrigger>
        </TabsList>
        <TabsContent value="claude" className="mt-4">
          <ClaudeConnectorPanel storeName={store.name ?? "Ma boutique"} storeId={storeId} />
        </TabsContent>
        <TabsContent value="board" className="mt-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat icon={Wallet} label="Revenus confirmés" value={fcfa(revenue)} />
            <Stat icon={ShoppingBag} label="Commandes" value={String(orders.length)} />
            <Stat
              icon={Loader2}
              label="En attente"
              value={String(orders.filter((o) => o.status === "pending_payment").length)}
            />
            <Stat
              icon={Package}
              label="Produits actifs"
              value={String(mine.filter((p) => p.active).length)}
            />
          </div>
        </TabsContent>
        <TabsContent value="products" className="mt-4 space-y-2">
          {mine.length === 0 ? (
            <Empty
              title="Aucun produit"
              text="Ajoutez votre premier produit avec le bouton « Produit »."
            />
          ) : (
            mine.map((p) => (
              <ProductRow
                key={p.id}
                p={p}
                limited={limited}
                onEdit={() => {
                  setDuplicate(false);
                  setEditing(p);
                }}
                onDuplicate={() => {
                  setDuplicate(true);
                  setEditing(p);
                }}
              />
            ))
          )}
        </TabsContent>
        <TabsContent value="orders" className="mt-4 space-y-2">
          {orders.length === 0 ? (
            <Empty title="Aucune commande" text="Les commandes de vos clients apparaîtront ici." />
          ) : (
            orders.map((o) => (
              <OrderRow key={o.id} o={o}>
                <p className="text-xs text-muted-foreground">
                  Client : {o.buyerEmail} · {o.phone}{" "}
                  {o.address !== undefined && o.address !== "" && `· ${o.address}`}
                </p>
                {o.status === "paid" && o.items?.some((i) => i.type === "physique") && (
                  <div className="space-y-1 rounded-xl border border-primary/20 bg-primary/[0.04] p-3 text-sm">
                    <p className="font-semibold text-primary">{o.deliveryMode === "pickup" ? "Retrait par l’acheteur" : "Livraison gérée par MSDN DELIVERY"}</p>
                    <p className="text-xs text-muted-foreground">{o.deliveryMode === "pickup" ? "Préparez le colis et contactez l’acheteur pour convenir du retrait à la boutique. Aucun livreur n’est affecté." : `Destination : ${[o.deliveryCountry, o.deliveryRegion, o.deliveryCity, o.deliveryZone].filter(Boolean).join(" · ") || "Destination à confirmer"}. MSDN sélectionne automatiquement un livreur vérifié et disponible. Vous n’avez aucun transporteur à choisir.`}</p>
                  </div>
                )}
                {o.status === "paid" && o.items?.some((i) => i.type === "physique") && o.deliveryMode !== "pickup" && <SellerPickupCode orderId={o.id} deliveryMode={o.deliveryMode} />}
                {!limited && <SellerOrderTools o={o} deliveryManaged={o.status === "paid" && !!o.items?.some((i) => i.type === "physique")} />}
                {!o.items?.some((i) => i.type === "physique") && (
                  <select
                    aria-label="Statut"
                    value={o.status}
                    className="rounded-lg border border-border bg-background px-2 py-1 text-sm"
                    onChange={(e) => {
                      void (async (): Promise<void> => {
                        try {
                          await update(ref(db(), SHOP_ROOT), {
                            [`sellerOrders/${o.sellerUid}/${o.id}/status`]: e.target.value,
                            [`buyerOrders/${o.buyerUid}/${o.id}/status`]: e.target.value,
                          });
                          toast.success("Statut mis à jour");
                        } catch {
                          toast.error("Mise à jour refusée");
                        }
                      })();
                    }}
                  >
                    {[...STATUS].flatMap(([k, v]) =>
                      k === o.status || (o.status === "paid" && k === "delivered")
                        ? [
                            <option key={k} value={k}>
                              {v}
                            </option>,
                          ]
                        : [],
                    )}
                  </select>
                )}
              </OrderRow>
            ))
          )}
        </TabsContent>
        <TabsContent value="store" className="mt-4 space-y-3 text-sm">
          {store.presentationVideo !== undefined && store.presentationVideo !== "" && (
            <div className="space-y-1.5">
              <p className="font-semibold">Vidéo de présentation</p>
              <video
                src={store.presentationVideo}
                controls
                playsInline
                preload="metadata"
                className="aspect-video max-w-xl w-full rounded-2xl border border-border bg-muted"
              />
            </div>
          )}
          <p className="text-muted-foreground">{store.description}</p>
          <StoreContact store={store} />
          <p>Politiques : {store.policies}</p>
          <Button
            variant="secondary"
            disabled={limited}
            onClick={() => {
              setEditStore(true);
            }}
          >
            Modifier la boutique
          </Button>
          <Button
            variant="destructive"
            className="ml-2"
            disabled={limited}
            onClick={() => {
              void deleteMyStore();
            }}
          >
            Supprimer la boutique
          </Button>
        </TabsContent>
        <TabsContent value="stats" className="space-y-4 pt-4">
          <WalletBox orders={orders} />
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Période des statistiques"
              className="h-10 rounded-lg border border-input bg-card px-3"
              value={period}
              onChange={(e) => {
                setPeriod(e.target.value);
              }}
            >
              <option value="7">7 derniers jours</option>
              <option value="30">30 derniers jours</option>
              <option value="all">Tout l’historique</option>
            </select>
            <Button variant="outline" onClick={exportOrders}>
              <Download />
              Exporter
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {recent.length} commande{recent.length > 1 ? "s" : ""} ·{" "}
            {fcfa(
              recent
                .filter((o) => ["paid", "delivered"].includes(o.status))
                .reduce((s, o) => s + o.total, 0),
            )}{" "}
            de ventes confirmées. Ces ventes ne représentent pas un solde disponible au retrait.
          </p>
          {mine.map((p) => {
            const sold = recent
              .filter((o) => ["paid", "delivered"].includes(o.status))
              .flatMap((o) => o.items)
              .filter((i) => i.productId === p.id);
            return (
              <div
                key={p.id}
                className="flex justify-between gap-3 border-b border-border py-2 text-sm"
              >
                <span>{p.title}</span>
                <span className="shrink-0">{sold.reduce((s, i) => s + i.quantity, 0)} vendus</span>
              </div>
            );
          })}
        </TabsContent>
        <TabsContent value="clients" className="space-y-3 pt-4">
          {clients.map((c) => (
            <div key={c.email} className="rounded-lg border border-border bg-card p-4 text-sm">
              <p className="break-all font-semibold">{c.email || "Client MSDN"}</p>
              <p className="text-muted-foreground">
                {c.count} commande{c.count > 1 ? "s" : ""} · {fcfa(c.total)} confirmés
              </p>
            </div>
          ))}
        </TabsContent>
        <TabsContent value="promotions">
          <PromotionsView products={mine} limited={limited} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Wallet; label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <Icon className="h-5 w-5 text-primary-glow" />
      <p className="mt-3 font-display text-xl font-bold">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

// Marks the MSDN Marketplace / E-books copies as removed, as the MSDN rules require.
async function unpublishMsdn(id: string) {
  await synchronizeProduct(id);
}

function ProductRow({
  p,
  onEdit,
  onDuplicate,
  limited,
}: {
  p: Product;
  onEdit: () => void;
  onDuplicate: () => void;
  limited: boolean;
}) {
  async function share() {
    if (!p.active || !p.destinations.shop) {
      toast.error("Publiez d’abord ce produit dans MS CHOP pour partager sa page d’achat.");
      return;
    }
    const url = productPublicUrl(p.id);
    try {
      const result = await sharePublicProduct(p.title, url);
      if (result === "copied") toast.success("Lien du produit copié.");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) toast.error(error instanceof Error ? error.message : "Partage impossible.");
    }
  }
  async function copyLink() {
    if (!p.active || !p.destinations.shop) {
      toast.error("Publiez d’abord ce produit dans MS CHOP pour copier le lien de sa page d’achat.");
      return;
    }
    try {
      await copyPublicUrl(productPublicUrl(p.id));
      toast.success("Lien du produit copié.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Copie impossible.");
    }
  }
  async function remove() {
    if (!window.confirm(`Supprimer « ${p.title} » ? Cette action est définitive.`)) {
      return;
    }
    try {
      // The server checks the owner, withdraws the MSDN listing and deletes the product.
      await deleteShopProduct(p.id);
      toast.success("Produit supprimé");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Suppression impossible");
    }
  }
  async function toggle() {
    try {
      await saveShopProduct({
        id: p.id,
        sellerUid: p.sellerUid,
        storeId: p.storeId,
        storeName: p.storeName,
        title: p.title,
        description: p.description,
        type: p.type,
        category: p.category,
        price: p.price,
        promoPrice: p.promoPrice,
        stock: p.stock,
        shippingFee: p.shippingFee,
        image: p.image,
        destinations: p.destinations,
        active: !p.active,
        createdAt: p.createdAt,
        updatedAt: Date.now(),
      });
      if (p.destinations.marketplace || p.destinations.ebooks) {
        // Same call publishes or withdraws: the server reads the saved active flag.
        await unpublishMsdn(p.id).catch(() =>
          toast.warning("Produit enregistré ; synchronisation à reprendre."),
        );
      }
      toast.success(
        p.active ? "Produit masqué (historique conservé)" : "Produit réactivé dans la boutique",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action refusée");
    }
  }
  return (
    <div className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-border bg-card p-3">
      <div className="product-image-frame h-12 w-12 overflow-hidden rounded-lg bg-muted">
        {p.image !== undefined && p.image !== "" && (
          <img
            src={p.image}
            alt=""
            className="product-image max-h-full max-w-full object-contain object-center"
          />
        )}
      </div>
      <Button
        variant="ghost"
        disabled={limited}
        onClick={onEdit}
        className="h-auto min-w-0 flex-col items-start px-0 text-left"
      >
        <p className="truncate font-medium">{p.title}</p>
        <p className="text-xs text-muted-foreground">
          {fcfa(effectivePrice(p))}
          {p.destinations.marketplace && " · Marketplace"}
          {p.destinations.ebooks && " · E-books"}
        </p>
        <span
          className={`mt-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${p.active && p.destinations.shop ? "bg-success/15 text-success" : "bg-deal/15 text-deal"}`}
        >
          {!p.active
            ? "Masqué · invisible pour les clients"
            : p.destinations.shop
              ? "En ligne"
              : "Hors boutique · cochez MS Digital Shop"}
        </span>
      </Button>
      <div className="flex flex-wrap justify-end">
        <Button
          size="icon"
          variant="ghost"
          disabled={limited || !p.active || !p.destinations.shop}
          aria-label="Copier le lien du produit"
          title="Copier le lien public du produit"
          onClick={() => { void copyLink(); }}
        >
          <Copy />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          disabled={limited || !p.active || !p.destinations.shop}
          aria-label="Partager le produit"
          title="Partager la page publique du produit"
          onClick={() => { void share(); }}
        >
          <Share2 />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          disabled={limited}
          aria-label="Dupliquer"
          onClick={onDuplicate}
        >
          <Copy />
        </Button>
        <Button
          size="sm"
          variant={p.active ? "ghost" : "default"}
          disabled={limited}
          aria-label={p.active ? `Masquer ${p.title}` : `Publier ${p.title}`}
          onClick={() => {
            void toggle();
          }}
        >
          {p.active ? <EyeOff /> : <Eye />}
          {p.active ? "" : "Publier"}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          disabled={limited}
          aria-label="Supprimer le produit"
          onClick={() => {
            void remove();
          }}
        >
          <Trash2 />
        </Button>
      </div>
      {p.active && p.destinations.shop && <QrCodeWidget url={productPublicUrl(p.id)} label={`Produit ${p.title}`} />}
      {p.syncErrors !== undefined && p.syncErrors !== "" && (
        <div className="col-span-3 space-y-2 border-t border-border pt-2">
          <p className="text-xs text-destructive">{p.syncErrors}</p>
          <Button
            size="sm"
            variant="outline"
            disabled={limited}
            onClick={() => {
              void syncNow(p.id);
            }}
          >
            Réessayer la synchronisation
          </Button>
        </div>
      )}
    </div>
  );
}

function ProductForm({
  store,
  storeId,
  product,
  onDone,
  duplicate = false,
}: {
  store: StoreInfo;
  storeId: string;
  product: Product | null;
  onDone: () => void;
  duplicate?: boolean;
}) {
  const { user } = useShop();
  const [busy, setBusy] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [saveStatus, setSaveStatus] = useState("");
  const [img, setImg] = useState<File | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({
    title: product ? `${product.title}${duplicate ? " (copie)" : ""}` : "",
    description: product?.description ?? "",
    type: product?.type ?? store.categories[0] ?? "ebook",
    category: product?.category ?? "",
    price: String(product?.price ?? ""),
    promoPrice: numberText(product?.promoPrice),
    affiliateEnabled: product?.affiliateEnabled ?? false,
    affiliateRate: numberText(product?.affiliateRate ?? 15),
    stock: numberText(product?.stock),
    shippingFee: numberText(product?.shippingFee),
    shop: product?.destinations.shop ?? true,
    marketplace: product?.type === "ebook" ? false : (product?.destinations.marketplace ?? false),
    ebooks: product?.destinations.ebooks === true || ((product?.type ?? store.categories[0] ?? "ebook") === "ebook"),
    // A duplicated or new product starts online; an edited one keeps its state until changed here.
    visible: duplicate ? true : (product?.active ?? true),
    ticketingEnabled: product?.ticketingEnabled ?? false,
    eventDate: product?.eventDate ?? "",
    eventLocation: product?.eventLocation ?? "",
  });
  const digital = f.type === "ebook" || f.type === "fichier" || f.type === "formation";

  async function save(e: SubmitEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!user) {
      return;
    }
    const price = Number(f.price);
    if (!f.title.trim() || !Number.isFinite(price) || price < 0) {
      toast.error("Titre et prix valides requis");
      return;
    }
    setBusy(true);
    setUploadPct(1);
    setSaveStatus("Préparation de l’enregistrement…");
    try {
      const id = !duplicate && product ? product.id : push(ref(db(), `${SHOP_ROOT}/products`)).key;
      if (!id) {
        throw new Error("Identifiant produit indisponible");
      }
      const image = img
        ? await uploadShopMedia(img, "product_image", (pct) => {
            setUploadPct(Math.max(1, Math.round(pct * 0.35)));
            setSaveStatus(`Envoi de l’image… ${pct}%`);
          })
        : (product?.image ?? "");
      let uploadedFile: Awaited<ReturnType<typeof uploadShopProductFile>> | null = null;
      if (file) {
        setSaveStatus("Envoi du fichier livré… 0%");
        uploadedFile = await uploadShopProductFile(file, id, (pct) => {
          setUploadPct(35 + Math.round(pct * 0.55));
          setSaveStatus(`Envoi privé vers Cloudinary… ${pct}%`);
        });
      } else if (duplicate && digital) {
        throw new Error("Ajoutez le fichier privé pour la copie du produit.");
      }
      const now = Date.now();
      const doc: Product = {
        id,
        sellerUid: user.uid,
        storeId,
        storeName: store.name,
        title: f.title.trim().slice(0, 120),
        description: f.description.trim().slice(0, 2000),
        type: f.type,
        category: textOr(
          f.category.trim(),
          textOr(PRODUCT_TYPES.find((t) => t.value === f.type)?.label, "Produit"),
        ),
        price,
        promoPrice: f.promoPrice ? Number(f.promoPrice) : null,
        affiliateEnabled: f.affiliateEnabled,
        affiliateRate: f.affiliateEnabled ? Math.min(50, Math.max(10, Math.floor(Number(f.affiliateRate) || 15))) : 0,
        stock: f.type === "physique" && f.stock ? Number(f.stock) : null,
        shippingFee:
          f.type === "physique" && f.shippingFee
            ? Math.max(0, Math.floor(Number(f.shippingFee)))
            : null,
        image,
        destinations: {
          shop: f.shop,
          marketplace: f.marketplace && f.type !== "ebook",
          ebooks: f.ebooks && f.type === "ebook",
        },
        active: f.visible,
        ticketingEnabled: f.type === "formation" && f.ticketingEnabled,
        eventDate: f.type === "formation" && f.ticketingEnabled ? f.eventDate : "",
        eventLocation: f.type === "formation" && f.ticketingEnabled ? f.eventLocation : "",
        createdAt: duplicate ? now : (product?.createdAt ?? now),
        updatedAt: now,
      };
      setSaveStatus("Enregistrement du produit…");
      setUploadPct(95);
      if (uploadedFile !== null && file !== null) {
        setSaveStatus("Enregistrement sécurisé du produit et du fichier…");
      }
      await saveShopProduct(
        doc,
        uploadedFile !== null && file !== null ? { ...uploadedFile, name: file.name } : undefined,
      );
      setUploadPct(100);
      setSaveStatus("Produit enregistré");
      toast.success(product ? "Produit enregistré" : "Produit ajouté");
      if (!product) {
        void notifyEvent("product_published");
      }
      if (doc.promoPrice !== null && doc.promoPrice !== undefined && doc.promoPrice < doc.price && product?.promoPrice !== doc.promoPrice) {
        void notifyPromotion(id);
      }
      onDone();

      // La synchronisation MSDN est volontairement secondaire : une API lente ou indisponible
      // ne doit jamais empêcher l’enregistrement local ni laisser le formulaire bloqué.
      if (
        doc.destinations.marketplace ||
        doc.destinations.ebooks ||
        product?.destinations.marketplace === true ||
        product?.destinations.ebooks === true
      ) {
        void synchronizeProduct(id)
          .then((synced) => {
            const errors = synced.errors ?? [];
            if (errors.length > 0) {
              toast.warning(
                `Produit enregistré, synchronisation à reprendre : ${errors.join(", ")}`,
              );
            }
            return synced;
          })
          .catch(() => {
            toast.warning("Produit enregistré, synchronisation MSDN indisponible.");
          });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Enregistrement refusé. Réessayez.");
    } finally {
      setBusy(false);
      setUploadPct(null);
      setSaveStatus("");
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void save(event);
      }}
      className="mx-auto max-w-xl space-y-4 rounded-3xl border border-border bg-card p-6"
    >
      <h1 className="text-2xl font-bold">{product ? "Modifier le produit" : "Nouveau produit"}</h1>
      {!product && (
        <AiProductDraft
          onDraft={(draft) => {
            setF({
              ...f,
              title: draft.title,
              description: draft.description,
              type: draft.type,
              marketplace: draft.type === "ebook" ? false : f.marketplace,
              ebooks: draft.type === "ebook",
              category: draft.category,
              price: draft.price > 0 ? String(draft.price) : f.price,
            });
          }}
        />
      )}
      <Field
        label="Titre"
        value={f.title}
        onChange={(v) => {
          setF({ ...f, title: v });
        }}
      />
      <div className="space-y-1.5">
        <Label htmlFor="ptype">Type</Label>
        <select
          id="ptype"
          value={f.type}
          onChange={(e) => {
            const next = productTypeSchema.safeParse(e.target.value);
            if (next.success) {
              setF({
                ...f,
                type: next.data,
                marketplace: next.data === "ebook" ? false : f.marketplace,
                ebooks: next.data === "ebook" ? true : false,
              });
            }
          }}
          className="h-10 w-full rounded-md border border-input bg-background px-3"
        >
          {PRODUCT_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <Field
        label="Catégorie (facultatif)"
        value={f.category}
        onChange={(v) => {
          setF({ ...f, category: v });
        }}
      />
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="pdesc">Description</Label>
          <AiDescriptionButton
            title={f.title}
            type={f.type}
            notes={f.description}
            onText={(text) => {
              setF({ ...f, description: text });
            }}
          />
        </div>
        <Textarea
          id="pdesc"
          rows={4}
          maxLength={2000}
          value={f.description}
          onChange={(e) => {
            setF({ ...f, description: e.target.value });
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Prix (FCFA)"
          type="number"
          value={f.price}
          onChange={(v) => {
            setF({ ...f, price: v });
          }}
        />
        <Field
          label="Prix promo (FCFA)"
          type="number"
          value={f.promoPrice}
          onChange={(v) => {
            setF({ ...f, promoPrice: v });
          }}
        />
      </div>
      <section className="space-y-3 rounded-2xl border border-border bg-secondary/40 p-4">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={f.affiliateEnabled} onCheckedChange={(v) => setF({ ...f, affiliateEnabled: v === true })} className="mt-0.5" />
          <span><span className="font-semibold">Autoriser les affiliés à promouvoir ce produit</span><span className="block text-xs text-muted-foreground">La commission est financée par le vendeur et déduite de ses revenus pour cette vente. Aucun coût n’est appliqué sans activation.</span></span>
        </label>
        {f.affiliateEnabled && <Field label="Commission affilié (%) · de 10 à 50" type="number" value={f.affiliateRate} onChange={(v) => setF({ ...f, affiliateRate: v.replaceAll(/[^0-9]/gu, "").slice(0, 2) })} />}
        {f.affiliateEnabled && <p className="text-xs text-muted-foreground">Exemple : à 5 %, une vente de 10 000 F génère 500 F de commission avant libération de la commande.</p>}
      </section>
      {f.type === "physique" && (
        <Field
          label="Stock"
          type="number"
          value={f.stock}
          onChange={(v) => {
            setF({ ...f, stock: v });
          }}
        />
      )}
      {f.type === "physique" && (
        <Field
          label="Frais de livraison (FCFA, 0 = offerte)"
          type="number"
          value={f.shippingFee}
          onChange={(v) => {
            setF({ ...f, shippingFee: v.replaceAll(/\D/gu, "") });
          }}
        />
      )}
      {f.type === "formation" && (
        <section className="space-y-3 rounded-2xl border border-primary/20 bg-primary/[0.04] p-4">
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={f.ticketingEnabled} onCheckedChange={(v) => setF({ ...f, ticketingEnabled: v === true })} className="mt-0.5" />
            <span><span className="font-semibold">Activer la billetterie électronique</span><span className="block text-xs text-muted-foreground">Après paiement confirmé, l’acheteur reçoit un billet avec QR Code unique. Le vendeur pourra le valider une seule fois à l’entrée.</span></span>
          </label>
          {f.ticketingEnabled && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date et heure de l’événement" value={f.eventDate} onChange={(v) => setF({ ...f, eventDate: v })} />
              <Field label="Lieu de l’événement" value={f.eventLocation} onChange={(v) => setF({ ...f, eventLocation: v })} />
            </div>
          )}
        </section>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="pimg">Image</Label>
        <Input
          id="pimg"
          type="file"
          accept="image/*"
          onChange={(e) => {
            setImg(e.target.files?.[0] ?? null);
          }}
        />
      </div>
      {digital && (
        <div className="space-y-1.5">
          <Label htmlFor="pfile">Fichier livré (PDF, EPUB, ZIP…)</Label>
          <Input
            id="pfile"
            type="file"
            accept=".pdf,.epub,.zip,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
            }}
          />
        </div>
      )}
      <label className="flex items-start gap-2 rounded-xl border border-border p-3 text-sm">
        <Checkbox
          checked={f.visible}
          onCheckedChange={(v) => {
            setF({ ...f, visible: v === true });
          }}
          className="mt-0.5"
        />
        <span>
          <span className="font-medium">Visible par les clients</span>
          <span className="block text-xs text-muted-foreground">
            Décochez pour masquer ce produit sans le supprimer.
          </span>
        </span>
      </label>
      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm font-medium">Publier sur</legend>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={f.shop}
            onCheckedChange={(v) => {
              setF({ ...f, shop: v === true });
            }}
          />{" "}
          MS Digital Shop
        </label>
        {f.type !== "ebook" && (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={f.marketplace}
              onCheckedChange={(v) => {
                setF({ ...f, marketplace: v === true });
              }}
            />{" "}
            MSDN Marketplace
          </label>
        )}
        {f.type === "ebook" && (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={f.ebooks}
              onCheckedChange={(v) => {
                setF({ ...f, ebooks: v === true });
              }}
            />{" "}
            MSDN E-books
          </label>
        )}
      </fieldset>
      {busy && uploadPct !== null && (
        <div className="space-y-1 rounded-xl bg-secondary p-3 text-xs text-muted-foreground">
          <p>{saveStatus || "Traitement en cours…"}</p>
          <Progress value={uploadPct} />
        </div>
      )}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Annuler
        </Button>
        <Button type="submit" disabled={busy} className="ml-auto bg-brand text-primary-foreground">
          {busy && <Loader2 className="animate-spin" />}{" "}
          {busy ? saveStatus || "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>
    </form>
  );
}

function ShipForm({ orderId }: { orderId: string }) {
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  async function ship() {
    setBusy(true);
    const r = await orderAction({
      action: "ship",
      orderId,
      carrier: carrier.trim(),
      trackingNumber: tracking.trim(),
      trackingUrl: url.trim() === "" ? undefined : url.trim(),
    });
    setBusy(false);
    if (r.ok) {
      toast.success(r.message);
    } else {
      toast.error(r.message);
    }
  }
  return (
    <div className="space-y-2 rounded-xl border border-dashed border-primary/40 bg-secondary/50 p-3">
      <p className="text-sm font-semibold">Expédier la commande</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input
          aria-label="Transporteur"
          placeholder="Transporteur (ex. DHL, Niger Poste)"
          value={carrier}
          onChange={(e) => {
            setCarrier(e.target.value);
          }}
        />
        <Input
          aria-label="Numéro de suivi"
          placeholder="Numéro de suivi"
          value={tracking}
          onChange={(e) => {
            setTracking(e.target.value);
          }}
        />
        <Input
          aria-label="Lien de suivi"
          placeholder="Lien de suivi https:// (facultatif)"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
          }}
        />
      </div>
      <Button
        size="sm"
        disabled={busy || carrier.trim().length < 2 || tracking.trim().length < 3}
        onClick={() => {
          void ship();
        }}
      >
        {busy && <Loader2 className="animate-spin" />}Marquer comme expédiée
      </Button>
      <p className="text-xs text-muted-foreground">
        Le client reçoit le suivi par e-mail. Les fonds sont libérés à la confirmation de réception,
        ou 7 jours après l’expédition.
      </p>
    </div>
  );
}
