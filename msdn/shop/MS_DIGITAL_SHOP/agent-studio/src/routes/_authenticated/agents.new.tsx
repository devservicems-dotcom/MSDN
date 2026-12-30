import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { WandSparkles } from "lucide-react";
import { AgentForm, EMPTY_AGENT, templateToForm } from "@/components/app/agent-form";
import { PageHeader } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { AGENT_TEMPLATES, getTemplate } from "@/lib/core/agent-templates";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/agents/new")({
  validateSearch: (s: Record<string, unknown>): { template?: string } => {
    const t =
      typeof s["template"] === "string"
        ? s["template"]
        : s["preset"] === "motion"
          ? "motion-design"
          : undefined;
    return t && getTemplate(t) ? { template: t } : {};
  },
  head: () => ({
    meta: [
      { title: "Créer un agent — MS AGENT STUDIO" },
      {
        name: "description",
        content:
          "Configurez un nouvel agent : instructions, modèles, Skills, outils, connecteurs et permissions.",
      },
      { property: "og:title", content: "Créer un agent — MS AGENT STUDIO" },
      { property: "og:description", content: "Nouvel agent IA polyvalent." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NewAgent,
});

function NewAgent() {
  const { template } = Route.useSearch();
  const navigate = useNavigate();
  const tpl = template ? getTemplate(template) : undefined;
  const choose = (id: string | undefined) =>
    void navigate({ to: "/agents/new", search: id ? { template: id } : {}, replace: true });
  return (
    <>
      <PageHeader
        eyebrow="Mes agents"
        title={tpl ? `Agent : ${tpl.name}` : "Créer un agent"}
        description={
          tpl
            ? `${tpl.description} Tout reste modifiable avant de créer.`
            : "Partez d'un modèle ou d'une page blanche. Seul le nom est obligatoire."
        }
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/assistant">
              <WandSparkles /> Le faire avec l'Assistant
            </Link>
          </Button>
        }
      />
      <section aria-label="Modèles d'agents" className="mb-6">
        <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Partir d'un modèle
        </h2>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => choose(undefined)}
            aria-pressed={!tpl}
            className={cn(
              "tap min-w-[10.5rem] rounded-xl border p-3 text-left transition-colors sm:min-w-0",
              !tpl
                ? "border-electric/60 bg-primary/10"
                : "border-border bg-surface/60 hover:border-electric/40",
            )}
          >
            <span className="text-xl" aria-hidden>
              📝
            </span>
            <span className="mt-1 block text-sm font-medium">Page blanche</span>
            <span className="block text-xs text-muted-foreground">Tout configurer vous-même</span>
          </button>
          {AGENT_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => choose(t.id)}
              aria-pressed={tpl?.id === t.id}
              className={cn(
                "tap min-w-[10.5rem] rounded-xl border p-3 text-left transition-colors sm:min-w-0",
                tpl?.id === t.id
                  ? "border-electric/60 bg-primary/10"
                  : "border-border bg-surface/60 hover:border-electric/40",
              )}
            >
              <span className="text-xl" aria-hidden>
                {t.avatar}
              </span>
              <span className="mt-1 block text-sm font-medium">{t.name}</span>
              <span className="line-clamp-2 block text-xs text-muted-foreground">
                {t.description}
              </span>
            </button>
          ))}
        </div>
      </section>
      <AgentForm
        key={tpl?.id ?? "empty"}
        initial={tpl ? templateToForm(tpl) : EMPTY_AGENT}
        {...(tpl ? { presetSlugs: tpl.skills } : {})}
      />
    </>
  );
}
