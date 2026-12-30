import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Info } from "lucide-react";
import { getProvider } from "@/lib/core/providers";
import { ConnectionsPanel } from "@/components/app/connections-panel";
import { Button } from "@/components/ui/button";
import { Monogram, PageHeader, Section } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/providers/$providerId")({
  loader: ({ params }) => {
    if (!getProvider(params.providerId)) throw notFound();
    return null;
  },
  head: ({ params }) => {
    const name = getProvider(params.providerId)?.name ?? "Fournisseur";
    return {
      meta: [
        { title: `${name} — MS AGENT STUDIO` },
        { name: "description", content: `Connexions, test et modèles pour ${name}.` },
        { property: "og:title", content: `${name} — MS AGENT STUDIO` },
        { property: "og:description", content: `Gérez vos connexions ${name}.` },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
    };
  },
  notFoundComponent: () => (
    <p className="p-8 text-center text-muted-foreground">
      Fournisseur inconnu.{" "}
      <Link to="/providers" className="text-electric underline">
        Retour
      </Link>
    </p>
  ),
  errorComponent: () => (
    <p className="p-8 text-center text-muted-foreground">Cette page n'a pas pu s'afficher.</p>
  ),
  component: ProviderDetail,
});

function ProviderDetail() {
  const { providerId } = Route.useParams();
  const p = getProvider(providerId);
  if (!p) return null;
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link to="/providers">
          <ArrowLeft /> Tous les fournisseurs
        </Link>
      </Button>
      <div className="mb-2 flex items-center gap-3">
        <Monogram text={p.monogram} className="size-14 text-base" />
      </div>
      <PageHeader
        title={p.name}
        description={p.description}
        actions={
          <>
            {p.site && (
              <Button asChild variant="outline" size="sm">
                <a href={p.site} target="_blank" rel="noreferrer">
                  Site officiel <ExternalLink />
                </a>
              </Button>
            )}
            {p.keyUrl && (
              <Button asChild variant="outline" size="sm">
                <a href={p.keyUrl} target="_blank" rel="noreferrer">
                  Obtenir une clé <ExternalLink />
                </a>
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Gratuité et facturation">
          <p className="flex gap-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0 text-electric" />
            {p.billingNote}
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            Ces informations peuvent changer : les conditions affichées sur votre compte chez le
            fournisseur font foi. MS AGENT STUDIO ne contourne aucun quota.
          </p>
        </Section>
        <Section title="Ce qui est pris en charge">
          <ul className="space-y-1.5 text-sm text-muted-foreground">
            <li>• Test de la clé et liste des modèles accessibles</li>
            <li>
              • Conversation avec appels d'outils (
              {p.kind === "anthropic" ? "API Messages native" : "format compatible OpenAI"})
            </li>
            <li>• Plusieurs connexions distinctes pour ce fournisseur</li>
            <li>• Secours automatique vers un autre modèle autorisé</li>
            <li className="text-warning">• Connexion OAuth : non disponible, clé API uniquement</li>
          </ul>
        </Section>
        <Section title="Paramètres requis">
          <ul className="space-y-1.5 text-sm text-muted-foreground">
            <li>• Clé API de votre compte</li>
            {p.needsAccountId && <li>• Identifiant de compte Cloudflare</li>}
            {p.needsBaseUrl ? (
              <li>• Adresse https de l'API (les adresses internes sont refusées)</li>
            ) : (
              <li>
                • Adresse de l'API : <code className="text-xs">{p.baseUrl}</code>
              </li>
            )}
          </ul>
        </Section>
      </div>
      <div className="mt-8">
        <ConnectionsPanel provider={p.id} />
      </div>
    </>
  );
}
