import type { ReactElement } from "react";
import { noCleanup } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { fcfa, textOr } from "@/lib/shop-logic";
import { paymentRequest, safeCardAuthRedirect } from "@/lib/shop-payment-client";
import type { PaymentResponse } from "@/lib/shop-payment-client";

export interface ActivePaymentSession {
  paymentId: string;
  amount: number;
  title: string;
  redirectPortalAuth?: string | undefined;
  providerReference?: string | undefined;
  referenceExterne?: string | undefined;
  cardFlow?: boolean | undefined;
  codeAchat?: string | undefined;
  cardBrand?: string | undefined;
  message?: string | undefined;
  expiresAt?: number | undefined;
}

export function PaymentModal3DS({
  session,
  onClose,
  onPaid,
}: {
  session: ActivePaymentSession;
  onClose: () => void;
  onPaid: () => void;
}): ReactElement {
  const [checking, setChecking] = useState(false);
  const [paid, setPaid] = useState(false);
  const [expired, setExpired] = useState(false);
  const [remaining, setRemaining] = useState(() => Math.max(0, (session.expiresAt ?? Date.now() + 30 * 60 * 1000) - Date.now()));
  const [statusNote, setStatusNote] = useState(
    session.cardFlow === true && !session.redirectPortalAuth
      ? "La page de validation n’est pas encore prête. MS CHOP vérifie le paiement avec la référence de votre commande ; ne lancez pas un second paiement."
      : textOr(
          session.message,
          session.redirectPortalAuth !== undefined && session.redirectPortalAuth !== ""
            ? "Saisissez le code reçu sur la page de validation affichée ci-dessous. MS CHOP confirme ensuite le paiement automatiquement."
            : "Validez l’opération sur votre téléphone puis vérifiez le statut.",
        ),
  );

  async function checkStatus(silent = false) {
    if (checking || paid || expired) {
      return;
    }
    setChecking(true);
    try {
      const res: PaymentResponse = await paymentRequest({ paymentId: session.paymentId });
      if (res.status === "paid") {
        setPaid(true);
        setStatusNote(res.message ?? "Paiement confirmé !");
        toast.success("Paiement confirmé !");
        setTimeout(() => {
          onPaid();
        }, 1200);
        return;
      }
      if (res.status === "failed" || res.status === "expired") {
        setExpired(true);
        setStatusNote(res.message ?? "La session de paiement a expiré. Aucun achat n’a été confirmé.");
        if (!silent) toast.error(res.message ?? "Paiement expiré.");
        return;
      }
      if (res.message !== undefined && res.message !== "") {
        setStatusNote(res.message);
      }
      if (!silent) {
        toast.info(res.message ?? "En attente de confirmation du paiement.");
      }
    } catch (error) {
      if (!silent) {
        toast.error(
          error instanceof Error ? error.message : "Vérification momentanément indisponible.",
        );
      }
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    const expiry = session.expiresAt ?? Date.now() + 30 * 60 * 1000;
    const tick = () => setRemaining(Math.max(0, expiry - Date.now()));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [session.expiresAt]);

  useEffect(() => {
    if (paid || expired) {
      return noCleanup;
    }
    const timer = window.setInterval(() => {
      void checkStatus(true);
    }, 6000);
    return () => {
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.paymentId, paid, expired]);

  const authUrl =
    session.redirectPortalAuth !== undefined &&
    session.redirectPortalAuth !== "" &&
    safeCardAuthRedirect(session.redirectPortalAuth)
      ? session.redirectPortalAuth
      : "";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/60 p-3 backdrop-blur-sm sm:p-6">
      <div className="flex max-h-[96dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-glow">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 shrink-0 text-success" />
              <h2 className="truncate font-display text-base font-bold sm:text-lg">
                {paid ? "Paiement confirmé" : expired ? "Session de paiement expirée" : "Validation du paiement"}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {session.title} · {fcfa(session.amount)}
              {session.cardBrand !== undefined && session.cardBrand !== ""
                ? ` · ${session.cardBrand}`
                : ""}
            </p>
          </div>
          <Button size="icon" variant="ghost" aria-label="Fermer" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {paid ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <CheckCircle2 className="h-14 w-14 text-success" />
              <p className="font-display text-xl font-bold">Paiement validé avec succès</p>
              <p className="text-sm text-muted-foreground">{statusNote}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-2 rounded-xl bg-secondary px-4 py-3 text-xs">
                <span className="text-muted-foreground">
                  Référence MSDN :{" "}
                  <strong className="break-all text-foreground">
                    {textOr(session.referenceExterne, session.paymentId)}
                  </strong>
                </span>
                {session.providerReference !== undefined && session.providerReference !== "" && (
                  <span className="text-muted-foreground">
                    Référence KomiPay : <strong className="break-all text-foreground">{session.providerReference}</strong>
                  </span>
                )}
                {session.codeAchat !== undefined && session.codeAchat !== "" && (
                  <Badge className="w-fit bg-brand text-primary-foreground">
                    Code achat : {session.codeAchat}
                  </Badge>
                )}
              </div>

              <p className="text-sm text-muted-foreground">{statusNote}</p>
              <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-muted-foreground">
                Cette demande expire automatiquement après 30 minutes si le paiement n’est pas
                confirmé. Temps restant : {String(Math.floor(remaining / 60000)).padStart(2, "0")}:{String(Math.floor((remaining % 60000) / 1000)).padStart(2, "0")}.
              </p>

              {session.cardFlow === true && authUrl === "" && !expired && (
                <div role="status" className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                  <p className="font-semibold text-foreground">Validation bancaire en attente</p>
                  <p className="mt-1 text-muted-foreground">
                    KomiPay n’a pas encore transmis la page du code OTP. MS CHOP continue de vérifier
                    la transaction avec la référence MSDN et la référence fournisseur lorsqu’elle existe.
                    Ne lancez pas un second paiement ; contactez le support si le statut ne change pas.
                  </p>
                </div>
              )}

              {authUrl !== "" && !expired && (
                <div className="space-y-2 rounded-2xl border border-border bg-background p-2">
                  <p className="px-2 pt-1 text-sm font-semibold">
                    Page de validation du paiement
                  </p>
                  {/* KomiPay : la page OTP s'affiche dans un cadre ; le paiement se termine sur cette page, sans retour automatique. */}
                  <iframe
                    src={authUrl}
                    title="Validation du paiement"
                    allow="payment *; publickey-credentials-get *"
                    className="h-[68dvh] min-h-[460px] w-full rounded-xl border border-border bg-white"
                  />
                  <a
                    href={authUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-primary px-3 py-2 text-xs font-semibold text-primary"
                  >
                    La page reste blanche ? Ouvrir dans le navigateur
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}
            </>
          )}
        </div>

        {!paid && !expired && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/40 px-5 py-3">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className={`h-3.5 w-3.5 ${checking ? "animate-spin text-primary" : ""}`} />
              Vérification automatique active
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={onClose}>
                Vérifier plus tard
              </Button>
              <Button
                size="sm"
                disabled={checking}
                onClick={() => {
                  void checkStatus(false);
                }}
                className="bg-brand text-primary-foreground"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
                J’ai validé · Vérifier
              </Button>
            </div>
          </div>
        )}
        {expired && <div className="border-t border-border bg-muted/40 px-5 py-3 text-right"><Button size="sm" variant="outline" onClick={onClose}>Fermer le suivi</Button></div>}
      </div>
    </div>
  );
}
