import type { ReactElement } from "react";
import type { MoneyRequest } from "@/lib/shop-records";
import { moneyRequestSchema } from "@/lib/shop-records";
import { noCleanup, snapshotValues } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { fcfa, sortedBy } from "@/lib/shop-logic";
import { escrowTotals } from "@/lib/escrow-logic";
import type { EscrowOrder } from "@/lib/escrow-logic";
import { Lock } from "lucide-react";
import { sendShopRequest } from "@/lib/shop-requests-client";
import { useShop } from "./ShopContext";
import { useWithdrawalMethods } from "./useWithdrawalMethods";

const STATUS = new Map([
  ["pending", "En attente"],
  ["approved", "Approuvé"],
  ["paid", "Versé"],
  ["rejected", "Refusé"],
]);

// Retraits vendeur. Le solde affiché est indicatif : le serveur vérifie le montant au moment de la demande.
export function WalletBox({ orders }: { orders: Array<EscrowOrder> }): ReactElement {
  const { user } = useShop();
  const [requests, setRequests] = useState<Array<MoneyRequest>>([]);
  const [amount, setAmount] = useState("");
  const [methodId, setMethodId] = useState("");
  const [recipient, setRecipient] = useState("");
  const [busy, setBusy] = useState(false);
  const { methods, loading: methodsLoading } = useWithdrawalMethods();
  useEffect(() => {
    if (!methods.some((method) => method.id === methodId)) setMethodId(methods[0]?.id ?? "");
  }, [methods, methodId]);
  useEffect(() => {
    if (!user) {
      return noCleanup;
    }
    return onValue(
      ref(db(), `${SHOP_ROOT}/withdrawalRequests/${user.uid}`),
      (s) => {
        setRequests(
          sortedBy(snapshotValues(s, moneyRequestSchema), (a, b) => b.createdAt - a.createdAt),
        );
      },
      () => {
        setRequests([]);
      },
    );
  }, [user]);

  const { held, released: sales } = escrowTotals(orders, Date.now());
  const requested = requests
    .filter((r) => r.status !== "rejected")
    .reduce((s, r) => s + r.amount, 0);
  const indicative = Math.max(sales - requested, 0);

  const grossAmount = Math.floor(Number(amount) || 0);
  const withdrawalFee = grossAmount > 0 ? Math.floor((grossAmount * 10 + 99) / 100) : 0;
  const withdrawalNet = Math.max(0, grossAmount - withdrawalFee);

  async function ask() {
    const value = Math.floor(Number(amount));
    if (!Number.isSafeInteger(value) || value < 1000) {
      toast.error("Le retrait minimum MS CHOP est de 1 000 FCFA.");
      return;
    }
    if (!methodId || !recipient.trim()) {
      toast.error("Choisissez un moyen de retrait et indiquez le numéro de réception.");
      return;
    }
    setBusy(true);
    const result = await sendShopRequest({ type: "withdrawal", amount: value, methodId, recipient: recipient.trim() });
    setBusy(false);
    if (result.ok) {
      setAmount("");
      toast.success(result.message);
    } else {
      toast.error(result.message);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4">
      <h2 className="font-semibold">Retraits</h2>
      <div className="grid gap-2 sm:grid-cols-4 text-sm">
        <p className="flex items-center gap-1.5">
          <Lock className="h-4 w-4 text-primary" />
          En séquestre : <strong>{fcfa(held)}</strong>
        </p>
        <p>
          Fonds libérés : <strong>{fcfa(sales)}</strong>
        </p>
        <p>
          Retraits demandés : <strong>{fcfa(requested)}</strong>
        </p>
        <p>
          Solde indicatif : <strong>{fcfa(indicative)}</strong>
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        Protection acheteur : l’argent reste sous le contrôle de MS Digital Shop. Il est libéré à la
        confirmation de réception, 7 jours après l’expédition d’un colis, ou 3 jours après la vente
        d’un fichier numérique. Le montant minimum est de 1 000 FCFA. Chaque retrait comporte 10 % de frais plateforme, calculés sur la demande ; le solde vendeur n’est pas amputé avant le retrait. Chaque demande est vérifiée
        par l’équipe avant le versement.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="withdraw-amount">Montant (FCFA)</Label>
          <Input id="withdraw-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replaceAll(/\D/gu, ""))} placeholder="Ex. 5000" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="seller-withdraw-method">Moyen de retrait</Label>
          <select id="seller-withdraw-method" value={methodId} onChange={(e) => setMethodId(e.target.value)} disabled={methodsLoading || methods.length === 0} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
            <option value="">{methodsLoading ? "Chargement des moyens…" : "Choisir un moyen disponible"}</option>
            {methods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
          </select>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="seller-withdraw-recipient">Numéro ou identifiant de réception</Label>
          <Input id="seller-withdraw-recipient" value={recipient} onChange={(e) => setRecipient(e.target.value)} maxLength={50} placeholder="Numéro ou identifiant du bénéficiaire" />
        </div>
      </div>
      {methods.find((method) => method.id === methodId)?.image && <img src={methods.find((method) => method.id === methodId)?.image} alt="Logo du moyen de retrait" className="h-10 w-10 rounded-lg border border-border bg-white object-contain p-1" />}
      {methods.length === 0 && !methodsLoading && <p className="info-note" data-tone="gold" role="status">Aucun moyen de retrait n’est disponible pour le moment. Les demandes reprendront dès qu’un moyen sera activé par l’équipe MSDN.</p>}
      {grossAmount > 0 && <div className="rounded-xl bg-secondary p-3 text-sm"><p className="flex justify-between gap-3"><span>Montant demandé</span><strong>{fcfa(grossAmount)}</strong></p><p className="mt-1 flex justify-between gap-3"><span>Frais plateforme (10 %)</span><strong>{fcfa(withdrawalFee)}</strong></p><p className="mt-1 flex justify-between gap-3"><span>Net estimé à recevoir</span><strong className="text-primary">{fcfa(withdrawalNet)}</strong></p></div>}
      <Button disabled={busy || methodsLoading || methods.length === 0 || !amount || grossAmount < 1000 || !methodId || recipient.trim().length < 6} onClick={() => { void ask(); }}>
        {busy ? "Envoi en cours…" : "Demander un retrait"}
      </Button>
      {requests.length > 0 && (
        <div className="space-y-2">
          {requests.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
            >
              <span className="min-w-0"><strong>{fcfa(r.amount)}</strong>{r.fee !== undefined && <span className="mt-1 block text-xs text-muted-foreground">Frais : {fcfa(r.fee)} · Net : {fcfa(r.net ?? (r.amount - r.fee))}</span>}</span>
              <span className="text-right text-muted-foreground">
                {r.destinationProvider ? `${r.destinationProvider} · ${r.destinationPhone ?? "bénéficiaire"} · ` : ""}
                {STATUS.get(r.status) ?? "Statut à confirmer"} · {new Date(r.createdAt).toLocaleDateString("fr-FR")}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
