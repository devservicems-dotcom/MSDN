import { createFileRoute } from "@tanstack/react-router";
import { ShopApp } from "@/components/shop/ShopApp";
import { SHOP_DESCRIPTION, SHOP_JSON_LD, SHOP_OG_IMAGE, SHOP_TITLE } from "@/lib/shop-seo";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: SHOP_TITLE },
      { name: "description", content: SHOP_DESCRIPTION },
      {
        name: "keywords",
        content:
          "MS CHOP, MS Digital Shop, marketplace Niger, marketplace Afrique francophone, acheter en ligne Niger, vendre en ligne Afrique, e-book PDF FCFA, formation digitale Niger, services numériques Niger, freelance Niger, produits physiques, boutique en ligne Afrique, Mobile Money, MyNITA, AmanaTa, MS Digital Network",
      },
      { property: "og:title", content: SHOP_TITLE },
      { property: "og:description", content: SHOP_DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:locale", content: "fr_FR" },
      { property: "og:site_name", content: "MS CHOP · MS Digital Network" },
      { property: "og:url", content: "https://msdigitalnetwork.site/shop/" },
      { property: "og:image", content: SHOP_OG_IMAGE },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: SHOP_TITLE },
      { name: "twitter:description", content: SHOP_DESCRIPTION },
      { name: "twitter:image", content: SHOP_OG_IMAGE },
      { name: "robots", content: "index,follow,max-image-preview:large,max-snippet:-1" },
    ],
    links: [
      { rel: "canonical", href: "https://msdigitalnetwork.site/shop/" },
      {
        rel: "alternate",
        type: "text/plain",
        href: "/shop/llms.txt",
        title: "Résumé pour assistants IA",
      },
    ],
    scripts: [{ type: "application/ld+json", children: SHOP_JSON_LD }],
  }),
  component: ShopLanding,
});

// MS CHOP opens directly on its real catalogue. ShopApp keeps Firebase and browser-only
// work inside effects; its own initial state provides a branded loading screen while auth resolves.
function ShopLanding() {
  return <ShopApp />;
}
