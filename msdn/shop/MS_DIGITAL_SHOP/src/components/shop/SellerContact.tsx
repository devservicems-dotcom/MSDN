import type { ReactElement } from "react";
import type { StoreInfo } from "@/lib/shop-records";
import { storeInfoSchema } from "@/lib/shop-records";
import { snapshotValue } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";
import { Mail, MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { telLink, whatsappLink } from "@/lib/store-contact";
import { StoreContact } from "./StoreContact";

// Bloc « Contacter le vendeur » : boutons directs (WhatsApp, appel, e-mail) + coordonnées complètes.
// Visible sans connexion : la boutique est publique.
export function SellerContact({
  sellerUid,
  storeId,
  productTitle,
  compact = false,
}: {
  sellerUid: string;
  storeId?: string;
  productTitle?: string;
  compact?: boolean;
}): ReactElement | null {
  const [store, setStore] = useState<StoreInfo | null>(null);

  useEffect(
    () =>
      onValue(
        ref(db(), `${SHOP_ROOT}/stores/${storeId ?? sellerUid}`),
        (s) => {
          setStore(s.exists() ? snapshotValue(s, storeInfoSchema) : null);
        },
        () => {
          setStore(null);
        },
      ),
    [sellerUid, storeId],
  );

  if (!store) {
    return null;
  }

  const subject =
    productTitle !== undefined && productTitle !== ""
      ? `Question sur « ${productTitle} »`
      : `Question sur la boutique ${store.name ?? ""}`.trim();
  const message =
    productTitle !== undefined && productTitle !== ""
      ? `Bonjour, je suis intéressé(e) par « ${productTitle} » sur MS Digital Shop. Pouvez-vous me renseigner ?`
      : `Bonjour, je souhaite avoir des informations sur votre boutique ${store.name ?? ""} sur MS Digital Shop.`;
  const wa =
    store.whatsapp !== undefined && store.whatsapp !== "" ? whatsappLink(store.whatsapp) : "";
  const tel = store.phone !== undefined && store.phone !== "" ? telLink(store.phone) : "";
  const mail =
    store.contactEmail !== undefined && store.contactEmail !== ""
      ? `mailto:${store.contactEmail}?subject=${encodeURIComponent(subject)}`
      : "";

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div>
        <h2 className="font-semibold">Contacter le vendeur</h2>
        {store.name !== undefined && store.name !== "" && (
          <p className="text-xs text-muted-foreground">
            {store.name}
            {store.sellerName !== undefined && store.sellerName !== ""
              ? ` · ${store.sellerName}`
              : ""}
          </p>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {wa && (
          <Button asChild className="bg-green-600 text-white hover:bg-green-700">
            <a
              href={`${wa}?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle /> WhatsApp
            </a>
          </Button>
        )}
        {tel && (
          <Button asChild variant="outline">
            <a href={tel}>
              <Phone /> Appeler
            </a>
          </Button>
        )}
        {mail && (
          <Button asChild variant="outline">
            <a href={mail}>
              <Mail /> E-mail
            </a>
          </Button>
        )}
      </div>
      {!wa && !tel && !mail && (
        <p className="text-sm text-muted-foreground">
          Ce vendeur n’a pas encore renseigné ses coordonnées.
        </p>
      )}
      {!compact && <StoreContact store={store} />}
    </section>
  );
}
