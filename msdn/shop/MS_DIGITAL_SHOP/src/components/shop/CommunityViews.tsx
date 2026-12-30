import { setShopStoreStatus } from "@/lib/shop-store-client";
import type { ReactElement, SubmitEvent } from "react";
import { hasVerifiedBadge, sortedBy } from "@/lib/shop-logic";
import type { Ticket } from "@/lib/shop-records";
import { readStores, ticketSchema } from "@/lib/shop-records";
import { noCleanup, snapshotValues } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { get, onValue, push, ref, set, update } from "firebase/database";
import {
  BadgeCheck,
  ExternalLink,
  Heart,
  LifeBuoy,
  Sparkles,
  PlayCircle,
  Power,
  PowerOff,
  Share2,
  Store,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { db, MSDN_URL, SHOP_ROOT } from "@/lib/firebase";
import { ProductCard, Empty } from "./Catalog";
import { SellerContact } from "./SellerContact";
import { SellerAvatar } from "./SellerAvatar";
import { ReportBox } from "./ReportBox";
import { StoreAssistant } from "./AssistantWidget";
import { useProducts } from "./useProducts";
import { useShop } from "./ShopContext";
import { trackShopView } from "@/lib/shop-analytics-client";
import { shopPath } from "@/lib/shop-api-client";
import type { StoreInfo } from "./SellerSpace";

export function FavoritesView({ onOpen }: { onOpen: (id: string) => void }): ReactElement {
  const { favorites } = useShop();
  const { products } = useProducts();
  const list = products.filter((p) => favorites.includes(p.id) && p.active);
  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-bold">
        <Heart />
        Mes favoris
      </h1>
      {list.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
      ) : (
        <Empty title="Aucun favori" text="Vos produits enregistrés apparaîtront ici." />
      )}
    </div>
  );
}
function shareLink(id: string): string {
  return `${window.location.origin}${window.location.pathname}?boutique=${encodeURIComponent(id)}`;
}

async function shareStore(s: StoreInfo): Promise<void> {
  const link = shareLink(s.storeId ?? s.ownerUid);
  try {
    // Desktop browsers have no share sheet.
    if (Object.hasOwn(Navigator.prototype, "share")) {
      await navigator.share({ title: s.name, url: link });
    } else {
      await navigator.clipboard.writeText(link);
      toast.success("Lien de la boutique copié");
    }
  } catch {
    /* partage annulé */
  }
}

async function toggleStoreStatus(s: StoreInfo) {
  const next = s.status === "published" ? "paused" : "published";
  try {
    await setShopStoreStatus(s.storeId ?? s.ownerUid, next);
    toast.success(next === "paused" ? "Boutique désactivée" : "Boutique activée");
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Modification refusée");
  }
}

function StoreReputation({ storeId }: { storeId: string }): ReactElement {
  const [reputation, setReputation] = useState<{ successfulSales: number; ratingAverage: number | null; ratingCount: number; averageShippingHours: number | null; measuredShippingCount: number } | null>(null);
  useEffect(() => {
    let active = true;
    void fetch(shopPath(`/api/public/shop-store?storeId=${encodeURIComponent(storeId)}`), { cache: "no-store" })
      .then(async (response) => response.ok ? await response.json() as { ok?: boolean; reputation?: typeof reputation } : null)
      .then((payload) => { if (active && payload?.ok && payload.reputation) setReputation(payload.reputation); })
      .catch(() => { if (active) setReputation(null); });
    return () => { active = false; };
  }, [storeId]);
  if (!reputation) return <p className="text-xs text-muted-foreground">Réputation vérifiée en cours de chargement.</p>;
  return (
    <div className="grid grid-cols-1 gap-2 rounded-xl border border-border p-3 text-sm sm:grid-cols-3">
      <div><b>{reputation.ratingAverage === null ? "—" : `${reputation.ratingAverage.toFixed(1).replace(".", ",")}/5`}</b><p className="text-xs text-muted-foreground">{reputation.ratingCount} avis vérifiés</p></div>
      <div><b>{reputation.successfulSales}</b><p className="text-xs text-muted-foreground">Ventes confirmées</p></div>
      <div><b>{reputation.averageShippingHours === null ? "—" : `${reputation.averageShippingHours} h`}</b><p className="text-xs text-muted-foreground">Délai moyen expédition → réception · {reputation.measuredShippingCount} mesures</p></div>
    </div>
  );
}

export function StoresView({
  onOpen,
  selected,
  onLogin,
}: {
  onOpen: (id: string) => void;
  selected?: string;
  onLogin?: () => void;
}): ReactElement {
  const { badges, user } = useShop();
  const { products } = useProducts();
  const [stores, setStores] = useState<Array<StoreInfo>>([]);
  const [loaded, setLoaded] = useState(false);
  const [q, setQ] = useState("");
  const [storeUid, setStoreUid] = useState(selected ?? "");
  useEffect(() => {
    let shopStores: Array<StoreInfo> = [];
    const emit = () => {
      setStores(
        shopStores.filter(
          (x) =>
            x.status === "published" ||
            x.status === "active" ||
            (!!user && x.ownerUid === user.uid),
        ),
      );
      setLoaded(true);
    };
    const a = onValue(
      ref(db(), `${SHOP_ROOT}/stores`),
      (s) => {
        shopStores = readStores(s);
        emit();
      },
      () => {
        emit();
      },
    );
    return () => {
      a();
    };
  }, [user?.uid]);
  const store = stores.find(
    (s) =>
      s.storeId === storeUid ||
      ((s.storeId === undefined || s.storeId === "") && s.ownerUid === storeUid),
  );
  const currentStoreId = store?.storeId ?? store?.ownerUid ?? "";
  useEffect(() => {
    if (currentStoreId) trackShopView("store", currentStoreId);
  }, [currentStoreId]);
  const mine = !!store && !!user && store.ownerUid === user.uid;
  const storeProducts = store
    ? products.filter(
        (p) =>
          p.sellerUid === store.ownerUid &&
          (p.storeId ?? p.sellerUid) === (store.storeId ?? store.ownerUid) &&
          p.active &&
          p.destinations.shop,
      )
    : [];
  if (store) {
    return (
      <div className="space-y-5">
        <Button
          variant="ghost"
          onClick={() => {
            setStoreUid("");
          }}
        >
          Toutes les boutiques
        </Button>
        {mine && store.status !== "published" && (
          <p className="rounded-xl bg-secondary p-3 text-sm">
            Votre boutique est désactivée : seul vous pouvez la voir.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void shareStore(store);
            }}
          >
            <Share2 />
            Partager le lien
          </Button>
          {mine && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void toggleStoreStatus(store);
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
          )}
        </div>
        {store.banner !== undefined && store.banner !== "" && (
          <img
            src={store.banner}
            alt={store.name}
            className="aspect-[3/1] w-full rounded-2xl bg-muted object-cover"
          />
        )}
        <div className="store-profile-header grid w-full justify-items-center gap-3 py-3 text-center">
          <div className="store-profile-logo-ring" aria-label={`Logo de ${store.name}`}>
            {store.logo !== undefined && store.logo !== "" ? (
              <img
                src={store.logo}
                alt={`Logo de ${store.name}`}
                className="store-logo h-full w-full"
                loading="eager"
                decoding="async"
              />
            ) : (
              <div className="store-logo flex h-full w-full items-center justify-center bg-secondary text-3xl font-extrabold text-primary">
                {store.name.trim().slice(0, 1).toUpperCase()}
              </div>
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <h1 className="text-center text-2xl font-bold">{store.name}</h1>
              {hasVerifiedBadge(badges[store.ownerUid]) && (
                <BadgeCheck className="shrink-0 text-primary" aria-label="Boutique vérifiée" />
              )}
            </div>
            <div className="mt-1 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <SellerAvatar uid={store.ownerUid} className="h-6 w-6" />
              {store.sellerName} · {store.country}
            </div>
          </div>
        </div>
        <dl className="store-stats">
          <div>
            <dt>Produits</dt>
            <dd>{storeProducts.length}</dd>
          </div>
          <div>
            <dt>Pays</dt>
            <dd>{store.country || "—"}</dd>
          </div>
          <div>
            <dt>Sur MS CHOP depuis</dt>
            <dd>
              {store.createdAt > 0
                ? new Date(store.createdAt).toLocaleDateString("fr-FR", { month: "short", year: "numeric" })
                : "—"}
            </dd>
          </div>
        </dl>
        <StoreReputation storeId={currentStoreId} />
        <p className="text-muted-foreground">{store.description}</p>
        {store.presentationVideo !== undefined && store.presentationVideo !== "" && (
          <section className="space-y-2">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <PlayCircle className="h-4 w-4 text-primary" />
              Vidéo de présentation de la boutique
            </h2>
            <video
              src={store.presentationVideo}
              controls
              playsInline
              preload="metadata"
              className="aspect-video w-full max-w-2xl rounded-2xl border border-border bg-muted"
            />
          </section>
        )}
        <h2 className="text-base font-bold">Produits de la boutique</h2>
        {storeProducts.length > 0 ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {storeProducts.map((p) => (
              <ProductCard
                key={p.id}
                p={p}
                onOpen={() => {
                  onOpen(p.id);
                }}
              />
            ))}
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
            Cette boutique n’a pas encore de produit en vente.
          </p>
        )}
        {!mine && (
          <StoreAssistant
            storeId={store.storeId ?? store.ownerUid}
            storeName={store.name}
            onLogin={onLogin}
          />
        )}
        {!mine && (
          <ReportBox targetType="store" targetId={store.ownerUid} targetUid={store.ownerUid} />
        )}
        <div className="border-t border-border pt-5">
          <SellerContact sellerUid={store.ownerUid} />
        </div>
        <p className="text-sm">Conditions : {store.policies}</p>
      </div>
    );
  }
  const list = sortedBy(
    stores.filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(q.toLowerCase())),
    (a, b) => Number(b.ownerUid === user?.uid) - Number(a.ownerUid === user?.uid),
  );
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Les boutiques MSDN</h1>
      <Input
        aria-label="Rechercher une boutique"
        placeholder="Rechercher une boutique…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
        }}
      />
      {!loaded ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Chargement des boutiques">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : list.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((s) => (
            <Button
              key={s.storeId ?? s.ownerUid}
              variant="outline"
              onClick={() => {
                setStoreUid(s.storeId ?? s.ownerUid);
              }}
              className="flex h-full flex-col items-center justify-start gap-2 whitespace-normal rounded-2xl p-5 text-center"
            >
              {s.logo !== undefined && s.logo !== "" ? (
                <img src={s.logo} alt={s.name} className="store-logo mx-auto h-16 w-16 shrink-0" />
              ) : (
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-secondary text-primary">
                  <Store className="h-8 w-8" />
                </span>
              )}
              <span className="min-w-0 space-y-1">
                <span className="flex items-center justify-center gap-1 font-semibold">
                  {s.name}
                  {hasVerifiedBadge(badges[s.ownerUid]) && (
                    <BadgeCheck className="h-4 w-4 shrink-0 text-primary" />
                  )}
                </span>
                <span className="line-clamp-3 text-xs text-muted-foreground">
                  {s.description}
                </span>
                {s.presentationVideo !== undefined && s.presentationVideo !== "" && (
                  <span className="flex justify-center">
                    <Badge variant="secondary" className="gap-1 text-[10px]">
                      <PlayCircle className="h-3 w-3 text-primary" />
                      Vidéo
                    </Badge>
                  </span>
                )}
              </span>
            </Button>
          ))}
        </div>
      ) : (
        <Empty title="Aucune boutique publiée" text="Les boutiques des membres apparaîtront ici." />
      )}
    </div>
  );
}

export function SupportView(): ReactElement {
  const { user } = useShop();
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [tickets, setTickets] = useState<Array<Ticket>>([]);
  useEffect(() => {
    if (!user) {
      return noCleanup;
    }
    return onValue(
      ref(db(), `${SHOP_ROOT}/support/${user.uid}`),
      (s) => {
        setTickets(snapshotValues(s, ticketSchema));
      },
      () => {
        setTickets([]);
      },
    );
  }, [user]);
  async function send(e: SubmitEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!user) {
      return;
    }
    setBusy(true);
    try {
      const r = push(ref(db(), `${SHOP_ROOT}/support/${user.uid}`));
      if (!r.key) {
        throw new Error();
      }
      await set(r, {
        id: r.key,
        subject: subject.trim(),
        message: message.trim(),
        status: "open",
        createdAt: Date.now(),
      });
      setSubject("");
      setMessage("");
      toast.success("Votre demande a été envoyée");
    } catch {
      toast.error("Votre demande n’a pas pu être envoyée.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold">
        <LifeBuoy />
        Assistance
      </h1>
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Sparkles className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold">Aide intelligente</h2>
          <p className="text-sm text-muted-foreground">
            {user
              ? "Posez votre question : la réponse vient des informations de l’application. Si elle ne suffit pas, transmettez la conversation au support en un clic."
              : "Connectez-vous pour poser une question à l’aide et transmettre une demande au support."}
          </p>
        </div>
        {user && (
          <Button
            type="button"
            onClick={() => {
              window.dispatchEvent(new Event("msdn-open-assistant"));
            }}
          >
            Poser une question
          </Button>
        )}
      </section>
      <section className="space-y-3">
        {[
          [
            "Quel compte utiliser ?",
            "Votre e-mail et votre mot de passe MS Digital Network sont les mêmes ici. Les sessions ouvertes sur deux sites restent distinctes.",
          ],
          [
            "Comment ouvrir une boutique ?",
            "La première boutique est gratuite pour tout membre non suspendu. La deuxième coûte 2 000 FCFA en paiement unique ; les avantages VIP applicables sont affichés dans l’espace vendeur.",
          ],
          [
            "Quand recevoir mon fichier ?",
            "L’accès s’ouvre uniquement après vérification du paiement. Vous retrouvez ensuite vos fichiers dans Mes achats.",
          ],
          [
            "Combien coûte le badge ?",
            "Le badge bleu coûte 10 000 FCFA dès la première souscription, pour un an. Il s’active après confirmation du paiement et reste distinct de l’abonnement VIP.",
          ],
          [
            "Retours et remboursements",
            "Consultez les conditions de la boutique avant l’achat. Une demande peut être envoyée ici avec la référence de commande.",
          ],
        ].map(([q, a]) => (
          <details key={q} className="border-b border-border py-3">
            <summary className="cursor-pointer font-semibold">{q}</summary>
            <p className="mt-2 text-sm text-muted-foreground">{a}</p>
          </details>
        ))}
      </section>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["help.html", "Aide MS Digital Network"],
            ["tarifs.html", "Tarifs et frais"],
            ["remboursement.html", "Remboursement et annulation"],
            ["contact.html", "Contact"],
          ] as const
        ).map(([path, label]) => (
          <Button key={path} variant="outline" asChild>
            <a href={`${MSDN_URL}${path}`} target="_blank" rel="noopener noreferrer">
              {label}
              <ExternalLink />
            </a>
          </Button>
        ))}
      </div>
      {user && (
        <>
          <form
            onSubmit={(event) => {
              void send(event);
            }}
            className="space-y-3 border-t border-border pt-5"
          >
            <h2 className="text-xl font-bold">Contacter l’assistance</h2>
            <Label htmlFor="subject">Objet / référence de commande</Label>
            <Input
              id="subject"
              value={subject}
              onChange={(e) => {
                setSubject(e.target.value);
              }}
              required
              maxLength={120}
            />
            <Label htmlFor="support-message">Message</Label>
            <Textarea
              id="support-message"
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
              }}
              required
              maxLength={2000}
            />
            <Button type="submit" disabled={busy}>
              Envoyer
            </Button>
          </form>
          {tickets.map((t) => (
            <article key={t.id} className="space-y-1 rounded-lg border border-border bg-card p-4">
              <p className="font-semibold">{t.subject}</p>
              <p className="text-xs text-muted-foreground">
                {t.status === "open" ? "En attente de réponse" : "Traité"}
              </p>
              <p className="text-sm">{t.message}</p>
              {t.reply !== undefined && t.reply !== "" && (
                <p className="border-t border-border pt-2 text-sm text-primary-glow">{t.reply}</p>
              )}
            </article>
          ))}
        </>
      )}
    </div>
  );
}
