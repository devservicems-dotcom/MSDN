// Search metadata shared by the root shell and the home route. JSON-LD mirrors the visible FAQ of PresentationPage.
export const SHOP_TITLE =
  "MS CHOP — La marketplace de toute l’Afrique | Niger";
export const SHOP_DESCRIPTION =
  "Achetez et vendez e-books, formations, services et produits sur MS CHOP. Marketplace conçue au Niger pour l’Afrique francophone, avec paiement Mobile Money et suivi des commandes.";
export const SHOP_OG_IMAGE = "https://msdigitalnetwork.site/og-image.png";
export const SHOP_JSON_LD: string = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://msdigitalnetwork.site/#organization",
      name: "MS Digital Network",
      alternateName: "MSDN",
      url: "https://msdigitalnetwork.site",
      logo: "https://msdigitalnetwork.site/logo.svg",
      founder: {
        "@type": "Person",
        name: "Abou Sofiane Mahamane Sani Sady",
      },
      areaServed: ["NE", "Africa"],
      email: "support@msdigitalnetwork.site",
      sameAs: [],
    },
    {
      "@type": "WebSite",
      "@id": "https://msdigitalnetwork.site/shop/#website",
      url: "https://msdigitalnetwork.site/shop/",
      name: "MS CHOP",
      alternateName: ["MS Digital Shop", "MS CHOP MSDN"],
      inLanguage: "fr",
      publisher: {
        "@id": "https://msdigitalnetwork.site/#organization",
      },
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: "https://msdigitalnetwork.site/shop/catalogue?q={search_term_string}",
        },
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@type": "OnlineStore",
      "@id": "https://msdigitalnetwork.site/shop/#store",
      name: "MS CHOP",
      slogan: "Achetez malin. Vendez partout.",
      url: "https://msdigitalnetwork.site/shop/",
      description:
        "Achetez et vendez e-books, formations, services et produits sur MS CHOP au Niger et en Afrique francophone. Paiement Mobile Money, MyNITA et AmanaTa, avec suivi des commandes.",
      parentOrganization: {
        "@id": "https://msdigitalnetwork.site/#organization",
      },
      areaServed: ["NE", "Africa"],
      currenciesAccepted: "XOF",
      paymentAccepted: "Mobile Money, MyNITA, AmanaTa",
    },
    {
      "@type": "FAQPage",
      "@id": "https://msdigitalnetwork.site/shop/#faq",
      mainEntity: [
        {
          "@type": "Question",
          name: "Quand le vendeur reçoit-il mon argent ?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Jamais avant la livraison. Les fonds sont libérés quand vous confirmez la réception, 7 jours après l’expédition d’un colis, ou 3 jours après l’achat d’un fichier numérique.",
          },
        },
        {
          "@type": "Question",
          name: "Comment je reçois mon ebook ?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Par e-mail juste après la confirmation du paiement, avec votre reçu. Il reste téléchargeable à tout moment dans « Mes achats ».",
          },
        },
        {
          "@type": "Question",
          name: "Comment suivre ma livraison ?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Le vendeur ajoute le transporteur et le numéro de suivi : vous les recevez par e-mail et dans « Mes achats ».",
          },
        },
        {
          "@type": "Question",
          name: "Comment faire une réclamation ?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Dans « Mes achats », ouvrez la commande et touchez « Faire une réclamation » dans les 14 jours suivant le paiement. Le vendeur peut répondre, puis MS Digital Shop tranche.",
          },
        },
        {
          "@type": "Question",
          name: "Puis-je ouvrir ma boutique ?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Oui. La première boutique est gratuite pour tous les membres inscrits. La deuxième coûte 2 000 FCFA en paiement unique. Les détenteurs VIP peuvent bénéficier d’avantages supplémentaires selon les règles affichées dans leur espace.",
          },
        },
      ],
    },
  ],
}).replaceAll("<", String.raw`\u003c`);
