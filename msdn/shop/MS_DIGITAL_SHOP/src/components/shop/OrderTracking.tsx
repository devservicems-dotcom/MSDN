import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { onValue, ref } from "firebase/database";
import { AlertTriangle, Check, Loader2, MessageSquareWarning, PackageCheck } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { orderAction } from "@/lib/shop-orders-client";
import type { OrderAction } from "@/lib/shop-orders-client";
import {
  CLAIM_REASONS,
  CLAIM_STATUS_LABEL,
  SELLER_STEPS,
  SELLER_STEP_LABEL,
  canOpenClaim,
  canUseClaimReason,
  canSetSellerStep,
  trackingTimeline,
} from "@/lib/order-tracking";
import type { ClaimReason, OrderClaim } from "@/lib/order-tracking";
import type { Order } from "./OrdersView";
import { useShop } from "./ShopContext";

// Lecture administrateur de toutes les commandes : seules celles avec réclamation sont gardées.
const claimSchema = z.object({
  reason: z.string(),
  details: z.string(),
  status: z.enum(["open", "resolved", "rejected"]),
  createdAt: z.number(),
  sellerReply: z.string().optional(),
  sellerRepliedAt: z.number().optional(),
  adminNote: z.string().optional(),
  resolvedAt: z.number().optional(),
});
const claimOrders = z.record(
  z.string(),
  z.record(
    z.string(),
    z.object({
      id: z.string(),
      buyerUid: z.string(),
      buyerEmail: z.string().default(""),
      claim: claimSchema.optional(),
    }),
  ),
);
interface ClaimOrder {
  id: string;
  buyerUid: string;
  buyerEmail: string;
  claim: OrderClaim;
}

async function run(action: OrderAction): Promise<boolean> {
  const result = await orderAction(action);
  if (result.ok) {
    toast.success(result.message);
  } else {
    toast.error(result.message);
  }
  return result.ok;
}

function day(at: number): string {
  return new Date(at).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Frise du suivi : étapes franchies en couleur, étapes à venir en gris.
export function TrackingTimeline({ o }: { o: Order }): ReactElement | null {
  if (o.status !== "paid" && o.status !== "delivered") {
    return null;
  }
  const steps = trackingTimeline(o);
  return (
    <ol aria-label="Suivi de la commande" className="tracking-line my-1 space-y-0">
      {steps.map((step, index) => (
        <li key={step.step} className="relative flex gap-3 pb-3 last:pb-0">
          {index < steps.length - 1 && (
            <span
              aria-hidden
              className={`absolute left-[11px] top-6 h-[calc(100%-1.25rem)] w-0.5 ${step.done ? "bg-primary" : "bg-border"}`}
            />
          )}
          <span
            className={`z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
              step.done
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground"
            }`}
          >
            {step.done && <Check className="h-3.5 w-3.5" />}
          </span>
          <span className="min-w-0 text-sm">
            <span className={step.done ? "font-semibold" : "text-muted-foreground"}>
              {step.label}
            </span>
            {step.at !== null && (
              <span className="ml-2 text-xs text-muted-foreground">{day(step.at)}</span>
            )}
            {step.note !== undefined && (
              <span className="block text-xs text-muted-foreground">{step.note}</span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ClaimSummary({ claim }: { claim: OrderClaim }): ReactElement {
  const open = claim.status === "open";
  return (
    <div
      className={`space-y-1 rounded-xl border p-3 text-sm ${open ? "border-destructive/40 bg-destructive/5" : "border-border bg-secondary/60"}`}
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <MessageSquareWarning className={`h-4 w-4 ${open ? "text-destructive" : "text-primary"}`} />
        {CLAIM_STATUS_LABEL[claim.status]} · {claim.reason}
      </p>
      <p className="whitespace-pre-wrap break-words text-muted-foreground">{claim.details}</p>
      {claim.sellerReply !== undefined && (
        <p className="whitespace-pre-wrap break-words">
          <strong>Réponse du vendeur :</strong> {claim.sellerReply}
        </p>
      )}
      {claim.adminNote !== undefined && (
        <p className="whitespace-pre-wrap break-words">
          <strong>Décision MS Digital Shop :</strong> {claim.adminNote}
        </p>
      )}
      {open && (
        <p className="text-xs text-muted-foreground">
          Le paiement du vendeur est suspendu jusqu’à la décision.
        </p>
      )}
    </div>
  );
}

// Acheteur : ouvrir une réclamation sur une commande payée.
export function ClaimBox({ o }: { o: Order }): ReactElement | null {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ClaimReason>(
    canUseClaimReason(o, "Commande non reçue")
      ? CLAIM_REASONS[0]
      : "Fichier ou accès indisponible",
  );
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  if (!canOpenClaim(o, Date.now())) {
    return null;
  }
  if (!open) {
    return (
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        <AlertTriangle /> Faire une réclamation
      </Button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-border bg-card p-3">
      <p className="text-sm font-semibold">Réclamation sur la commande #{o.id.slice(-8)}</p>
      <select
        aria-label="Motif de la réclamation"
        className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
        value={reason}
        onChange={(event) => {
          const next = CLAIM_REASONS.find((item) => item === event.target.value);
          if (next !== undefined) {
            setReason(next);
          }
        }}
      >
        {CLAIM_REASONS.filter((item) => canUseClaimReason(o, item)).map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
      <Textarea
        aria-label="Détails de la réclamation"
        maxLength={1000}
        rows={3}
        placeholder="Expliquez le problème (au moins 10 caractères)"
        value={details}
        onChange={(event) => {
          setDetails(event.target.value);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || details.trim().length < 10}
          onClick={() => {
            void (async (): Promise<void> => {
              setBusy(true);
              const ok = await run({
                action: "claim",
                orderId: o.id,
                reason,
                details: details.trim(),
              });
              setBusy(false);
              if (ok) {
                setOpen(false);
              }
            })();
          }}
        >
          {busy && <Loader2 className="animate-spin" />} Envoyer la réclamation
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setOpen(false);
          }}
        >
          Annuler
        </Button>
      </div>
    </div>
  );
}

// Vendeur : faire avancer le suivi du colis et répondre à une réclamation.
export function SellerOrderTools({ o, deliveryManaged = false }: { o: Order; deliveryManaged?: boolean }): ReactElement | null {
  const [note, setNote] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const steps = deliveryManaged ? [] : SELLER_STEPS.filter((step) => canSetSellerStep(o, step));
  const canReply = o.claim?.status === "open" && o.claim.sellerReply === undefined;
  if (steps.length === 0 && !canReply) {
    return null;
  }
  return (
    <div className="space-y-3">
      {steps.length > 0 && (
        <div className="space-y-2 rounded-xl border border-dashed border-primary/40 bg-secondary/50 p-3">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <PackageCheck className="h-4 w-4 text-primary" /> Mettre à jour le suivi
          </p>
          <Input
            aria-label="Précision pour le client"
            maxLength={200}
            placeholder="Précision pour le client (facultatif) : ville, date prévue…"
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
          <div className="flex flex-wrap gap-2">
            {steps.map((step) => (
              <Button
                key={step}
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  void (async (): Promise<void> => {
                    setBusy(true);
                    const trimmed = note.trim();
                    const ok = await run(
                      trimmed === ""
                        ? { action: "progress", orderId: o.id, step }
                        : { action: "progress", orderId: o.id, step, note: trimmed },
                    );
                    setBusy(false);
                    if (ok) {
                      setNote("");
                    }
                  })();
                }}
              >
                {SELLER_STEP_LABEL[step]}
              </Button>
            ))}
          </div>
        </div>
      )}
      {canReply && (
        <div className="space-y-2 rounded-xl border border-border bg-card p-3">
          <p className="text-sm font-semibold">Répondre à la réclamation</p>
          <Textarea
            aria-label="Réponse à la réclamation"
            maxLength={1000}
            rows={2}
            value={reply}
            onChange={(event) => {
              setReply(event.target.value);
            }}
          />
          <Button
            size="sm"
            disabled={busy || reply.trim().length < 2}
            onClick={() => {
              void (async (): Promise<void> => {
                setBusy(true);
                await run({ action: "claim_reply", orderId: o.id, reply: reply.trim() });
                setBusy(false);
              })();
            }}
          >
            Envoyer la réponse
          </Button>
        </div>
      )}
    </div>
  );
}

// Administrateur : toutes les réclamations, avec la décision finale.
export function ClaimsAdmin(): ReactElement {
  const [orders, setOrders] = useState<Array<ClaimOrder>>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  useEffect(() => {
    return onValue(
      ref(db(), `${SHOP_ROOT}/buyerOrders`),
      (snapshot) => {
        const parsed = claimOrders.safeParse(snapshot.val() ?? {});
        setOrders(
          Object.values(parsed.success ? parsed.data : {})
            .flatMap((byBuyer) => Object.values(byBuyer))
            .flatMap((order) =>
              order.claim === undefined ? [] : [{ ...order, claim: order.claim }],
            )
            .toSorted((a, b) => b.claim.createdAt - a.claim.createdAt),
        );
      },
      () => {
        setOrders([]);
      },
    );
  }, []);
  if (orders.length === 0) {
    return <p className="text-sm text-muted-foreground">Aucune réclamation pour le moment.</p>;
  }
  return (
    <>
      {orders.map((order) => {
        const claim = order.claim;
        const decide = async (decision: "resolved" | "rejected"): Promise<void> => {
          setBusy(order.id);
          const note = (notes[order.id] ?? "").trim();
          const base: OrderAction = {
            action: "claim_resolve",
            buyerUid: order.buyerUid,
            orderId: order.id,
            decision,
          };
          await run(note === "" ? base : { ...base, note });
          setBusy("");
        };
        return (
          <article
            key={order.id}
            className="space-y-2 rounded-2xl border border-border bg-card p-4"
          >
            <p className="text-xs text-muted-foreground">
              Commande #{order.id.slice(-8)} · {order.buyerEmail} · {day(claim.createdAt)}
            </p>
            <ClaimSummary claim={claim} />
            {claim.status === "open" && (
              <>
                <Textarea
                  aria-label="Note de décision"
                  maxLength={1000}
                  rows={2}
                  placeholder="Décision expliquée au client et au vendeur (facultatif)"
                  value={notes[order.id] ?? ""}
                  onChange={(event) => {
                    setNotes({ ...notes, [order.id]: event.target.value });
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={busy === order.id}
                    onClick={() => {
                      void decide("resolved");
                    }}
                  >
                    Marquer résolue
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === order.id}
                    onClick={() => {
                      void decide("rejected");
                    }}
                  >
                    Refuser la réclamation
                  </Button>
                </div>
              </>
            )}
          </article>
        );
      })}
    </>
  );
}


// Le vendeur remet physiquement le colis et partage un code à usage unique au livreur.
export function SellerPickupCode({ orderId, deliveryMode }: { orderId: string; deliveryMode?: "courier" | "pickup" | undefined }): ReactElement | null {
  const { user } = useShop();
  const [mission, setMission] = useState<{ id: string; status: string; courierContact?: { name: string; phone: string } | null } | null>(null);
  const [code, setCode] = useState("");
  const [expiresAt, setExpiresAt] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function load(): Promise<void> {
      if (!user || deliveryMode === "pickup") return;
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
          return row.orderId === orderId && row.myRole === "seller" && typeof row.id === "string" && typeof row.status === "string";
        });
        if (active && current && typeof current === "object") {
          const row = current as Record<string, unknown>;
          const contact = row.courierContact && typeof row.courierContact === "object" ? row.courierContact as Record<string, unknown> : null;
          setMission({ id: String(row.id), status: String(row.status), courierContact: contact ? { name: String(contact.name || "Livreur"), phone: String(contact.phone || "") } : null });
        }
      } catch {
        // Les commandes restent visibles même si le service DELIVERY est temporairement indisponible.
      }
    }
    void load();
    const timer = window.setInterval(() => { void load(); }, 25_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [orderId, user?.uid, deliveryMode]);

  async function generateCode(): Promise<void> {
    if (!user || !mission || busy) return;
    setBusy(true);
    try {
      const response = await fetch("/fn/delivery", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ action: "issue_pickup_code", missionId: mission.id }),
        cache: "no-store",
      });
      const payload: unknown = await response.json();
      if (!response.ok || !payload || typeof payload !== "object" || !("code" in payload) || typeof payload.code !== "string") {
        const message = payload && typeof payload === "object" && "message" in payload ? String(payload.message) : "Code de remise indisponible.";
        throw new Error(message);
      }
      setCode(payload.code);
      setExpiresAt("expiresAt" in payload && typeof payload.expiresAt === "number" ? payload.expiresAt : Date.now() + 30 * 60 * 1000);
      toast.success("Code de remise créé. Donnez-le seulement lorsque le colis passe réellement au livreur.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible de créer le code de remise.");
    } finally {
      setBusy(false);
    }
  }

  if (deliveryMode === "pickup") {
    return <p className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-3 text-xs text-muted-foreground">Retrait client : prépare le colis et contacte l’acheteur pour fixer le rendez-vous à la boutique. Le client confirme lui-même la réception.</p>;
  }
  if (!mission) {
    return <p className="rounded-xl border border-primary/15 bg-primary/[0.03] p-3 text-xs text-muted-foreground">MSDN recherche un livreur vérifié pour cette commande. Vous verrez ses coordonnées lorsqu’il aura accepté la mission.</p>;
  }
  if (mission.status === "offered") {
    return <p className="rounded-xl bg-secondary/70 p-3 text-xs text-muted-foreground">Un livreur a été sollicité. Attends qu’il accepte avant de préparer le code de remise.</p>;
  }
  if (["picked_up", "in_transit", "delivered"].includes(mission.status)) {
    return <div className="space-y-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-3 text-sm"><p className="font-semibold text-emerald-800 dark:text-emerald-200">{mission.status === "delivered" ? "Livraison terminée" : "Colis remis au livreur"}</p>{mission.courierContact && <p className="text-xs text-muted-foreground">{mission.courierContact.name} · {mission.courierContact.phone}</p>}</div>;
  }
  if (mission.status !== "accepted") {
    return <p className="rounded-xl bg-secondary/70 p-3 text-xs text-muted-foreground">État de la livraison : {mission.status}. MSDN recherchera un remplaçant si nécessaire.</p>;
  }
  return (
    <div className="space-y-3 rounded-2xl border border-primary/20 bg-primary/[0.04] p-3">
      <div><p className="text-sm font-semibold">Remise sécurisée au livreur</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Le livreur a accepté. Quand il arrive à votre boutique et que vous lui remettez le colis, générez un code de remise à 6 chiffres et communiquez-le-lui en personne.</p></div>
      {mission.courierContact && <div className="rounded-xl bg-card p-3 text-xs">{mission.courierContact.name}{mission.courierContact.phone && <> · <a className="font-semibold text-primary underline" href={`tel:${mission.courierContact.phone}`}>{mission.courierContact.phone}</a></>}</div>}
      {code ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card p-3"><div><p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Code à communiquer au livreur</p><p className="mt-1 font-mono text-2xl font-extrabold tracking-[0.24em] text-primary">{code}</p><p className="mt-1 text-[10px] text-muted-foreground">Expire à {new Date(expiresAt).toLocaleTimeString("fr-FR")}</p></div><Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(code).then(() => toast.success("Code copié."), () => toast.error("Copie indisponible.")); }}>Copier</Button></div> : <Button disabled={busy} onClick={() => void generateCode()}>{busy ? "Création…" : "Générer le code de remise"}</Button>}
    </div>
  );
}
