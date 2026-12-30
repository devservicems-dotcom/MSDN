import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { Copy, ExternalLink, Loader2, Lock, ShieldCheck, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fcfa } from "@/lib/shop-logic";
import { paymentRequest, safePaymentRedirect } from "@/lib/shop-payment-client";
import { MobileMoneyLogos } from "./PaymentMeans";

export interface HostedSession {
  paymentId: string;
  url: string;
  amount: number;
  title: string;
  expiresAt?: number | undefined;
}

// Page de paiement hébergée présentée comme sur les grandes plateformes (récapitulatif, lien sécurisé, vérification).
export function HostedCheckout({
  session,
  onClose,
  onPaid,
}: {
  session: HostedSession;
  onClose: () => void;
  onPaid: () => void;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);
  const [statusNote, setStatusNote] = useState("");
  const [expiresAt] = useState(() => session.expiresAt ?? Date.now() + 30 * 60 * 1000);
  const [remaining, setRemaining] = useState(() => Math.max(0, expiresAt - Date.now()));
  const safe = safePaymentRedirect(session.url);
  async function check(silent = false) {
    if (busy || expired) return;
    setBusy(true);
    try {
      const r = await paymentRequest({ paymentId: session.paymentId });
      if (r.status === "paid") {
        toast.success(r.message ?? "Paiement confirmé");
        onPaid();
      } else if (r.status === "failed" || r.status === "expired") {
        setExpired(true);
        setStatusNote(r.message ?? "La session de paiement a expiré. Aucun achat n’a été confirmé.");
        if (!silent) toast.error(r.message ?? "Paiement expiré.");
      } else {
        if (r.message) setStatusNote(r.message);
        if (!silent) toast.info(r.message ?? "Paiement pas encore reçu.");
      }
    } catch (error) {
      if (!silent) toast.error(error instanceof Error ? error.message : "Vérification indisponible");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (expired) return;
    const tick = () => setRemaining(Math.max(0, expiresAt - Date.now()));
    tick();
    const timer = window.setInterval(tick, 1000);
    const poll = window.setInterval(() => { if (document.visibilityState === "visible") void check(true); }, 15000);
    const onFocus = () => { void check(true); };
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(timer); window.clearInterval(poll); window.removeEventListener("focus", onFocus); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.paymentId, expiresAt, expired]);
  const countdown = `${String(Math.floor(remaining / 60000)).padStart(2, "0")}:${String(Math.floor((remaining % 60000) / 1000)).padStart(2, "0")}`;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-md overflow-hidden p-0">
        <div className="bg-brand px-6 pb-6 pt-7 text-primary-foreground">
          <DialogHeader className="space-y-1 text-left">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] opacity-80">
              Paiement protégé · Mobile Money
            </p>
            <DialogTitle className="font-display text-3xl font-extrabold">
              {fcfa(session.amount)}
            </DialogTitle>
            <DialogDescription className="text-primary-foreground/80">
              {session.title}
            </DialogDescription>
          </DialogHeader>
        </div>
        <div className="space-y-4 px-6 pb-6">
          <div className="space-y-2 rounded-xl border border-border bg-secondary/50 p-4 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Marchand</span>
              <span className="font-medium">MS CHOP</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Référence</span>
              <span className="font-mono">{session.paymentId.slice(-10).toUpperCase()}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Moyens</span>
              <span className="text-right">Mobile Money</span>
            </div>
          </div>
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-3 text-xs text-muted-foreground">
            <div className="flex items-center justify-between gap-3"><span className="font-semibold">Temps restant</span><strong className="font-mono text-lg tabular-nums">{countdown}</strong></div>
            <p className="mt-1">Cette demande expire après 30 minutes si le paiement n’est pas confirmé.</p>
          </div>
          <MobileMoneyLogos />
          <p className="text-xs text-muted-foreground">Le portail s’ouvre automatiquement lorsqu’un navigateur l’autorise. Sinon, utilisez le bouton ci-dessous pour le rouvrir.</p>
          {statusNote && <p className="rounded-xl bg-secondary px-3 py-2 text-xs text-muted-foreground">{statusNote}</p>}
          {safe && remaining > 0 && !expired ? (
            <Button asChild className="h-12 w-full bg-brand text-primary-foreground">
              <a href={session.url} target="_blank" rel="noopener noreferrer">
                <Smartphone />
                Ouvrir la page de paiement
                <ExternalLink className="ml-auto h-4 w-4" />
              </a>
            </Button>
          ) : (
            <p className="text-sm text-destructive">
              Lien indisponible ou session expirée. Vérifiez le statut avant de créer une nouvelle commande.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              disabled={!safe || remaining <= 0}
              onClick={() => {
                void navigator.clipboard.writeText(session.url).then(
                  () => toast.success("Lien de paiement copié"),
                  () => toast.error("Copie impossible. Sélectionnez le lien pour le copier."),
                );
              }}
            >
              <Copy />
              Copier le lien
            </Button>
            <Button
              variant="secondary"
              disabled={busy || expired || remaining <= 0}
              onClick={() => {
                void check();
              }}
            >
              {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}J’ai payé
            </Button>
          </div>
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Le paiement s’effectue sur une page protégée. Votre argent est
            conservé par MS CHOP jusqu’à la livraison ; le vendeur ne voit jamais vos
            informations de paiement.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
