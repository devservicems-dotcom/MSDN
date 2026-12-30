import type { ReactElement } from "react";
import { CheckCircle2, Smartphone } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ALL_PAY_BRANDS, MOBILE_MONEY_BRANDS, PAY_LOGO_DIR, PAY_MEANS, phoneProblem } from "@/lib/payment-means";
import type { PayMean } from "@/lib/payment-means";

/** The brands a buyer can pay with, shown on payment screens and summaries. */
export function MobileMoneyLogos({
  className = "",
  withNiger = false,
}: {
  className?: string;
  /** Also shows MyNITA and AmanaTa (presentation pages; payment screens list them as choices). */
  withNiger?: boolean;
}): ReactElement {
  return (
    <ul
      className={`grid gap-1.5 ${withNiger ? "grid-cols-4" : "grid-cols-3"} ${className}`}
      aria-label={withNiger ? "Moyens de paiement acceptés" : "Moyens Mobile Money acceptés"}
    >
      {(withNiger ? ALL_PAY_BRANDS : MOBILE_MONEY_BRANDS).map((b) => (
        <li key={b.file}>
          <img
            src={`${PAY_LOGO_DIR}/${b.file}`}
            alt={b.label}
            width={320}
            height={128}
            loading="lazy"
            decoding="async"
            className="h-10 w-full rounded-lg border border-border bg-white object-contain"
          />
        </li>
      ))}
    </ul>
  );
}

/** Choice of the payment means and of the paying number, shared by the cart and the other payments. */
export function PaymentMeans({
  idPrefix,
  available,
  mean,
  onMean,
  phone,
  onPhone,
}: {
  idPrefix: string;
  available: ReadonlyArray<PayMean>;
  mean: PayMean;
  onMean: (mean: PayMean) => void;
  phone: string;
  onPhone: (phone: string) => void;
}): ReactElement {
  const info = PAY_MEANS.find((m) => m.id === mean);
  const problem = phone.trim() === "" ? null : phoneProblem(mean, phone);
  return (
    <div className="space-y-3">
      <div className="space-y-2" role="radiogroup" aria-label="Moyen de paiement">
        {PAY_MEANS.filter((m) => available.includes(m.id)).map((m) => {
          const active = m.id === mean;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                onMean(m.id);
              }}
              className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border p-3 text-left transition ${active ? "border-primary bg-primary/10 ring-2 ring-primary/20" : "border-border bg-card hover:border-primary/40"}`}
            >
              {m.logo === "" ? (
                <span className="grid h-10 w-14 place-items-center rounded-lg bg-secondary text-primary">
                  <Smartphone className="h-5 w-5" aria-hidden />
                </span>
              ) : (
                <img src={m.logo} alt="" width={320} height={128} className="h-10 w-14 rounded-lg border border-border bg-white object-contain" />
              )}
              <span className="min-w-0">
                <span className="block text-sm font-bold">{m.label}</span>
                <span className="block truncate text-xs text-muted-foreground">{m.hint}</span>
              </span>
              {active ? <CheckCircle2 className="h-5 w-5 text-primary" aria-hidden /> : <span className="h-5 w-5" />}
            </button>
          );
        })}
      </div>
      {mean === "mobile_money" && available.includes("mobile_money") && <MobileMoneyLogos />}
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-phone`}>
          {info?.nigerOnly === true ? `Numéro ${info.label} (Niger, +227)` : "Numéro Mobile Money (avec l’indicatif du pays)"}
        </Label>
        <Input
          id={`${idPrefix}-phone`}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder={info?.nigerOnly === true ? "+227 90 00 00 00" : "+229 90 00 00 00"}
          value={phone}
          aria-invalid={problem !== null}
          aria-describedby={`${idPrefix}-phone-help`}
          onChange={(e) => {
            onPhone(e.target.value);
          }}
        />
        <p id={`${idPrefix}-phone-help`} className={`text-xs ${problem === null ? "text-muted-foreground" : "font-medium text-destructive"}`}>
          {problem ?? (info?.nigerOnly === true ? "Ce moyen fonctionne uniquement avec un numéro du Niger." : "Vous validez le paiement sur votre téléphone.")}
        </p>
      </div>
    </div>
  );
}
