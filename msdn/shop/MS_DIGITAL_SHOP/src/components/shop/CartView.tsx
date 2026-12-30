import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { signInAnonymously } from "firebase/auth";
import { z } from "zod";
import { BadgeCheck, CheckCircle2, Loader2, LogIn, MapPin, MessageCircle, Minus, Package, Plus, Store, Trash2, Truck } from "lucide-react";
import { toast } from "sonner";
import { cartProviderSupport } from "@/lib/payment-availability";
import type { ProviderSupport } from "@/lib/payment-availability";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { cartGroups, fcfa } from "@/lib/shop-logic";
import { usePublishedStores } from "./useProducts";
import { HostedCheckout } from "./HostedCheckout";
import type { HostedSession } from "./HostedCheckout";
import { paymentRequest, safePaymentRedirect, fetchAvailability } from "@/lib/shop-payment-client";
import { closeReservedPaymentWindow, openReservedPaymentWindow, reservePaymentWindow } from "@/lib/payment-window";
import type { PaymentProvider } from "@/lib/shop-payment-client";
import { meanRequest, meansFor, phoneProblem } from "@/lib/payment-means";
import type { PayMean } from "@/lib/payment-means";
import { PaymentMeans } from "./PaymentMeans";
import { GlobalLocationFields } from "./GlobalLocationFields";
import { Empty } from "./Catalog";
import { useShop } from "./ShopContext";
import { useSavedAddresses } from "./AccountExtras";
import { COUPON_STORAGE_KEY } from "@/lib/account-extras";
import { whatsappLink } from "@/lib/store-contact";
import { postShop, shopPath } from "@/lib/shop-api-client";
import { auth } from "@/lib/firebase";
import { isGuestEbookCart, isValidGuestEmail } from "@/lib/guest-checkout";

type DeliveryQuote = { quoteId: string; fee: number; expiresAt: number };
import { PaymentModal3DS } from "./PaymentModal3DS";
import type { ActivePaymentSession } from "./PaymentModal3DS";

export function CartView({
  onLogin,
  onOrders,
  onShop,
}: {
  onLogin: () => void;
  onOrders: () => void;
  onShop?: () => void;
}): ReactElement | null {
  const { cart, setQty, setServiceBrief, removeItems, user } = useShop();
  const { stores } = usePublishedStores();
  // "all" pays the whole cart in one payment; a store key pays that shop only.
  const [scope, setScope] = useState("all");
  const [mean, setMean] = useState<PayMean>("mobile_money");
  const [providers, setProviders] = useState<Array<PaymentProvider>>([]);
  const [support, setSupport] = useState<Array<ProviderSupport>>([]);
  const [loaded, setLoaded] = useState(false);
  const [phone, setPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [address, setAddress] = useState("");
  const [deliveryCountry, setDeliveryCountry] = useState("Niger");
  const [deliveryRegion, setDeliveryRegion] = useState("");
  const [deliveryCity, setDeliveryCity] = useState("");
  const [deliveryZone, setDeliveryZone] = useState("");
  const [deliveryMode, setDeliveryMode] = useState<"courier" | "pickup">("courier");
  const [deliveryQuote, setDeliveryQuote] = useState<DeliveryQuote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [coupon, setCoupon] = useState("");
  const [cartReminderConsent, setCartReminderConsent] = useState(false);
  const savedAddresses = useSavedAddresses();
  useEffect(() => {
    if (!user || user.isAnonymous) return;
    const timer = window.setTimeout(() => {
      const payload = cartReminderConsent && cart.length > 0
        ? { action: "upsert", items: cart.map((item) => ({ productId: item.productId, quantity: item.quantity })) }
        : { action: "clear" };
      void postShop("/api/public/shop-abandoned-cart", JSON.stringify(payload), z.object({ ok: z.literal(true) }))
        .catch((error: unknown) => console.warn("Rappel panier non enregistré", error instanceof Error ? error.message : "erreur réseau"));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [cart, cartReminderConsent, user]);

  useEffect(() => {
    // A coupon chosen in "Mes coupons" arrives here once.
    const kept = window.localStorage.getItem(COUPON_STORAGE_KEY);
    if (kept !== null && kept !== "") {
      setCoupon(kept);
      window.localStorage.removeItem(COUPON_STORAGE_KEY);
    }
  }, []);
  const [session, setSession] = useState<ActivePaymentSession | null>(null);
  const [hosted, setHosted] = useState<HostedSession | null>(null);
  const groups = cartGroups(cart);
  const activeScope = scope !== "all" && groups.some((g) => g.key === scope) ? scope : "all";
  const paying = activeScope === "all" ? groups : groups.filter((g) => g.key === activeScope);
  const payItems = paying.flatMap((g) => g.items);
  const paySubtotal = paying.reduce((sum, g) => sum + g.subtotal, 0);
  const payShipping = deliveryMode === "pickup" ? 0 : paying.reduce((sum, g) => sum + g.shipping, 0);
  const payTotal = paySubtotal + payShipping;
  const needsAddress = payItems.some((c) => c.type === "physique");
  const courierCashDue = needsAddress && deliveryMode === "courier" ? (deliveryQuote?.fee ?? 0) : 0;
  const estimatedAllIn = payTotal + courierCashDue;
  const payKey = payItems.map((c) => c.productId).join(",");
  const isMember = user !== null && !user.isAnonymous;
  const guestOnlyEbooks = !isMember && isGuestEbookCart(payItems);
  const missingServiceBrief = payItems.some((item) => item.type === "service" && (item.serviceBrief ?? "").trim().length < 10);
  const freeGuestEbookCart = guestOnlyEbooks && payItems.length > 0 && payItems.every((item) => item.unitPrice === 0) && payShipping === 0;
  const storeName = (key: string, sellerUid: string): string =>
    stores.find((s) => (s.storeId ?? s.ownerUid) === key || s.ownerUid === sellerUid)?.name ??
    "Boutique MSDN";
  useEffect(() => {
    let active = true;
    const storeIds = [...new Set(payItems.map((item) => item.storeId ?? item.sellerUid))];
    async function load(): Promise<void> {
      const d = await fetchAvailability(storeIds);
      if (!active) {
        return;
      }
      setLoaded(true);
      if (d === null) {
        return;
      }
      const stores = cartProviderSupport(d.all ?? d.providers, d.stores);
      const list = stores.flatMap((x) => (x.available ? [x.provider] : []));
      setSupport(stores);
      setProviders(list);
      const offered = meansFor(list);
      setMean((current) => (offered.includes(current) ? current : (offered[0] ?? "mobile_money")));
    }
    void load();
    return () => {
      active = false;
    };
    // payKey names exactly the items being paid.
  }, [payKey]);

  if (cart.length === 0) {
    return (
      <div className="space-y-4 text-center">
        <Empty
          title="Votre panier est vide"
          text="Parcourez la boutique pour ajouter des produits."
        />
        {onShop !== undefined && (
          <Button onClick={onShop} className="bg-brand text-primary-foreground">
            Voir les produits
          </Button>
        )}
      </div>
    );
  }
  const paidIds = payItems.map((c) => c.productId);
  // Only what was paid leaves the cart: the other shops' items stay for their own payment.
  const finishPaid = (): void => {
    removeItems(paidIds);
    setDeliveryQuote(null);
    setScope("all");
    onOrders();
  };
  const means = meansFor(providers);
  const blocked = support.filter((x) => !x.available);

  async function calculateDeliveryQuote() {
    if (!user || user.isAnonymous) {
      onLogin();
      return;
    }
    if (groups.length > 1 && activeScope === "all") {
      toast.error("Pour une livraison par coursier, règle une boutique à la fois afin de créer une mission distincte pour chaque colis.");
      return;
    }
    if (!deliveryCountry.trim() || !deliveryCity.trim() || !deliveryZone.trim()) {
      toast.error("Indiquez le pays, la ville et le quartier.");
      return;
    }
    setQuoteBusy(true);
    setDeliveryQuote(null);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/fn/delivery", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "quote", country: deliveryCountry.trim(), region: deliveryRegion.trim(), city: deliveryCity.trim(), zone: deliveryZone.trim() }),
        cache: "no-store",
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok || !result || typeof result !== "object" || !("quoteId" in result) || !("fee" in result) || !("expiresAt" in result)) {
        const message = result && typeof result === "object" && "message" in result ? String(result.message) : "Aucun tarif de livraison disponible pour cette zone.";
        throw new Error(message);
      }
      const fee = Number(result.fee);
      const expiresAt = Number(result.expiresAt);
      if (typeof result.quoteId !== "string" || !Number.isSafeInteger(fee) || fee < 100 || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        throw new Error("Le devis reçu est invalide. Réessaie.");
      }
      setDeliveryQuote({ quoteId: result.quoteId, fee, expiresAt });
      toast.success("Tarif du livreur calculé. Vous pouvez vérifier le montant avant de payer.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Calcul du tarif impossible.");
    } finally {
      setQuoteBusy(false);
    }
  }

  async function checkout() {
    if (missingServiceBrief) {
      toast.error("Décrivez votre besoin pour chaque service (10 caractères minimum) avant de commander.");
      return;
    }
    const guestCheckout = user === null || user.isAnonymous;
    if (guestCheckout && !guestOnlyEbooks) {
      onLogin();
      return;
    }
    if (guestCheckout && !isValidGuestEmail(guestEmail)) {
      toast.error("Saisissez une adresse e-mail valide pour recevoir votre e-book.");
      return;
    }
    if (needsAddress && deliveryMode === "courier" && (!deliveryQuote || deliveryQuote.expiresAt <= Date.now())) {
      toast.error("Calcule un tarif de livraison valide avant de payer.");
      return;
    }
    if (needsAddress && deliveryMode === "courier" && groups.length > 1 && activeScope === "all") {
      toast.error("Commandez dans une seule boutique à la fois pour une livraison par livreur.");
      return;
    }
    const request = freeGuestEbookCart ? { provider: "moneyfusion" as const } : meanRequest(mean);
    const paymentWindow = request.provider === "moneyfusion" ? reservePaymentWindow() : null;
    setBusy(true);
    try {
      if (guestCheckout && auth().currentUser === null) {
        try {
          await signInAnonymously(auth());
        } catch {
          throw new Error("L’achat sans compte n’est pas activé sur MS CHOP. Activez le fournisseur Connexion anonyme dans Firebase Authentication, puis réessayez.");
        }
      }
      const result = await paymentRequest({
        purpose: "cart",
        provider: request.provider,
        phone: freeGuestEbookCart ? "" : phone.trim(),
        address: address.trim(),
        ...(needsAddress ? { deliveryMode, ...(deliveryMode === "courier" ? { deliveryCountry: deliveryCountry.trim(), deliveryRegion: deliveryRegion.trim(), deliveryCity: deliveryCity.trim(), deliveryZone: deliveryZone.trim(), deliveryQuoteId: deliveryQuote?.quoteId } : {}) } : {}),
        coupon: coupon.trim(),
        items: payItems.map((i) => ({ productId: i.productId, quantity: i.quantity, ...(i.type === "service" ? { serviceBrief: (i.serviceBrief ?? "").trim() } : {}) })),
        komipayMethod: request.komipayMethod,
        payerName: user?.displayName ?? undefined,
        ...(guestCheckout ? { guestEmail: guestEmail.trim().toLowerCase() } : {}),
      });
      if (result.status === "paid") {
        closeReservedPaymentWindow(paymentWindow);
        toast.success(result.message ?? "Commande confirmée");
        if (guestCheckout && freeGuestEbookCart) {
          removeItems(paidIds);
          setDeliveryQuote(null);
          setScope("all");
          const currentUser = auth().currentUser;
          let downloaded = 0;
          if (currentUser !== null) {
            for (const item of payItems) {
              try {
                const response = await fetch(shopPath("/api/public/shop-download"), {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${await currentUser.getIdToken()}` },
                  body: JSON.stringify({ productId: item.productId }),
                });
                if (!response.ok) continue;
                const objectUrl = URL.createObjectURL(await response.blob());
                const anchor = document.createElement("a");
                const filename = response.headers.get("content-disposition")?.match(/filename\*=UTF-8''(.+)$/u)?.[1];
                anchor.href = objectUrl;
                anchor.download = filename ? decodeURIComponent(filename) : item.title;
                anchor.click();
                window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
                downloaded += 1;
              } catch {
                // The secure purchase email remains the recovery path if this browser blocks a download.
              }
            }
          }
          toast.success(downloaded > 0 ? "E-book gratuit obtenu. Le téléchargement a commencé ; un reçu est envoyé par e-mail." : "E-book gratuit obtenu. Consultez votre e-mail pour le reçu et l’accès sécurisé au fichier.");
          return;
        }
        finishPaid();
        return;
      }
      if (
        (result.redirectPortalAuth !== undefined && result.redirectPortalAuth !== "") ||
        (result.codeAchat !== undefined && result.codeAchat !== "") ||
        request.provider === "komipay"
      ) {
        closeReservedPaymentWindow(paymentWindow);
        setSession({
          paymentId: result.paymentId ?? "",
          amount: payTotal,
          title: "Commande MS CHOP",
          redirectPortalAuth: result.redirectPortalAuth,
          providerReference: result.providerReference,
          codeAchat: result.codeAchat,
          cardBrand: result.cardBrand,
          message: result.message,
        });
        return;
      }
      if (
        result.redirectUrl !== undefined &&
        result.redirectUrl !== "" &&
        safePaymentRedirect(result.redirectUrl)
      ) {
        openReservedPaymentWindow(paymentWindow, result.redirectUrl);
        setHosted({
          paymentId: result.paymentId ?? "",
          url: result.redirectUrl,
          amount: payTotal,
          title: `Commande · ${payItems.length} article${payItems.length > 1 ? "s" : ""}`,
        });
        return;
      }
      throw new Error("Lien de paiement indisponible. Vérifiez Mes achats avant de réessayer.");
    } catch (error) {
      closeReservedPaymentWindow(paymentWindow);
      toast.error(
        error instanceof Error ? error.message : "La commande n’a pas pu être enregistrée.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-3">
        <h1 className="text-2xl font-bold">Panier</h1>
        {groups.length > 1 && (
          <p className="rounded-xl bg-secondary px-3 py-2 text-sm text-secondary-foreground">
            Votre panier contient {groups.length} boutiques. Chaque boutique reçoit sa propre
            commande. Vous pouvez tout payer en une fois ou payer boutique par boutique.
          </p>
        )}
        {groups.map((g) => (
          <section
            key={g.key}
            aria-label={storeName(g.key, g.sellerUid)}
            className={`space-y-3 rounded-2xl border bg-card p-3 ${activeScope === g.key ? "border-primary" : "border-border"}`}
          >
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex min-w-0 items-center gap-2 text-base font-bold">
                <Store className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{storeName(g.key, g.sellerUid)}</span>
              </h2>
              {groups.length > 1 && isMember && (
                <Button
                  size="sm"
                  variant={activeScope === g.key ? "default" : "outline"}
                  onClick={() => {
                    setScope(activeScope === g.key ? "all" : g.key);
                  }}
                >
                  {activeScope === g.key ? "Paiement de cette boutique" : "Payer cette boutique"}
                </Button>
              )}
            </header>
            {g.items.map((c) => (
              <div
                key={c.productId}
                className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-3"
              >
                <div className="h-14 w-14 overflow-hidden rounded-xl bg-muted">
                  {c.image !== undefined && c.image !== "" && (
                    <img src={c.image} alt="" className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-medium leading-tight">{c.title}</p>
                  <p className="text-sm font-bold">{fcfa(c.unitPrice)}</p>
                </div>
                <div className="flex items-center gap-0.5">
                  {c.type === "physique" && (
                    <>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Retirer une unité de ${c.title}`}
                        onClick={() => {
                          setQty(c.productId, c.quantity - 1);
                        }}
                      >
                        <Minus />
                      </Button>
                      <span className="w-6 text-center text-sm">{c.quantity}</span>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Ajouter une unité de ${c.title}`}
                        onClick={() => {
                          setQty(c.productId, c.quantity + 1);
                        }}
                      >
                        <Plus />
                      </Button>
                    </>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Supprimer ${c.title}`}
                    onClick={() => {
                      setQty(c.productId, 0);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
                {c.type === "service" && (
                  <div className="col-span-3 space-y-1.5 rounded-xl border border-primary/20 bg-primary/[0.035] p-3">
                    <Label htmlFor={`service-brief-${c.productId}`}>Décrivez votre besoin pour ce service</Label>
                    <Textarea id={`service-brief-${c.productId}`} value={c.serviceBrief ?? ""} onChange={(event) => setServiceBrief(c.productId, event.target.value)} maxLength={1500} rows={3} placeholder="Expliquez ce que vous souhaitez obtenir, les détails utiles et vos préférences…" />
                    <p className="text-xs text-muted-foreground">10 caractères minimum. Ces informations seront transmises au vendeur avec la commande.</p>
                  </div>
                )}
              </div>
            ))}
            {(() => {
              const shop = stores.find((x) => (x.storeId ?? x.ownerUid) === g.key || x.ownerUid === g.sellerUid);
              const phoneNumber = shop?.whatsapp || shop?.phone || "";
              const href = whatsappLink(phoneNumber);
              if (!href) return null;
              const summary = g.items.map((item) => `${item.quantity} × ${item.title} (${fcfa(item.unitPrice * item.quantity)})`).join("\n");
              const message = `Bonjour ${shop?.name || "MS CHOP"}, je souhaite commander :\n${summary}\nTotal articles : ${fcfa(g.subtotal)}. Merci de me confirmer la disponibilité.`;
              const link = `${href}?text=${encodeURIComponent(message)}`;
              return (
                <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-emerald-600/30 bg-emerald-600/10 px-3 py-2 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-600/15 dark:text-emerald-300">
                  <MessageCircle className="h-4 w-4" /> Commander via WhatsApp
                </a>
              );
            })()}
            <dl className="space-y-1 border-t border-border pt-2 text-sm">
              {deliveryMode === "courier" && g.shipping > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <dt>Livraison</dt>
                  <dd>{fcfa(g.shipping)}</dd>
                </div>
              )}
              <div className="flex justify-between font-semibold">
                <dt>Sous-total de la boutique</dt>
                <dd>{fcfa(g.subtotal + (deliveryMode === "pickup" ? 0 : g.shipping))}</dd>
              </div>
            </dl>
          </section>
        ))}
      </div>
      {!isMember && !guestOnlyEbooks ? (
        <div className="mx-auto h-fit w-full max-w-md space-y-3 rounded-2xl border border-border bg-card p-4 shadow-frame lg:mx-0">
          <h2 className="text-lg font-bold">Total</h2>
          <div className="flex justify-between font-display text-lg font-bold">
            <span>
              {cart.length} article{cart.length > 1 ? "s" : ""}
            </span>
            <span>{fcfa(groups.reduce((sum, g) => sum + g.total, 0))}</span>
          </div>
          <p className="text-sm text-muted-foreground">
            La commande contient un article qui nécessite un compte MSDN. Connectez-vous pour continuer. Votre panier est conservé.
          </p>
          <Button onClick={onLogin} className="h-12 w-full bg-brand text-primary-foreground">
            <LogIn /> Se connecter pour payer
          </Button>
        </div>
      ) : (
        <div className="mx-auto h-fit w-full max-w-md space-y-3 rounded-2xl border border-border bg-card p-4 shadow-frame lg:mx-0">
          <h2 className="text-lg font-bold">Paiement</h2>
          {!isMember && (
            <div className="space-y-2 rounded-xl border border-primary/25 bg-primary/[0.04] p-3">
              <p className="text-sm font-semibold">Acheter un e-book sans créer de compte</p>
              <p className="text-xs leading-5 text-muted-foreground">Aucun mot de passe ni inscription MSDN ne sont demandés. Indiquez votre e-mail pour recevoir le reçu et le lien de téléchargement sécurisé. Ouvrez « Mes achats » depuis ce même appareil après le paiement; effacer les données du navigateur peut supprimer la session invitée. Ce mode est réservé aux e-books.</p>
              <Label htmlFor="guest-ebook-email">Adresse e-mail de réception</Label>
              <Input id="guest-ebook-email" type="email" autoComplete="email" inputMode="email" maxLength={254} value={guestEmail} onChange={(event) => setGuestEmail(event.target.value)} placeholder="exemple@email.com" />
            </div>
          )}
          {isMember && (
            <label className="flex items-start gap-2 rounded-xl border border-border bg-secondary/40 p-3 text-xs leading-5 text-muted-foreground">
              <Checkbox checked={cartReminderConsent} onCheckedChange={(value) => setCartReminderConsent(value === true)} className="mt-0.5" />
              <span><strong className="text-foreground">Recevoir un seul rappel par e-mail</strong><br />J’accepte que MS CHOP m’envoie un rappel si ce panier n’est pas réglé après 30 minutes. Le rappel est annulé si mon panier est vidé ou si la commande est payée. Une adresse e-mail vérifiée est nécessaire.</span>
            </label>
          )}
          {groups.length > 1 && (
            <p className="rounded-xl bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground">
              {activeScope === "all"
                ? `Vous payez tout le panier (${groups.length} boutiques). Pour une livraison par coursier, sélectionnez une seule boutique à la fois.`
                : `Vous payez : ${storeName(paying[0]?.key ?? "", paying[0]?.sellerUid ?? "")}. Les autres articles restent dans le panier.`}
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="coupon">Code promotionnel</Label>
            <Input
              id="coupon"
              maxLength={30}
              value={coupon}
              onChange={(e) => {
                setCoupon(e.target.value.toUpperCase());
              }}
              placeholder="Facultatif"
            />
            <p className="text-xs text-muted-foreground">
              La remise sera vérifiée avant l’ouverture du paiement.
            </p>
          </div>
          {needsAddress && (
            <section className="space-y-3 rounded-3xl border border-primary/20 bg-gradient-to-br from-primary/[0.07] via-card to-sky-500/[0.04] p-4 shadow-frame">
              <div className="flex items-start gap-3">
                <div className="rounded-2xl bg-primary/10 p-2.5 text-primary"><Truck className="h-5 w-5" /></div>
                <div>
                  <p className="font-display text-base font-bold">Comment souhaitez-vous recevoir votre commande ?</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">Choisissez le mode de réception avant de payer. Vous pouvez récupérer votre colis à la boutique ou laisser MSDN trouver un livreur.</p>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <button type="button" aria-pressed={deliveryMode === "pickup"} onClick={() => { setDeliveryMode("pickup"); setDeliveryQuote(null); }} className={`group rounded-2xl border p-3 text-left transition ${deliveryMode === "pickup" ? "border-primary bg-primary/10 ring-2 ring-primary/20" : "border-border bg-card/80 hover:border-primary/40"}`}>
                  <span className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 font-semibold"><Package className="h-4 w-4 text-primary" /> Je récupère moi-même</span>{deliveryMode === "pickup" && <CheckCircle2 className="h-5 w-5 text-primary" />}</span>
                  <span className="mt-1.5 block text-xs leading-5 text-muted-foreground">Vous retirez le colis directement auprès du vendeur, à l’adresse de sa boutique.</span>
                </button>
                <button type="button" aria-pressed={deliveryMode === "courier"} onClick={() => { setDeliveryMode("courier"); setDeliveryQuote(null); }} className={`group rounded-2xl border p-3 text-left transition ${deliveryMode === "courier" ? "border-primary bg-primary/10 ring-2 ring-primary/20" : "border-border bg-card/80 hover:border-primary/40"}`}>
                  <span className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 font-semibold"><Truck className="h-4 w-4 text-primary" /> Trouver un livreur</span>{deliveryMode === "courier" && <CheckCircle2 className="h-5 w-5 text-primary" />}</span>
                  <span className="mt-1.5 block text-xs leading-5 text-muted-foreground">MSDN sélectionne automatiquement un livreur vérifié, disponible et adapté à votre zone.</span>
                </button>
              </div>
              {deliveryMode === "courier" ? (
                <div className="space-y-3 rounded-2xl border border-border/80 bg-card/80 p-3">
                  <div className="flex items-center gap-2 text-sm font-semibold"><MapPin className="h-4 w-4 text-primary" /> Adresse de livraison</div>
                  {savedAddresses.length > 0 && (
                    <div className="flex flex-wrap gap-2" aria-label="Mes adresses enregistrées">
                      {savedAddresses.map(([id, a]) => (
                        <Button key={id} type="button" variant="outline" size="sm" onClick={() => { setDeliveryCountry(a.country); setDeliveryRegion(a.region || ""); setDeliveryCity(a.city); setDeliveryZone(a.zone); setAddress(a.details); setDeliveryQuote(null); }}>{a.label}</Button>
                      ))}
                    </div>
                  )}
                  <GlobalLocationFields
                    idPrefix="delivery-location"
                    value={{ country: deliveryCountry, region: deliveryRegion, city: deliveryCity, zone: deliveryZone }}
                    onChange={(patch) => {
                      if (patch.country !== undefined) setDeliveryCountry(patch.country);
                      if (patch.region !== undefined) setDeliveryRegion(patch.region);
                      if (patch.city !== undefined) setDeliveryCity(patch.city);
                      if (patch.zone !== undefined) setDeliveryZone(patch.zone);
                      setDeliveryQuote(null);
                    }}
                  />
                  <div className="space-y-1"><Label htmlFor="address">Adresse détaillée et repère</Label><Input id="address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Rue, repère proche, indications utiles" maxLength={500} /></div>
                  <div className="rounded-2xl border border-primary/15 bg-primary/[0.045] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div><p className="text-sm font-semibold">Tarif du livreur dans cette zone</p><p className="text-[11px] text-muted-foreground">MSDN compare automatiquement les prix des livreurs vérifiés et disponibles.</p></div>
                      <Button type="button" size="sm" disabled={quoteBusy || !deliveryCity.trim() || !deliveryZone.trim()} onClick={() => void calculateDeliveryQuote()} className="shrink-0"><Truck className="h-4 w-4" />{quoteBusy ? "Calcul…" : deliveryQuote ? "Recalculer" : "Calculer le tarif"}</Button>
                    </div>
                    {deliveryQuote && deliveryQuote.expiresAt > Date.now() ? <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3"><div className="flex items-center gap-2"><BadgeCheck className="h-5 w-5 text-emerald-600" /><div><p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Tarif confirmé pour ce quartier</p><p className="text-[10px] text-muted-foreground">À régler directement au livreur à la réception</p></div></div><strong className="text-lg tabular-nums">{fcfa(deliveryQuote.fee)}</strong></div> : <p className="mt-2 text-xs text-muted-foreground">Le tarif sera affiché avant le paiement. Aucun livreur n’est choisi manuellement.</p>}
                  </div>
                </div>
              ) : (
                <p className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3 text-xs leading-5 text-muted-foreground">Aucun livreur ne sera affecté et aucun frais de livraison ne sera ajouté par MSDN. Après paiement, chaque vendeur te communiquera les modalités et le lieu de retrait de sa commande.</p>
              )}
            </section>
          )}
          <div className="space-y-2">
            {!freeGuestEbookCart && <p className="text-sm font-semibold">Moyen de paiement</p>}
            {freeGuestEbookCart ? (
              <p className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3 text-sm text-emerald-800 dark:text-emerald-300">Cet e-book coûte 0 FCFA. Aucun moyen de paiement ni numéro de téléphone n’est nécessaire. Le reçu et le lien sécurisé seront envoyés à votre e-mail.</p>
            ) : !loaded && (
              <p className="text-xs text-muted-foreground">Vérification des moyens acceptés…</p>
            )}
            {!freeGuestEbookCart && means.length > 0 && (
              <PaymentMeans idPrefix="cart" available={means} mean={mean} onMean={setMean} phone={phone} onPhone={setPhone} />
            )}
            {!freeGuestEbookCart && blocked.length > 0 && (
              <p className="rounded-xl bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
                {[...new Set(blocked.flatMap((x) => x.blockedBy))].join(", ")} n’accepte pas tous les moyens de paiement.
                {means.length > 0
                  ? " Les moyens affichés sont acceptés par toutes les boutiques du panier."
                  : " Utilisez « Payer cette boutique » pour régler chaque boutique séparément."}
              </p>
            )}
            {!freeGuestEbookCart && loaded && means.length === 0 && blocked.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Le paiement n’est pas disponible pour le moment. Aucun prélèvement ne peut avoir lieu.
              </p>
            )}
          </div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              checked={accept}
              onCheckedChange={(v) => {
                setAccept(v === true);
              }}
              className="mt-0.5"
            />
            J'accepte les conditions de vente et la politique de remboursement.
          </label>
          <div className="space-y-1 border-t border-border pt-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Sous-total</span>
              <span>{fcfa(paySubtotal)}</span>
            </div>
            {needsAddress && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Frais boutique</span>
                <span>{payShipping ? fcfa(payShipping) : "Offerts"}</span>
              </div>
            )}
            {courierCashDue > 0 && (
              <div className="flex justify-between gap-3 text-amber-700 dark:text-amber-300">
                <span>Tarif livreur (à régler à réception)</span>
                <strong>{fcfa(courierCashDue)}</strong>
              </div>
            )}
          </div>
          <div className="flex justify-between font-display text-lg font-bold">
            <span>À payer en ligne</span>
            <span>{fcfa(payTotal)}</span>
          </div>
          {courierCashDue > 0 && <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold"><span>Coût total estimé</span><span>{fcfa(estimatedAllIn)}</span></div>}
          <Button
            disabled={
              busy ||
              !accept ||
              (!isMember && !isValidGuestEmail(guestEmail)) ||
              (!freeGuestEbookCart && phoneProblem(mean, phone) !== null) ||
              (!freeGuestEbookCart && !means.includes(mean)) ||
              (needsAddress && deliveryMode === "courier" && (!address.trim() || !deliveryCountry.trim() || !deliveryCity.trim() || !deliveryZone.trim() || !deliveryQuote || deliveryQuote.expiresAt <= Date.now() || (groups.length > 1 && activeScope === "all")))
            }
            onClick={() => {
              void checkout();
            }}
            className="h-12 w-full bg-brand text-primary-foreground"
          >
            {busy && <Loader2 className="animate-spin" />}
            {freeGuestEbookCart ? "Obtenir gratuitement · 0 FCFA" : means.length > 0 ? `Payer en ligne ${fcfa(payTotal)}` : "Paiement indisponible"}
          </Button>
        </div>
      )}
      {hosted && (
        <HostedCheckout
          session={hosted}
          onClose={() => {
            setHosted(null);
          }}
          onPaid={() => {
            setHosted(null);
            finishPaid();
          }}
        />
      )}
      {session && (
        <PaymentModal3DS
          session={session}
          onClose={() => {
            setSession(null);
          }}
          onPaid={() => {
            setSession(null);
            finishPaid();
          }}
        />
      )}
    </div>
  );
}
