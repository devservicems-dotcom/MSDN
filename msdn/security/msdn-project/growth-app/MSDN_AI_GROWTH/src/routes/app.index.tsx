import { Link, createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, Bot, CalendarClock, CheckCircle2, GraduationCap, Layers, Megaphone, Plus, Send, Sparkles } from "lucide-react";

import { AiBudget } from "@/components/growth/budget";
import { useAction } from "@/components/growth/hooks";
import { Empty, ErrorNote, Loading, PageHeader, Panel, StatusBadge, formatDate } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import type { ActivityLog, Campaign, Channel, Course, Post } from "@/lib/growth/types";

export const Route = createFileRoute("/app/")({
  component: Dashboard,
});

interface Overview {
  channels: Array<Channel>;
  courses: Array<Course>;
  modulesCount: number;
  posts: Array<Post>;
  campaigns: Array<Campaign>;
  logs: Array<ActivityLog>;
}

function Dashboard() {
  const overview = useAction<Overview>("overview", {}, { refetchInterval: 60_000 });
  const actions = (
    <>
      <Button asChild className="bg-brand-gradient text-primary-foreground shadow-glow hover:opacity-95">
        <Link to="/app/formations">
          <Plus className="h-4 w-4" aria-hidden />
          Nouvelle formation
        </Link>
      </Button>
      <Button asChild variant="secondary">
        <Link to="/app/assistant">
          <Sparkles className="h-4 w-4" aria-hidden />
          Assistant IA
        </Link>
      </Button>
    </>
  );

  if (overview.isLoading) {
    return (
      <>
        <PageHeader title="Tableau de bord" description="Les chiffres viennent uniquement des données enregistrées." actions={actions} />
        <Loading />
      </>
    );
  }
  if (overview.error || !overview.data) {
    return (
      <>
        <PageHeader title="Tableau de bord" actions={actions} />
        <ErrorNote error={overview.error} />
      </>
    );
  }
  const data = {
    channels: Array.isArray(overview.data.channels) ? overview.data.channels : [],
    courses: Array.isArray(overview.data.courses) ? overview.data.courses : [],
    modulesCount: Number.isFinite(overview.data.modulesCount) ? overview.data.modulesCount : 0,
    posts: Array.isArray(overview.data.posts) ? overview.data.posts : [],
    campaigns: Array.isArray(overview.data.campaigns) ? overview.data.campaigns : [],
    logs: Array.isArray(overview.data.logs) ? overview.data.logs : [],
  };
  const count = (status: Post["status"]) => data.posts.filter((post) => post.status === status).length;
  const pending = data.posts.filter((post) => ["DRAFT", "REVIEW", "APPROVED", "SCHEDULED"].includes(post.status)).length;
  const stats = [
    { label: "Chaînes connectées", value: data.channels.length, icon: Bot },
    { label: "Formations créées", value: data.courses.length, icon: GraduationCap },
    { label: "Modules générés", value: data.modulesCount, icon: Layers },
    { label: "Publications réussies", value: count("PUBLISHED"), icon: CheckCircle2 },
    { label: "En attente", value: pending, icon: CalendarClock },
    { label: "En échec", value: count("FAILED"), icon: AlertTriangle },
    { label: "Campagnes actives", value: data.campaigns.filter((campaign) => campaign.status === "active").length, icon: Megaphone },
    { label: "Programmées", value: count("SCHEDULED"), icon: Send },
  ];
  const upcoming = data.posts
    .filter((post) => post.status === "SCHEDULED" && post.scheduledAt)
    .sort((a, b) => (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0))
    .slice(0, 8);
  const days = new Map<string, Array<Post>>();
  for (const post of upcoming) {
    const key = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date(post.scheduledAt ?? 0));
    days.set(key, [...(days.get(key) ?? []), post]);
  }

  return (
    <>
      <PageHeader title="Tableau de bord" description="Les chiffres viennent uniquement des données enregistrées." actions={actions} />
      <div className="mb-3">
        <AiBudget />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-border bg-card p-4 shadow-panel">
            <stat.icon className="h-4 w-4 text-accent" aria-hidden />
            <p className="mt-3 font-display text-3xl font-semibold tabular-nums text-foreground">{stat.value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{stat.label}</p>
          </div>
        ))}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <Panel
          title="Calendrier des prochaines publications"
          action={
            <Button asChild size="sm" variant="ghost">
              <Link to="/app/publications">Tout voir</Link>
            </Button>
          }
        >
          {upcoming.length === 0 ? (
            <Empty title="Aucune publication programmée" hint="Approuve les leçons d’une formation puis programme leur diffusion." />
          ) : (
            <div className="space-y-4">
              {[...days.entries()].map(([day, posts]) => (
                <div key={day}>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{day}</p>
                  <ul className="space-y-2">
                    {posts.map((post) => (
                      <li key={post.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-muted/50 px-3 py-2">
                        <span className="font-display text-sm font-semibold tabular-nums text-accent">
                          {new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(new Date(post.scheduledAt ?? 0))}
                        </span>
                        <span className="truncate text-sm text-foreground">{post.title}</span>
                        <StatusBadge status={post.status} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Historique récent">
          {data.logs.length === 0 ? (
            <Empty title="Aucune activité pour le moment" />
          ) : (
            <ul className="space-y-3">
              {data.logs.map((log) => (
                <li key={log.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
                  <span className={`mt-1.5 h-2 w-2 rounded-full ${log.level === "error" ? "bg-destructive" : log.level === "success" ? "bg-success" : "bg-accent"}`} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{log.action}</p>
                    <p className="truncate text-xs text-muted-foreground">{log.detail}</p>
                    <p className="text-[11px] text-muted-foreground/80">{formatDate(log.createdAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
