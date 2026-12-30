import type { ReactElement } from "react";
import { useState } from "react";
import { push, ref, set } from "firebase/database";
import { Flag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { useShop } from "./ShopContext";

const REASONS = ["Arnaque ou fraude", "Faux vendeur ou fausse boutique", "Produit non conforme", "Produit interdit ou dangereux", "Contenu inapproprié", "Autre"];

// Signalement d'un produit ou d'une boutique. Réservé aux comptes connectés.
export function ReportBox({
  targetType,
  targetId,
  targetUid,
}: {
  targetType: "product" | "store";
  targetId: string;
  targetUid: string;
}): ReactElement | null {
  const { user } = useShop();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  if (!user) {
    return null;
  }

  async function send() {
    if (!user) {
      return;
    }
    setBusy(true);
    try {
      const r = push(ref(db(), `${SHOP_ROOT}/reports`));
      if (!r.key) {
        throw new Error("no key");
      }
      await set(r, {
        id: r.key,
        type: targetType,
        targetId,
        targetUid,
        reason,
        details: details.trim().slice(0, 1000),
        reporterUid: user.uid,
        reporterEmail: user.email ?? "",
        status: "open",
        createdAt: Date.now(),
      });
      toast.success("Signalement envoyé. Merci, il sera examiné.");
      setOpen(false);
      setDetails("");
    } catch {
      toast.error("Signalement non envoyé. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setOpen(true);
        }}
      >
        <Flag /> Signaler
      </Button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-border bg-card p-3">
      <select
        aria-label="Motif du signalement"
        className="h-10 w-full rounded-lg border border-input bg-card px-3"
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      >
        {REASONS.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
      <Textarea
        aria-label="Détails"
        maxLength={1000}
        placeholder="Expliquez en quelques mots (facultatif)"
        value={details}
        onChange={(e) => {
          setDetails(e.target.value);
        }}
      />
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={busy}
          onClick={() => {
            void send();
          }}
        >
          Envoyer
        </Button>
        <Button
          size="sm"
          variant="outline"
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
