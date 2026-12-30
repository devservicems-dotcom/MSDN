import type { ReactElement } from "react";
import { Clock, Mail, MapPin, Phone, Truck, Wallet } from "lucide-react";
import { DELIVERY_LABEL, telLink, whatsappLink } from "@/lib/store-contact";

export interface StoreContactInfo {
  support?: string | undefined;
  delivery?: string | undefined;
  policies?: string | undefined;
  whatsapp?: string | undefined;
  phone?: string | undefined;
  contactEmail?: string | undefined;
  location?: string | undefined;
  hours?: string | undefined;
  deliveryMode?: string | undefined;
  paymentRelease?: string | undefined;
}

type Row = { icon?: typeof Mail; brandLogo?: string; label: string; value: string; href?: string };

export function StoreContact({ store }: { store: StoreContactInfo }): ReactElement {
  const rows: Array<Row> = [];
  if (store.location !== undefined && store.location !== "") {
    rows.push({ icon: MapPin, label: "Lieu", value: store.location });
  }
  if (store.hours !== undefined && store.hours !== "") {
    rows.push({ icon: Clock, label: "Horaires", value: store.hours });
  }
  if (store.whatsapp !== undefined && store.whatsapp !== "") {
    rows.push({
      brandLogo: "/shop/icons/platform-logos/whatsapp.svg",
      label: "WhatsApp",
      value: store.whatsapp,
      href: whatsappLink(store.whatsapp),
    });
  }
  if (store.phone !== undefined && store.phone !== "") {
    rows.push({ icon: Phone, label: "Téléphone", value: store.phone, href: telLink(store.phone) });
  }
  if (store.contactEmail !== undefined && store.contactEmail !== "") {
    rows.push({
      icon: Mail,
      label: "E-mail",
      value: store.contactEmail,
      href: `mailto:${store.contactEmail}`,
    });
  }
  if (
    (store.whatsapp === undefined || store.whatsapp === "") &&
    (store.phone === undefined || store.phone === "") &&
    (store.contactEmail === undefined || store.contactEmail === "") &&
    store.support !== undefined &&
    store.support !== ""
  ) {
    rows.push({ icon: Mail, label: "Support", value: store.support });
  }
  if (store.deliveryMode !== undefined && store.deliveryMode !== "") {
    rows.push({
      icon: Truck,
      label: "Livraison",
      value: [DELIVERY_LABEL.get(store.deliveryMode) ?? "", store.delivery ?? ""]
        .filter(Boolean)
        .join(" · "),
    });
  } else if (store.delivery !== undefined && store.delivery !== "") {
    rows.push({ icon: Truck, label: "Livraison", value: store.delivery });
  }
  if (store.paymentRelease !== undefined && store.paymentRelease !== "") {
    rows.push({
      icon: Wallet,
      label: "Paiement et retrait des fonds",
      value: store.paymentRelease,
    });
  }

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4 text-sm">
      <h2 className="font-semibold">Contacts et informations pratiques</h2>
      {rows.map((r) => (
        <div key={r.label} className="flex gap-3">
          {r.brandLogo ? (
            <img src={r.brandLogo} alt="" width={20} height={20} className="mt-0.5 h-5 w-5 shrink-0 object-contain" loading="lazy" decoding="async" />
          ) : r.icon ? (
            <r.icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          ) : null}
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{r.label}</p>
            {r.href !== undefined && r.href !== "" ? (
              <a
                href={r.href}
                target="_blank"
                rel="noopener noreferrer"
                className="break-words text-primary underline-offset-2 hover:underline"
              >
                {r.value}
              </a>
            ) : (
              <p className="break-words whitespace-pre-line">{r.value}</p>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
