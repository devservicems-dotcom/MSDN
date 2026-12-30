import type { ReactElement } from "react";
import { HostedCheckout } from "./HostedCheckout";
import type { HostedSession } from "./HostedCheckout";
import { useEffect, useState } from "react";
import { Loader2, LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { fcfa } from "@/lib/shop-logic";
import { paymentRequest, safePaymentRedirect, fetchAvailability } from "@/lib/shop-payment-client";
import type { PaymentPurpose } from "@/lib/shop-payment-client";
import { meanRequest, meansFor, phoneProblem } from "@/lib/payment-means";
import { closeReservedPaymentWindow, openReservedPaymentWindow, reservePaymentWindow } from "@/lib/payment-window";
import type { PayMean } from "@/lib/payment-means";
import { useShop } from "./ShopContext";
import { PaymentMeans } from "./PaymentMeans";
import { PaymentModal3DS } from "./PaymentModal3DS";
import type { ActivePaymentSession } from "./PaymentModal3DS";

export function PaymentPanel({
  purpose,
  amount,
  title,
  onPaid,
}: {
  purpose: PaymentPurpose;
  amount: number;
  title: string;
  onPaid?: () => void;
}): ReactElement | null {
  const { user } = useShop();
  const [means, setMeans] = useState<Array<PayMean>>([]);
  const [loaded, setLoaded] = useState(false);
  const [mean, setMean] = useState<PayMean>("mobile_money");
  const [phone, setPhone] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<ActivePaymentSession | null>(null);
  const [hosted, setHosted] = useState<HostedSession | null>(null);

  useEffect(() => {
    let active = true;
    async function load(): Promise<void> {
      const d = await fetchAvailability();
      if (!active) {
        return;
      }
      setLoaded(true);
      if (d === null) {
        return;
      }
      const list = meansFor(d.providers);
      setMeans(list);
      setMean(list[0] ?? "mobile_money");
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  if (!user) {
    return null;
  }

  async function pay() {
    const request = meanRequest(mean);
    const paymentWindow = request.provider === "moneyfusion" ? reservePaymentWindow() : null;
    setBusy(true);
    try {
      const result = await paymentRequest({
        purpose,
        provider: request.provider,
        phone: phone.trim(),
        komipayMethod: request.komipayMethod,
        payerName: user?.displayName ?? undefined,
      });
      if (result.status === "paid") {
        closeReservedPaymentWindow(paymentWindow);
        toast.success(result.message ?? "Paiement confirmé !");
        onPaid?.();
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
          amount,
          title,
          expiresAt: result.expiresAt,
          redirectPortalAuth: result.redirectPortalAuth,
          providerReference: result.providerReference,
          referenceExterne: result.referenceExterne,
          cardFlow: false,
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
          amount,
          title,
          expiresAt: result.expiresAt,
        });
        return;
      }
      throw new Error("Le lien de paiement n’a pas pu être préparé. Réessayez dans un instant.");
    } catch (error) {
      closeReservedPaymentWindow(paymentWindow);
      toast.error(error instanceof Error ? error.message : "Paiement indisponible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-3 rounded-2xl border border-border bg-background p-4 shadow-sm">
      <div className="night-panel rounded-xl p-4">
        <p className="text-[10px] font-black tracking-[0.16em] text-night-muted">MS CHOP · PAIEMENT PROTÉGÉ</p>
        <h3 className="mt-1 text-lg font-black">Choisissez votre moyen de paiement</h3>
        <p className="mt-1 text-xs text-night-muted">Chaque achat possède sa propre référence et son propre suivi.</p>
      </div>
      <div className="flex justify-between gap-3 font-semibold">
        <span>{title}</span>
        <span className="shrink-0 text-primary">{fcfa(amount)}</span>
      </div>
      {loaded ? (
        means.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Le paiement n’est pas disponible pour le moment. Aucun prélèvement ne peut avoir lieu.
          </p>
        ) : (
          <div className="space-y-3">
            <PaymentMeans idPrefix={`pay-${purpose}`} available={means} mean={mean} onMean={setMean} phone={phone} onPhone={setPhone} />
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={accepted}
                onCheckedChange={(v) => {
                  setAccepted(v === true);
                }}
              />
              J’accepte les conditions de vente.
            </label>
          </div>
        )
      ) : (
        <p className="text-sm text-muted-foreground">Vérification des moyens de paiement…</p>
      )}
      <Button
        className="w-full bg-brand text-primary-foreground"
        disabled={!loaded || busy || !accepted || phoneProblem(mean, phone) !== null || !means.includes(mean)}
        onClick={() => {
          void pay();
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}{" "}
        {means.length > 0 ? "Payer en toute sécurité" : "Paiement indisponible"}
      </Button>
      {hosted && (
        <HostedCheckout
          session={hosted}
          onClose={() => {
            setHosted(null);
          }}
          onPaid={() => {
            setHosted(null);
            onPaid?.();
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
            onPaid?.();
          }}
        />
      )}
    </div>
  );
}
