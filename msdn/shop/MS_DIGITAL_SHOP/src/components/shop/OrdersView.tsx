import type { ReactElement } from "react";
import { fcfa, sortedBy, textOr } from "@/lib/shop-logic";
import { orderNumber, paymentStatusLabel, providerLabel, purposeLabel } from "@/lib/shop-labels";
import { areDigitalFilesDownloaded } from "@/lib/order-tracking";
import { z } from "zod";
import { libraryItemSchema, paymentRecordSchema } from "@/lib/shop-state";
import type { ClientOrder } from "@/lib/shop-records";
import { clientOrderSchema } from "@/lib/shop-records";
import { noCleanup, snapshotValues } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2, Download, RefreshCw, ShieldCheck, Star, Truck } from "lucide-react";
import { orderAction } from "@/lib/shop-orders-client";
import { toast } from "sonner";
import { auth, db, SHOP_ROOT } from "@/lib/firebase";
import { shopPath } from "@/lib/shop-api-client";
import { paymentRequest } from "@/lib/shop-payment-client";
import type { PaymentRecord } from "@/lib/payment-logic";
import type { LibraryItem } from "@/lib/payment-settlement";
import { Empty } from "./Catalog";
import { useShop } from "./ShopContext";
import { ClaimBox, ClaimSummary, TrackingTimeline } from "./OrderTracking";
import { PaymentModal3DS } from "./PaymentModal3DS";
import { QrCodeWidget } from "./QrCodeWidget";
import type { ActivePaymentSession } from "./PaymentModal3DS";

export type Order = ClientOrder;

export const STATUS = new Map([
  ["pending_payment", "En attente de paiement"],
  ["paid", "Payée"],
  ["delivered", "Livrée"],
  ["cancelled", "Annulée"],
  ["refunded", "Remboursée"],
  ["expired", "Expirée"],
]);

export function useOrders(path: string | null): Array<Order> {
  const [orders, setOrders] = useState<Array<Order>>([]);
  useEffect(() => {
    if (path === null || path === "") {
      return noCleanup;
    }
    return onValue(
      ref(db(), path),
      (s) => {
        setOrders(
          sortedBy(snapshotValues(s, clientOrderSchema), (a, b) => b.createdAt - a.createdAt),
        );
      },
      () => {
        setOrders([]);
      },
    );
  }, [path]);
  return orders;
}

export function OrderRow({ o, children }: { o: Order; children?: React.ReactNode }): ReactElement {
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <p className="truncate text-xs text-muted-foreground">
          N° {orderNumber(o.id)} ·{" "}
          {new Date(o.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
        </p>
        <Badge
          variant={
            o.claim?.status === "open"
              ? "destructive"
              : o.status === "paid" || o.status === "delivered"
                ? "default"
                : o.status === "expired" || o.status === "cancelled"
                  ? "outline"
                  : "secondary"
          }
        >
          {o.claim?.status === "open" ? "Réclamation en cours" : STATUS.get(o.status) ?? "En cours"}
        </Badge>
      </div>
      {o.items?.map((i) => (
        <div key={i.productId} className="space-y-1">
          <p className="text-sm">{i.quantity} × {i.title} — {fcfa(i.unitPrice)}</p>
          {i.type === "service" && i.serviceBrief && <p className="rounded-lg bg-secondary/70 p-2 text-xs leading-5 text-muted-foreground"><strong className="text-foreground">Brief du service :</strong> {i.serviceBrief}</p>}
        </div>
      ))}
      {(o.shippingTotal ?? 0) > 0 && (
        <p className="text-sm text-muted-foreground">Livraison : {fcfa(o.shippingTotal ?? 0)}</p>
      )}
      {(o.discount ?? 0) > 0 && (
        <p className="text-sm text-success">Remise : −{fcfa(o.discount ?? 0)}</p>
      )}
      <p className="font-display font-bold text-primary-glow">{fcfa(o.total)}</p>
      {o.shipping && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-secondary p-3 text-sm">
          <Truck className="h-4 w-4 shrink-0 text-primary" />
          <span className="min-w-0 break-all">
            Expédiée le {new Date(o.shipping.shippedAt).toLocaleDateString("fr-FR")} ·{" "}
            {o.shipping.carrier} · <strong>{o.shipping.trackingNumber}</strong>
          </span>
          {o.shipping.trackingUrl !== undefined && o.shipping.trackingUrl !== "" && (
            <a
              href={o.shipping.trackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-primary underline"
            >
              Suivre le colis
            </a>
          )}
        </div>
      )}
      <TrackingTimeline o={o} />
      {o.claim && <ClaimSummary claim={o.claim} />}
      {o.claim?.status === "open" ? (
        <p className="flex items-center gap-1.5 text-sm text-destructive">
          <ShieldCheck className="h-4 w-4" />
          {o.claim.reason === "Commande non reçue" ? "Réception contestée" : "Commande contestée"} · examen en cours
        </p>
      ) : o.buyerConfirmedAt !== undefined && o.buyerConfirmedAt !== 0 ? (
        <p className="flex items-center gap-1.5 text-sm text-success">
          <CheckCircle2 className="h-4 w-4" />
          Réception confirmée
        </p>
      ) : (
        o.status === "paid" && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Paiement protégé : fonds conservés par MS Digital Shop jusqu’à la livraison
          </p>
        )
      )}
      {children}
    </div>
  );
}

function BuyerDeliveryCode({ orderId, deliveryMode }: { orderId: string; deliveryMode?: "courier" | "pickup" | undefined }): ReactElement | null {
  const { user } = useShop();
  const [mission, setMission] = useState<{
    id: string;
    status: string;
    courierContact?: { name: string; phone: string; verified: boolean } | null;
    courierPublicUrl?: string | null;
    myReview?: { rating: number; comment?: string } | null;
  } | null>(null);
  const [code, setCode] = useState("");
  const [expiresAt, setExpiresAt] = useState(0);
  const [busyCode, setBusyCode] = useState(false);
  const [rating, setRating] = useState(0);
  const [reviewComment, setReviewComment] = useState("");
  const [busyReview, setBusyReview] = useState(false);
  useEffect(() => {
    let active = true;
    async function load(): Promise<void> {
      if (!user) return;
      try {
        const response = await fetch("/fn/delivery", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${await user.getIdToken()}` },
          body: JSON.stringify({ action: "overview" }),
          cache: "no-store",
        });
        const payload: unknown = await response.json();
        if (!response.ok || !payload || typeof payload !== "object") return;
        const rows: unknown[] = "missions" in payload && Array.isArray(payload.missions) ? payload.missions : [];
        const current = rows.find((item) => {
          if (!item || typeof item !== "object") return false;
          const row = item as Record<string, unknown>;
          return typeof row.id === "string" && typeof row.orderId === "string" && typeof row.status === "string" &&
            row.orderId === orderId && row.myRole === "buyer";
        });
        if (active && current && typeof current === "object") {
          const row = current as Record<string, unknown>;
          const contact = row.courierContact && typeof row.courierContact === "object" ? row.courierContact as Record<string, unknown> : null;
          const myReview = row.myReview && typeof row.myReview === "object" ? row.myReview as Record<string, unknown> : null;
          setMission({
            id: String(row.id),
            status: String(row.status),
            courierContact: contact ? { name: String(contact.name || "Livreur"), phone: String(contact.phone || ""), verified: contact.verified === true } : null,
            courierPublicUrl: typeof row.courierPublicUrl === "string" ? row.courierPublicUrl : null,
            myReview: myReview && Number.isInteger(Number(myReview.rating))
              ? { rating: Number(myReview.rating), comment: typeof myReview.comment === "string" ? myReview.comment : "" }
              : null,
          });
        }
      } catch {
        // Le suivi reste disponible dans l’espace MSDN si le service est momentanément hors ligne.
      }
    }
    void load();
    const timer = window.setInterval(() => { void load(); }, 25_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [orderId, user?.uid]);

  async function generateCode(): Promise<void> {
    if (!user || !mission || busyCode) return;
    setBusyCode(true);
    try {
      const response = await fetch("/fn/delivery", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ action: "issue_code", missionId: mission.id }),
        cache: "no-store",
      });
      const payload: unknown = await response.json();
      if (!response.ok || !payload || typeof payload !== "object" || !("code" in payload) || typeof payload.code !== "string") {
        const message = payload && typeof payload === "object" && "message" in payload ? String(payload.message) : "Code indisponible pour le moment.";
        throw new Error(message);
      }
      setCode(payload.code);
      setExpiresAt("expiresAt" in payload && typeof payload.expiresAt === "number" ? payload.expiresAt : Date.now() + 30 * 60 * 1000);
      toast.success("Code de remise généré. Gardez-le privé jusqu’à la réception du colis.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Code indisponible.");
    } finally {
      setBusyCode(false);
    }
  }
  if (deliveryMode === "pickup") {
    return <p className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-3 text-xs leading-5 text-muted-foreground">Retrait à la boutique : le vendeur prépare votre colis et vous communiquera le lieu et les modalités de retrait. Aucun livreur ni frais de livraison MSDN ne sont affectés.</p>;
  }
  if (!mission) {
    return <p className="rounded-xl border border-primary/15 bg-primary/[0.03] p-3 text-xs text-muted-foreground">MSDN DELIVERY recherche automatiquement un livreur vérifié et disponible dans la zone indiquée. Le nom et le numéro du partenaire apparaîtront ici dès qu’il aura accepté la mission.</p>;
  }
  if (mission.status === "delivered") {
    return (
      <div className="space-y-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
        <p className="text-xs text-muted-foreground">Livraison confirmée : le code de réception a été validé. Votre commande est marquée comme remise.</p>
        {mission.courierPublicUrl && (
          <a className="text-xs font-semibold text-primary underline" href={mission.courierPublicUrl} target="_blank" rel="noopener noreferrer">Voir le profil public du livreur</a>
        )}
        {mission.myReview ? (
          <div className="space-y-1" aria-label={`Avis publié, ${mission.myReview.rating} étoiles`}>
            <p className="flex items-center gap-1 text-sm font-semibold text-amber-600">
              {Array.from({ length: 5 }, (_, index) => <Star key={index} className={`h-4 w-4 ${index < mission.myReview!.rating ? "fill-amber-400 text-amber-500" : "text-muted-foreground/40"}`} />)}
              <span className="ml-1">Avis envoyé</span>
            </p>
            {mission.myReview.comment && <p className="text-xs text-muted-foreground">{mission.myReview.comment}</p>}
          </div>
        ) : mission.courierPublicUrl ? (
          <form className="space-y-2" onSubmit={(event) => {
            event.preventDefault();
            if (!user || rating < 1 || busyReview) return;
            setBusyReview(true);
            void (async () => {
              try {
                const response = await fetch("/fn/delivery", {
                  method: "POST",
                  headers: { "content-type": "application/json", authorization: `Bearer ${await user.getIdToken()}` },
                  body: JSON.stringify({ action: "submit_courier_review", missionId: mission.id, rating, comment: reviewComment.trim() }),
                  cache: "no-store",
                });
                const payload: unknown = await response.json();
                if (!response.ok || !payload || typeof payload !== "object" || !("ok" in payload) || payload.ok !== true) {
                  const message = payload && typeof payload === "object" && "message" in payload ? String(payload.message) : "Avis indisponible.";
                  throw new Error(message);
                }
                setMission((current) => current ? { ...current, myReview: { rating, comment: reviewComment.trim() } } : current);
                toast.success("Merci ! Ton avis vérifié a été publié.");
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "Impossible d’envoyer l’avis.");
              } finally {
                setBusyReview(false);
              }
            })();
          }}>
            <p className="text-sm font-semibold">Notez votre livreur</p>
            <div className="flex items-center gap-1" role="group" aria-label="Choisir une note de 1 à 5 étoiles">
              {Array.from({ length: 5 }, (_, index) => {
                const value = index + 1;
                return (
                  <button key={value} type="button" aria-label={`${value} étoile${value > 1 ? "s" : ""}`} aria-pressed={rating === value} onClick={() => setRating(value)} disabled={busyReview} className="rounded-md p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                    <Star className={`h-7 w-7 ${value <= rating ? "fill-amber-400 text-amber-500" : "text-muted-foreground/40"}`} />
                  </button>
                );
              })}
            </div>
            <Textarea value={reviewComment} onChange={(event) => setReviewComment(event.target.value)} maxLength={800} rows={2} placeholder="Commentaire facultatif sur la livraison…" aria-label="Commentaire sur le livreur" />
            <Button size="sm" type="submit" disabled={rating < 1 || busyReview}>{busyReview ? "Publication…" : "Publier mon avis vérifié"}</Button>
          </form>
        ) : null}
      </div>
    );
  }
  if (!["picked_up", "in_transit"].includes(mission.status)) {
    const message = mission.status === "offered"
      ? "un livreur vérifié a été sollicité automatiquement et doit accepter la mission."
      : mission.status === "accepted"
        ? "le livreur a accepté et prépare la récupération du colis."
        : mission.status === "transfer_pending"
          ? "MSDN sélectionne automatiquement un livreur remplaçant."
          : mission.status === "declined"
            ? "le partenaire précédent a décliné ; MSDN recherche automatiquement un autre livreur."
            : "le suivi de votre livraison est en cours de mise à jour.";
    return <div className="space-y-2 rounded-xl bg-secondary/70 p-3 text-xs text-muted-foreground"><p>MSDN DELIVERY : {message}</p>{mission.courierContact && <CourierContactCard contact={mission.courierContact} />}</div>;
  }
  return (
    <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/[0.04] p-3">
      {mission.courierContact && <CourierContactCard contact={mission.courierContact} />}
      <p className="text-sm font-semibold">Code sécurisé de réception</p>
      <p className="text-xs text-muted-foreground">Générez ce code lorsque le livreur approche. Donnez-le uniquement après avoir reçu et vérifié votre colis. Il expire après 30 minutes.</p>
      {code && <div className="flex items-center justify-between gap-3 rounded-xl bg-card p-3"><span className="font-mono text-2xl font-extrabold tracking-[0.25em] text-primary">{code}</span><span className="text-right text-[10px] text-muted-foreground">Expire<br />{new Date(expiresAt).toLocaleTimeString("fr-FR")}</span></div>}
      <Button size="sm" disabled={busyCode} onClick={() => void generateCode()}>{busyCode ? "Génération…" : code ? "Générer un nouveau code" : "Afficher mon code de réception"}</Button>
    </div>
  );
}

function CourierContactCard({ contact }: { contact: { name: string; phone: string; verified: boolean } }): ReactElement {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3">
      <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Livreur affecté {contact.verified ? "· profil vérifié" : ""}</p><p className="mt-0.5 truncate text-sm font-semibold">{contact.name}</p><p className="text-xs text-muted-foreground">Numéro communiqué après acceptation</p></div>
      {contact.phone && <a href={`tel:${contact.phone}`} className="inline-flex min-h-10 items-center rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700">Appeler · {contact.phone}</a>}
    </div>
  );
}

interface BuyerTicket {
  id: string;
  ticketNo?: number;
  title: string;
  eventDate?: string;
  eventLocation?: string;
  status: "valid" | "used" | "cancelled";
  checkinPath: string;
}

export function OrdersView(): ReactElement | null {
  const { user, clearCart } = useShop();
  const orders = useOrders(user ? `${SHOP_ROOT}/buyerOrders/${user.uid}` : null);
  const [tickets, setTickets] = useState<Array<BuyerTicket>>([]);
  const [ticketsError, setTicketsError] = useState("");
  useEffect(() => {
    let active = true;
    async function loadTickets(): Promise<void> {
      if (!user) { setTickets([]); return; }
      try {
        const response = await fetch(shopPath("/api/public/shop-tickets"), {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
          cache: "no-store",
        });
        const payload: unknown = await response.json();
        if (!response.ok || !payload || typeof payload !== "object" || !("tickets" in payload) || !Array.isArray(payload.tickets)) {
          throw new Error(payload && typeof payload === "object" && "message" in payload ? String(payload.message) : "Billets indisponibles.");
        }
        const parsed = payload.tickets.filter((row): row is BuyerTicket => !!row && typeof row === "object" && "id" in row && typeof row.id === "string" && "title" in row && typeof row.title === "string" && "status" in row && ["valid", "used", "cancelled"].includes(String(row.status)) && "checkinPath" in row && typeof row.checkinPath === "string");
        if (active) { setTickets(parsed); setTicketsError(""); }
      } catch (error) {
        if (active) setTicketsError(error instanceof Error ? error.message : "Billets indisponibles.");
      }
    }
    void loadTickets();
    return () => { active = false; };
  }, [user?.uid]);
  const [payments, setPayments] = useState<Array<PaymentRecord>>([]);
  const [library, setLibrary] = useState<Array<LibraryItem>>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState(false);
  const [modalSession, setModalSession] = useState<ActivePaymentSession | null>(null);
  useEffect(() => {
    if (!user) {
      return noCleanup;
    }
    const a = onValue(
      ref(db(), `${SHOP_ROOT}/payments/${user.uid}`),
      (s) => {
        setPayments(
          sortedBy(
            snapshotValues(s, paymentRecordSchema),
            (first, second) => second.createdAt - first.createdAt,
          ),
        );
        setError(false);
      },
      () => {
        setError(true);
      },
    );
    const b = onValue(
      ref(db(), `${SHOP_ROOT}/library/${user.uid}`),
      (s) => {
        setLibrary(snapshotValues(s, libraryItemSchema).filter((i) => i.active));
      },
      () => {
        setLibrary([]);
      },
    );
    return () => {
      a();
      b();
    };
  }, [user]);
  async function verify(p: PaymentRecord) {
    setBusy(p.id);
    try {
      const result = await paymentRequest({ paymentId: p.id });
      if (result.status === "paid") {
        if (p.purpose === "cart") {
          clearCart();
        }
        toast.success(result.message ?? "Paiement confirmé");
      } else {
        toast.info(result.message ?? "Paiement en attente");
      }
    } catch (error_) {
      toast.error(error_ instanceof Error ? error_.message : "Vérification indisponible");
    } finally {
      setBusy("");
    }
  }
  async function download(i: LibraryItem) {
    if (!user) {
      return;
    }
    setBusy(i.productId);
    try {
      const response = await fetch(shopPath("/api/public/shop-download"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${await user.getIdToken()}`,
        },
        body: JSON.stringify({ productId: i.productId }),
      });
      if (!response.ok) {
        const failure: unknown = await response.json();
        const e = z.object({ message: z.string() }).safeParse(failure);
        throw new Error(e.success ? e.data.message : "Téléchargement non disponible");
      }
      const fileBlob = await response.blob();
      const url = URL.createObjectURL(fileBlob);
      const a = document.createElement("a");
      a.href = url;
      const filename = response.headers
        .get("content-disposition")
        ?.match(/filename\*=UTF-8''(.+)$/u)?.[1];
      a.download =
        filename !== undefined && filename !== "" ? decodeURIComponent(filename) : i.title;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);

      const matchingOrder = orders.find((order) =>
        (order.status === "paid" || order.status === "delivered") &&
        order.paymentId === i.paymentId &&
        order.sellerUid === i.sellerUid &&
        (order.items ?? []).some((item) =>
          item.productId === i.productId && ["ebook", "fichier", "formation"].includes(item.type ?? ""),
        ),
      );
      if (matchingOrder !== undefined) {
        try {
          const confirmation = await orderAction({
            action: "download_confirm",
            orderId: matchingOrder.id,
            productId: i.productId,
          });
          if (!confirmation.ok) {
            toast.info("Le fichier a été transmis. Le suivi de livraison sera actualisé au prochain téléchargement.");
          }
        } catch {
          toast.info("Le fichier a été transmis. La mise à jour du suivi est temporairement indisponible.");
        }
      }
    } catch (error_) {
      toast.error(error_ instanceof Error ? error_.message : "Téléchargement indisponible");
    } finally {
      setBusy("");
    }
  }
  if (!auth().currentUser) {
    return null;
  }
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Mes achats</h1>
      {(tickets.length > 0 || ticketsError !== "") && (
        <section className="space-y-3 rounded-3xl border border-primary/15 bg-gradient-to-br from-primary/[0.06] to-card p-4 sm:p-5">
          <div><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">MS CHOP · Billetterie</p><h2 className="mt-1 text-lg font-black">Mes billets électroniques</h2><p className="mt-1 text-sm text-muted-foreground">Chaque QR Code est personnel et ne peut être validé qu’une seule fois par le vendeur de l’événement.</p></div>
          {ticketsError && <p role="alert" className="text-xs text-destructive">{ticketsError}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {tickets.map((ticket) => (
              <article key={ticket.id} className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2"><h3 className="font-bold">{ticket.title}{ticket.ticketNo ? ` · Billet ${ticket.ticketNo}` : ""}</h3><Badge variant={ticket.status === "valid" ? "default" : "outline"}>{ticket.status === "valid" ? "Valide" : ticket.status === "used" ? "Déjà utilisé" : "Annulé"}</Badge></div>
                {ticket.eventDate && <p className="mt-2 text-xs text-muted-foreground">Date : {ticket.eventDate}</p>}
                {ticket.eventLocation && <p className="text-xs text-muted-foreground">Lieu : {ticket.eventLocation}</p>}
                {ticket.status === "valid" ? <QrCodeWidget url={new URL(ticket.checkinPath, window.location.origin).toString()} label={`Billet ${ticket.title}`} /> : <p className="mt-3 text-xs text-muted-foreground">Le QR Code est désactivé après utilisation ou annulation.</p>}
              </article>
            ))}
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          Vos paiements ne peuvent pas être chargés. Vérifiez votre connexion ou contactez
          l’assistance.
        </p>
      )}
      {modalSession && (
        <PaymentModal3DS
          session={modalSession}
          onClose={() => {
            setModalSession(null);
          }}
          onPaid={() => {
            setModalSession(null);
            clearCart();
          }}
        />
      )}
      {library.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Mes fichiers à télécharger</h2>
          {library.map((i) => (
            <article
              key={i.productId}
              className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-4"
            >
              <span className="min-w-0 font-medium">{i.title}</span>
              {["ebook", "fichier", "formation"].includes(i.type) && (
                <Button
                  size="icon"
                  variant="outline"
                  aria-label={`Télécharger ${i.title}`}
                  title="Télécharger"
                  disabled={!!busy}
                  onClick={() => {
                    void download(i);
                  }}
                >
                  <Download />
                </Button>
              )}
            </article>
          ))}
        </section>
      )}
      {orders.length === 0 && payments.length === 0 && library.length === 0 ? (
        <Empty title="Aucun achat" text="Vos commandes et téléchargements apparaîtront ici." />
      ) : (
        orders.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold">Mes commandes</h2>
            {orders.map((o) => (
          <OrderRow key={o.id} o={o}>
            {o.status === "paid" && o.items?.some((item) => item.type === "physique") && <BuyerDeliveryCode orderId={o.id} deliveryMode={o.deliveryMode} />}
            {o.status === "paid" && o.claim?.status !== "open" &&
              o.items?.some((item) => item.type === "physique") &&
              o.items.some((item) => ["ebook", "fichier", "formation"].includes(item.type ?? "")) &&
              !areDigitalFilesDownloaded(o) && (
                <p className="rounded-lg border border-primary/15 bg-primary/[0.04] p-3 text-xs text-muted-foreground">
                  Téléchargez tous les fichiers numériques de cette commande avant de confirmer la réception du colis.
                </p>
              )}
            {o.status === "paid" && o.claim?.status !== "open" &&
              o.items?.some((item) => item.type === "physique") &&
              (o.buyerConfirmedAt === undefined || o.buyerConfirmedAt === 0) &&
              areDigitalFilesDownloaded(o) &&
              (o.deliveryMode === "pickup" || !!o.shipping) && (
                <Button
                  size="sm"
                  disabled={busy === o.id}
                  onClick={() => {
                    void (async (): Promise<void> => {
                      setBusy(o.id);
                      const r = await orderAction({ action: "confirm", orderId: o.id });
                      setBusy("");
                      if (r.ok) {
                        toast.success(r.message);
                      } else {
                        toast.error(r.message);
                      }
                    })();
                  }}
                >
                  <CheckCircle2 />
                  J’ai bien reçu ma commande
                </Button>
              )}
            <ClaimBox o={o} />
          </OrderRow>
            ))}
          </section>
        )
      )}
      {payments.length > 0 && (
        <section className="space-y-3 border-t border-border pt-5">
          <h2 className="text-lg font-bold">Mes paiements</h2>
          <p className="text-sm text-muted-foreground">
            Un paiement n’est confirmé qu’après vérification auprès du prestataire. Touchez
            « Vérifier » pour relancer le contrôle.
          </p>
          {payments.map((p) => (
        <article
          key={p.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4"
        >
          <div>
            <p className="font-semibold">
              {purposeLabel(p.purpose)}
            </p>
            <p className="text-sm text-muted-foreground">
              {fcfa(p.amount)} · {textOr(p.cardBrand, providerLabel(p.provider))} ·{" "}
              <span
                className={
                  p.status === "paid"
                    ? "font-semibold text-success"
                    : p.status === "failed"
                      ? "font-semibold text-destructive"
                      : "font-semibold text-foreground"
                }
              >
                {paymentStatusLabel(p.status)}
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              Réf : {textOr(p.providerReference, p.id.slice(-8))}
              {p.codeAchat !== undefined && p.codeAchat !== ""
                ? ` · Code achat : ${p.codeAchat}`
                : ""}
            </p>
          </div>
          {p.status !== "paid" && (
            <div className="flex flex-wrap gap-2">
              {p.redirectPortalAuth !== undefined && p.redirectPortalAuth !== "" && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setModalSession({
                      paymentId: p.id,
                      amount: p.amount,
                      title: "Validation du paiement",
                      redirectPortalAuth: p.redirectPortalAuth,
                      providerReference: p.providerReference,
                      cardBrand: p.cardBrand,
                    });
                  }}
                >
                  Reprendre la validation
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={!!busy}
                onClick={() => {
                  void verify(p);
                }}
              >
                <RefreshCw className={busy === p.id ? "animate-spin" : ""} />
                Vérifier
              </Button>
            </div>
          )}
        </article>
      ))}
        </section>
      )}
    </div>
  );
}
