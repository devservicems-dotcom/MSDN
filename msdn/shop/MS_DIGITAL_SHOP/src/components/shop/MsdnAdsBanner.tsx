import type { z } from "zod";
import type { DataSnapshot } from "firebase/database";
import { sortedBy, textOr } from "@/lib/shop-logic";
import { campaignAdSchema } from "@/lib/shop-records";
import { snapshotEntries } from "@/lib/firebase-read";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";
import { ExternalLink, Megaphone, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { db, DB_ROOT, MSDN_URL, MSDN_VIP_URL } from "@/lib/firebase";

/** Annonces maison affichées quand aucune campagne MSDN n’est en ligne. */
const HOUSE_ADS: Array<MsdnCampaignAd> = [
  {
    id: "house-msdn",
    title: "Rejoignez MS Digital Network",
    description: "La communauté des talents digitaux : formations, opportunités et réseau.",
    targetUrl: MSDN_URL,
    category: "MS Digital Network",
  },
  {
    id: "house-vip",
    title: "Applications VIP MSDN",
    description: "Découvrez les outils et applications réservés aux membres VIP.",
    targetUrl: MSDN_VIP_URL,
    category: "Offre VIP",
  },
  {
    id: "house-shop",
    title: "Ouvrez votre boutique",
    description: "Vendez vos ebooks, formations et produits avec paiement sécurisé.",
    targetUrl: MSDN_URL,
    category: "MS Digital Shop",
  },
];

export type MsdnCampaignAd = Omit<z.infer<typeof campaignAdSchema>, "id"> & { id: string };

function readCampaigns(snapshot: DataSnapshot): Array<MsdnCampaignAd> {
  return snapshotEntries(snapshot, campaignAdSchema).map(([key, ad]) =>
    Object.assign(ad, { id: textOr(ad.id, key) }),
  );
}

function safeHttpsUrl(url: string | undefined): string {
  if (url === undefined || url === "") {
    return "";
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

function isCampaignVisible(ad: MsdnCampaignAd): boolean {
  if (ad.title === "" || ad.active === false) {
    return false;
  }
  if (
    ad.status !== undefined &&
    ad.status !== "" &&
    ad.status !== "published" &&
    ad.status !== "active"
  ) {
    return false;
  }
  if (!safeHttpsUrl(ad.targetUrl)) {
    return false;
  }
  if (ad.endDate !== undefined && ad.endDate !== "" && /^\d{4}-\d{2}-\d{2}$/u.test(ad.endDate)) {
    const ends = Date.parse(`${ad.endDate}T23:59:59Z`);
    if (Number.isFinite(ends) && ends < Date.now()) {
      return false;
    }
  }
  return true;
}

export function MsdnAdsBanner({ compact = false }: { compact?: boolean }): ReactElement {
  const [ads, setAds] = useState<Array<MsdnCampaignAd>>([]);

  useEffect(() => {
    let primary: Array<MsdnCampaignAd> = [];
    let secondary: Array<MsdnCampaignAd> = [];
    const merge = (): void => {
      // A campaign present in both lists is shown once, from the primary list.
      const byId = new Map([...secondary, ...primary].map((ad) => [ad.id, ad]));
      const visible = [...byId.values()].filter((ad) => isCampaignVisible(ad));
      setAds(sortedBy(visible, (a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)).slice(0, 6));
    };
    const stopA = onValue(
      ref(db(), `${DB_ROOT}/publicCampaigns`),
      (s) => {
        primary = readCampaigns(s);
        merge();
      },
      () => {
        primary = [];
        merge();
      },
    );
    const stopB = onValue(
      ref(db(), `${DB_ROOT}/publicConfig/campaigns`),
      (s) => {
        secondary = readCampaigns(s);
        merge();
      },
      () => {
        secondary = [];
        merge();
      },
    );
    return () => {
      stopA();
      stopB();
    };
  }, []);

  const shown = ads.length > 0 ? ads : HOUSE_ADS;

  return (
    <section aria-label="Publicités MS Digital Network" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gold/20 text-gold-foreground dark:text-gold">
            <Megaphone className="h-4 w-4" />
          </span>
          <div>
            <h2 className={compact ? "text-sm font-bold" : "text-base font-bold sm:text-lg"}>
              Annonces &amp; Campagnes MS Digital Network
            </h2>
            {!compact && (
              <p className="text-xs text-muted-foreground">
                Publicités diffusées en direct depuis l’application MS Digital Network
              </p>
            )}
          </div>
        </div>
        <Badge variant="secondary" className="gap-1 text-[11px]">
          <Sparkles className="h-3 w-3 text-primary" /> Sponsorisé
        </Badge>
      </div>

      <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
        {shown.map((ad) => {
          const href = safeHttpsUrl(ad.targetUrl);
          const media = safeHttpsUrl(ad.mediaUrl);
          const isVideo = ad.mediaType === "video" || /\.(mp4|webm|mov)(\?|$)/iu.test(media);
          return (
            <article
              key={ad.id}
              className="group flex w-[82%] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border-2 border-border bg-card shadow-sm sm:w-auto transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-glow"
            >
              {media && (
                <div className="relative aspect-[16/9] overflow-hidden bg-muted">
                  {isVideo ? (
                    <video
                      src={media}
                      controls
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <img
                      src={media}
                      alt={ad.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                    />
                  )}
                  <Badge className="absolute left-2.5 top-2.5 bg-gold text-gold-foreground">
                    {textOr(ad.category, "Publicité MSDN")}
                  </Badge>
                </div>
              )}
              <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                <div className="space-y-1.5">
                  {!media && (
                    <Badge className="bg-brand text-[11px] text-primary-foreground">
                      {textOr(ad.category, "Publicité MSDN")}
                    </Badge>
                  )}
                  <h3 className="line-clamp-2 text-sm font-bold leading-snug">{ad.title}</h3>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{ad.description}</p>
                </div>
                <Button asChild size="sm" variant="outline" className="w-full justify-between">
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    <span>Découvrir l’offre</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </Button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
