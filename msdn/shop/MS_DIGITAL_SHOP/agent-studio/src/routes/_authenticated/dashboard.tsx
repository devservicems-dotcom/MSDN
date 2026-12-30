import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bot,
  Boxes,
  Cable,
  Cpu,
  FolderKanban,
  FolderPlus,
  MessagesSquare,
  Plus,
  Sparkles,
  Wallet,
  Zap,
} from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { useAuth } from "@/hooks/use-auth";
import { useBillingEnabled } from "@/hooks/use-billing";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { fmtDate, PageHeader, Section, StatusPill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Accueil — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Vue d'ensemble de vos agents, connexions, modèles, projets et tâches.",
      },
      { property: "og:title", content: "Accueil — MS AGENT STUDIO" },
      { property: "og:description", content: "Vue d'ensemble de votre studio." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

const count = async (
  table:
    "agents" | "provider_connections" | "provider_models" | "projects" | "connectors" | "tasks",
  filter?: [string, string | boolean],
) => {
  let q = db.from(table).select("id", { count: "exact", head: true });
  if (filter) q = q.eq(filter[0], filter[1]);
  return (await q).count ?? 0;
};

function Dashboard() {
  const { user } = useAuth();
  const billing = useBillingEnabled();
  const uid = user?.id ?? "";
  const { data } = useQuery({
    queryKey: ["dashboard", uid],
    queryFn: async () => {
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
      const [
        agents,
        connections,
        models,
        projectsCount,
        connectors,
        running,
        projects,
        tasks,
        errors,
        usage,
        sub,
        settings,
      ] = await Promise.all([
        count("agents", ["archived", false]),
        count("provider_connections", ["enabled", true]),
        count("provider_models", ["available", true]),
        count("projects"),
        count("connectors"),
        count("tasks", ["status", "running"]),
        db
          .from("projects")
          .select("id,name,updated_at")
          .eq("user_id", uid)
          .order("updated_at", { ascending: false })
          .limit(5),
        db
          .from("tasks")
          .select("id,title,status,started_at,conversation_id")
          .eq("user_id", uid)
          .in("status", ["running", "waiting"])
          .order("started_at", { ascending: false })
          .limit(5),
        db
          .from("tasks")
          .select("id,title,status,error,started_at,conversation_id")
          .eq("user_id", uid)
          .in("status", ["failed", "blocked"])
          .order("started_at", { ascending: false })
          .limit(5),
        db
          .from("usage_events")
          .select("prompt_tokens,completion_tokens,est_cost_usd")
          .eq("user_id", uid)
          .gte("created_at", monthStart)
          .order("created_at", { ascending: false })
          .limit(1000),
        db
          .from("subscriptions")
          .select("plan_id, plans(name,limits)")
          .eq("user_id", uid)
          .maybeSingle(),
        db.from("user_settings").select("free_only,spend_cap_usd").eq("user_id", uid).maybeSingle(),
      ]);
      const u = usage.data ?? [];
      return {
        agents,
        connections,
        models,
        projectsCount,
        connectors,
        running,
        projects: projects.data ?? [],
        tasks: tasks.data ?? [],
        errors: errors.data ?? [],
        tokens: u.reduce((n, x) => n + x.prompt_tokens + x.completion_tokens, 0),
        calls: u.length,
        cost: u.reduce((n, x) => n + Number(x.est_cost_usd ?? 0), 0),
        unknownCost: u.filter((x) => x.est_cost_usd === null).length,
        plan: sub.data?.plans?.name ?? "Free",
        limits: (sub.data?.plans?.limits ?? {}) as Record<string, number>,
        settings: settings.data,
      };
    },
    refetchInterval: 20000,
  });
  const stats = [
    { label: "Agents", value: data?.agents, icon: Bot, to: "/agents" as const },
    { label: "Connexions actives", value: data?.connections, icon: Cpu, to: "/providers" as const },
    { label: "Modèles disponibles", value: data?.models, icon: Boxes, to: "/models" as const },
    { label: "Tâches en cours", value: data?.running, icon: Zap, to: "/history" as const },
  ];
  const quota = (used: number | undefined, key: string) => {
    const lim = data?.limits[key];
    return {
      used: used ?? 0,
      lim,
      pct: lim && lim > 0 ? Math.min(100, ((used ?? 0) / lim) * 100) : 0,
    };
  };
  const steps = [
    {
      done: (data?.connections ?? 0) > 0,
      label: "Ajouter une connexion à un fournisseur IA",
      to: "/providers" as const,
    },
    {
      done: (data?.models ?? 0) > 0,
      label: "Découvrir vos modèles accessibles",
      to: "/providers" as const,
    },
    {
      done: (data?.agents ?? 0) > 0,
      label: "Créer votre premier agent",
      to: "/agents/new" as const,
    },
  ];
  const onboarding = data && steps.some((s) => !s.done);
  return (
    <>
      <PageHeader
        eyebrow="Tableau de bord"
        title="Bonjour 👋"
        description="Vos agents, vos capacités et votre activité en un coup d'œil."
        actions={
          <>
            <Button asChild className="bg-brand tap border-0 text-primary-foreground">
              <Link to="/agents/new">
                <Plus /> Créer un agent
              </Link>
            </Button>
            <Button asChild variant="outline" className="tap">
              <Link to="/chat">
                <MessagesSquare /> Ouvrir un chat
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s, i) => (
          <Link
            key={s.label}
            to={s.to}
            className="glass card-interactive animate-rise rounded-2xl p-4"
            style={{ animationDelay: `${i * 60}ms` }}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{s.label}</span>
              <s.icon className="size-4 text-electric" />
            </div>
            <p className="font-display mt-3 text-3xl font-bold tabular-nums">
              {s.value === undefined ? (
                <span className="skeleton-shimmer inline-block h-8 w-12 rounded-md align-middle" />
              ) : (
                s.value
              )}
            </p>
          </Link>
        ))}
      </div>

      {onboarding && (
        <div className="glass animate-rise mt-4 rounded-2xl p-5">
          <h2 className="font-semibold">Pour démarrer</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Vous pouvez explorer librement : aucune étape n'est obligatoire avant les autres pages.
          </p>
          <ol className="mt-3 grid gap-2 sm:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.label}>
                <Link
                  to={s.to}
                  className="tap flex items-center gap-3 rounded-xl border border-border bg-surface/60 p-3 text-sm hover:border-electric/40"
                >
                  <span
                    className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${s.done ? "bg-success/20 text-success" : "bg-primary/25 text-electric"}`}
                  >
                    {s.done ? "✓" : i + 1}
                  </span>
                  <span className={s.done ? "text-muted-foreground line-through" : ""}>
                    {s.label}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Section
          title="Consommation du mois"
          hint="Mesurée par la plateforme à partir des réponses des fournisseurs."
        >
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Appels de modèles</dt>
              <dd className="font-display text-xl font-bold tabular-nums">{data?.calls ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Jetons</dt>
              <dd className="font-display text-xl font-bold tabular-nums">
                {data ? data.tokens.toLocaleString("fr-FR") : "—"}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-muted-foreground">Coût estimé (tarifs connus)</dt>
              <dd className="font-display text-xl font-bold tabular-nums">
                {data ? `${data.cost.toFixed(4)} USD` : "—"}
              </dd>
              {data && data.unknownCost > 0 && (
                <p className="mt-1 text-[11px] text-warning">
                  {data.unknownCost} appel(s) sans tarif communiqué par le fournisseur : vérifiez
                  votre compte chez lui.
                </p>
              )}
            </div>
          </dl>
          <Link
            to="/settings"
            className="mt-4 flex items-center gap-2 rounded-xl border border-border bg-surface/60 p-3 text-xs hover:border-electric/40"
          >
            <Wallet className="size-4 shrink-0 text-electric" />
            {data?.settings?.free_only !== false
              ? "Mode « gratuit uniquement » actif : aucun appel potentiellement payant n'est envoyé."
              : `Dépenses autorisées jusqu'à ${Number(data?.settings?.spend_cap_usd ?? 0)} USD par mois.`}
          </Link>
        </Section>

        {billing === true && (
          <Section
            title={`Formule ${data?.plan ?? ""}`}
            hint="Limites propres à MS AGENT STUDIO, distinctes des quotas de vos fournisseurs."
            actions={
              <Button asChild size="sm" variant="ghost">
                <Link to="/subscriptions">Détails</Link>
              </Button>
            }
          >
            <div className="space-y-3">
              {(
                [
                  ["Agents", data?.agents, "agents"],
                  ["Projets", data?.projectsCount, "projects"],
                  ["Connecteurs", data?.connectors, "connectors"],
                ] as const
              ).map(([label, used, key]) => {
                const q = quota(used, key);
                return (
                  <div key={key}>
                    <div className="mb-1 flex justify-between text-xs">
                      <span>{label}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {q.used} / {q.lim === undefined ? "—" : q.lim < 0 ? "illimité" : q.lim}
                      </span>
                    </div>
                    <Progress value={q.pct} className="h-1.5" />
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        <Section title="Raccourcis">
          <div className="grid grid-cols-2 gap-2">
            {[
              { to: "/providers" as const, icon: Cpu, label: "Ajouter un fournisseur" },
              { to: "/connectors" as const, icon: Cable, label: "Créer un connecteur" },
              { to: "/skills" as const, icon: Sparkles, label: "Ajouter une Skill" },
              { to: "/projects" as const, icon: FolderPlus, label: "Nouveau projet" },
            ].map((s) => (
              <Link
                key={s.to}
                to={s.to}
                className="tap flex flex-col gap-2 rounded-xl border border-border bg-surface/60 p-3 text-xs font-medium hover:border-electric/40"
              >
                <s.icon className="size-4 text-electric" />
                {s.label}
              </Link>
            ))}
          </div>
        </Section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Section title="Tâches en cours">
          {data?.tasks.length ? (
            <ul className="space-y-2">
              {data.tasks.map((t) => (
                <li key={t.id}>
                  <Link
                    to="/chat/$conversationId"
                    params={{ conversationId: t.conversation_id }}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-border bg-surface/60 p-3 text-sm hover:border-electric/40"
                  >
                    <span className="truncate">{t.title || "Tâche"}</span>
                    <StatusPill status={t.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Aucune tâche en cours.</p>
          )}
        </Section>
        <Section title="Dernières erreurs">
          {data?.errors.length ? (
            <ul className="space-y-2">
              {data.errors.map((t) => (
                <li key={t.id}>
                  <Link
                    to="/chat/$conversationId"
                    params={{ conversationId: t.conversation_id }}
                    className="block rounded-xl border border-border bg-surface/60 p-3 text-sm hover:border-electric/40"
                  >
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                      <span className="truncate">{t.title || "Tâche"}</span>
                      <StatusPill status={t.status} />
                    </div>
                    {t.error && (
                      <p className="mt-1 line-clamp-2 flex gap-1.5 text-xs text-muted-foreground">
                        <AlertTriangle className="mt-0.5 size-3 shrink-0 text-warning" />
                        {t.error}
                      </p>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Aucune erreur récente.</p>
          )}
        </Section>
        <Section
          title="Projets récents"
          actions={
            <Button asChild size="sm" variant="ghost">
              <Link to="/projects">Tous</Link>
            </Button>
          }
        >
          {data?.projects.length ? (
            <ul className="space-y-2">
              {data.projects.map((p) => (
                <li key={p.id}>
                  <Link
                    to="/projects/$projectId"
                    params={{ projectId: p.id }}
                    className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border border-border bg-surface/60 p-3 text-sm hover:border-electric/40"
                  >
                    <FolderKanban className="size-4 text-electric" />
                    <span className="min-w-0">
                      <span className="block truncate">{p.name}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {fmtDate(p.updated_at)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Aucun projet pour l'instant.</p>
          )}
        </Section>
      </div>
    </>
  );
}
