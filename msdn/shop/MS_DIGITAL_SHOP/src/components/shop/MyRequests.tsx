import type { ReactElement } from "react";
import type { ClientOrder, MoneyRequest } from "@/lib/shop-records";
import { clientOrderSchema, moneyRequestSchema } from "@/lib/shop-records";
import { noCleanup, snapshotEntries, snapshotValues } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { fcfa, sortedBy } from "@/lib/shop-logic";
import { sendShopRequest } from "@/lib/shop-requests-client";
import { useShop } from "./ShopContext";

const STATUS = new Map([
  ["pending", "En attente"],
  ["approved", "Approuvé"],
  ["paid", "Remboursé"],
  ["rejected", "Refusé"],
]);

// Demandes de remboursement de l'acheteur. Une demande ne rembourse rien tant que l'équipe ne l'a pas validée.
export function MyRequests(): ReactElement | null {
  const { user } = useShop();
  const [orders, setOrders] = useState<Array<ClientOrder>>([]);
  const [refunds, setRefunds] = useState<Array<MoneyRequest>>([]);
  const [orderId, setOrderId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user) {
      return noCleanup;
    }
    const stopOrders = onValue(
      ref(db(), `${SHOP_ROOT}/buyerOrders/${user.uid}`),
      (s) => {
        setOrders(snapshotEntries(s, clientOrderSchema).map(([id, o]) => Object.assign(o, { id })));
      },
      () => {
        setOrders([]);
      },
    );
    const stopRefunds = onValue(
      ref(db(), `${SHOP_ROOT}/refundRequests/${user.uid}`),
      (s) => {
        setRefunds(
          sortedBy(snapshotValues(s, moneyRequestSchema), (a, b) => b.createdAt - a.createdAt),
        );
      },
      () => {
        setRefunds([]);
      },
    );
    return () => {
      stopOrders();
      stopRefunds();
    };
  }, [user]);
  if (!user) {
    return null;
  }

  const eligible = orders.filter(
    (o) =>
      (o.status === "paid" || o.status === "delivered") &&
      !refunds.some((r) => r.orderId === o.id && r.status !== "rejected"),
  );

  async function ask() {
    setBusy(true);
    const result = await sendShopRequest({ type: "refund", orderId, reason: reason.trim() });
    setBusy(false);
    if (result.ok) {
      setOrderId("");
      setReason("");
      toast.success(result.message);
    } else {
      toast.error(result.message);
    }
  }

  return (
    <section className="mx-auto mt-6 max-w-3xl space-y-4 rounded-2xl border border-border bg-card p-4">
      <h2 className="font-semibold">Demander un remboursement</h2>
      <p className="text-xs text-muted-foreground">
        Un remboursement n’est versé qu’après validation de l’équipe. Les produits déjà téléchargés
        peuvent être soumis à la politique du vendeur.
      </p>
      {eligible.length > 0 ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="refund-order">Commande</Label>
            <select
              id="refund-order"
              className="h-10 w-full rounded-lg border border-input bg-card px-3"
              value={orderId}
              onChange={(e) => {
                setOrderId(e.target.value);
              }}
            >
              <option value="">Choisir une commande</option>
              {eligible.map((o) => (
                <option key={o.id} value={o.id}>
                  {fcfa(o.total)} · {new Date(o.createdAt).toLocaleDateString("fr-FR")}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="refund-reason">Motif</Label>
            <Textarea
              id="refund-reason"
              maxLength={500}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </div>
          <Button
            disabled={busy || !orderId}
            onClick={() => {
              void ask();
            }}
          >
            Envoyer la demande
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Aucune commande éligible au remboursement.</p>
      )}
      {refunds.length > 0 && (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-sm font-semibold">Mes demandes</p>
          {refunds.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
            >
              <span>{fcfa(r.amount)}</span>
              <span className="text-muted-foreground">{STATUS.get(r.status) ?? "Statut à confirmer"}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
