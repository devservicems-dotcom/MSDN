import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { PROVIDERS } from "@/lib/core/providers";
import { ConnectionsPanel } from "@/components/app/connections-panel";
import { Monogram, PageHeader, Pill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/providers/")({
  head: () => ({
    meta: [
      { title: "Fournisseurs IA — MS AGENT STUDIO" },
      {
        name: "description",
        content:
          "Connectez vos propres comptes fournisseurs IA, testez vos clés et découvrez vos modèles.",
      },
      { property: "og:title", content: "Fournisseurs IA — MS AGENT STUDIO" },
      { property: "og:description", content: "Vos connexions aux fournisseurs IA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Providers,
});

function Providers() {
  return (
    <>
      <PageHeader
        eyebrow="Capacités"
        title="Centre des fournisseurs IA"
        description="Chaque membre utilise ses propres comptes et ses propres clés. La plateforme ne prête aucune clé et ne fournit pas de jetons : quotas et facturation sont ceux de vos comptes."
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {PROVIDERS.map((p, i) => (
          <Link
            key={p.id}
            to="/providers/$providerId"
            params={{ providerId: p.id }}
            className="glass card-interactive animate-rise rounded-2xl p-4"
            style={{ animationDelay: `${i * 35}ms` }}
          >
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
              <Monogram text={p.monogram} />
              <h2 className="truncate text-sm font-semibold">{p.name}</h2>
              <ArrowUpRight className="size-4 text-muted-foreground" />
            </div>
            <p className="mt-3 text-sm text-muted-foreground">{p.description}</p>
            <div className="mt-3">
              <Pill tone={p.pricingFromApi ? "ok" : "muted"}>
                {p.pricingFromApi ? "Tarifs lus dans l'API" : "Tarifs non fournis par l'API"}
              </Pill>
            </div>
          </Link>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Les pastilles affichent les initiales des fournisseurs : aucun logo officiel n'est reproduit
        sans autorisation.
      </p>
      <div className="mt-8">
        <ConnectionsPanel />
      </div>
    </>
  );
}
