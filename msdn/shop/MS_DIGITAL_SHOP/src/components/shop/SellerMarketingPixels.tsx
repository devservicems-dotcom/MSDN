import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/** Consent-gated seller pixels. IDs are numeric only; arbitrary seller JavaScript is never executed. */
export function SellerMarketingPixels({
  storeId,
  metaPixelId,
  tiktokPixelId,
}: {
  storeId: string;
  metaPixelId?: string | undefined;
  tiktokPixelId?: string | undefined;
}) {
  const meta = /^\d{6,32}$/u.test(metaPixelId ?? "") ? metaPixelId ?? "" : "";
  const tiktok = /^\d{1,32}$/u.test(tiktokPixelId ?? "") ? tiktokPixelId ?? "" : "";
  const hasPixels = meta !== "" || tiktok !== "";
  const consentKey = `msdn-shop-marketing-consent:${storeId}`;
  const [consent, setConsent] = useState<"pending" | "accepted" | "refused">("pending");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(consentKey);
      setConsent(saved === "accepted" ? "accepted" : saved === "refused" ? "refused" : "pending");
    } catch {
      setConsent("refused");
    }
  }, [consentKey]);

  useEffect(() => {
    if (consent !== "accepted" || !hasPixels) return;
    const w = window as Window & {
      fbq?: ((...args: Array<string>) => void) & { q?: Array<Array<string>>; loaded?: boolean; version?: string };
      ttq?: any;
    };
    if (meta && !document.querySelector(`script[data-msdn-meta-pixel="${meta}"]`)) {
      let fbq = w.fbq;
      if (!fbq) {
        const queue: Array<Array<string>> = [];
        fbq = Object.assign((...args: Array<string>) => { queue.push(args); }, { q: queue, loaded: true, version: "2.0" });
      }
      w.fbq = fbq;
      const script = document.createElement("script");
      script.async = true;
      script.src = "https://connect.facebook.net/en_US/fbevents.js";
      script.dataset.msdnMetaPixel = meta;
      document.head.append(script);
      fbq("init", meta);
      fbq("track", "PageView");
    }
    if (tiktok && !document.querySelector(`script[data-msdn-tiktok-pixel="${tiktok}"]`)) {
      const ttq = w.ttq ?? [];
      if (!ttq._i) {
        const methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie", "holdConsent", "revokeConsent", "grantConsent"];
        ttq.setAndDefer = (target: any, method: string) => {
          target[method] = (...args: Array<unknown>) => { target.push([method, ...args]); };
        };
        for (const method of methods) ttq.setAndDefer(ttq, method);
        ttq.load = (id: string) => {
          const script = document.createElement("script");
          script.async = true;
          script.src = `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(id)}&lib=ttq`;
          script.dataset.msdnTiktokPixel = id;
          document.head.append(script);
        };
        w.ttq = ttq;
      }
      if (typeof ttq.load === "function") {
        ttq.load(tiktok);
        ttq.page?.();
      }
    }
  }, [consent, hasPixels, meta, tiktok]);

  function save(value: "accepted" | "refused") {
    try { window.localStorage.setItem(consentKey, value); } catch { /* no tracking if storage is unavailable */ }
    setConsent(value);
  }

  if (!hasPixels || consent !== "pending") return null;
  return (
    <aside className="rounded-2xl border border-border bg-card p-3 text-xs text-muted-foreground" aria-label="Choix de confidentialité">
      <p>Cette boutique souhaite mesurer ses campagnes publicitaires avec Meta/TikTok. Aucun pixel ne sera chargé sans votre accord.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => save("accepted")}>Accepter la mesure</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => save("refused")}>Refuser</Button>
      </div>
    </aside>
  );
}
