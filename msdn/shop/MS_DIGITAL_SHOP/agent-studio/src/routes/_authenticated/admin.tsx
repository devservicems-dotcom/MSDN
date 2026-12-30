import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { useAuth } from "@/hooks/use-auth";
import { billingEnabled } from "@/lib/core/limits";
import type { Json } from "@/lib/db-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, fmtDate, PageHeader, Pill, Section, StatusPill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Administration — MS AGENT STUDIO" },
      {
        name: "description",
        content:
          "Utilisateurs, formules, limites, fonctionnalités, tâches, journaux et signalements.",
      },
      { property: "og:title", content: "Administration — MS AGENT STUDIO" },
      { property: "og:description", content: "Espace administrateur." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Admin,
});

const FEATURES: Record<string, string> = {
  connector_sharing: "Partage de définitions de connecteurs",
  runners: "Environnements d'exécution",
  msdn_login: "Connexion MS DIGITAL NETWORK",
  signup_open: "Inscriptions ouvertes (information)",
};
const LIMIT_KEYS = [
  "agents",
  "projects",
  "connectors",
  "storage_mb",
  "concurrent_tasks",
  "task_minutes",
];

// L'accès aux données ci-dessous est accordé par la base de données aux seuls comptes administrateurs.
// Un autre compte qui ouvrirait cette page n'obtiendrait que ses propres lignes, et ses écritures seraient refusées.
function Admin() {
  const { isAdmin, user } = useAuth();
  const qc = useQueryClient();
  const [announce, setAnnounce] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: ["admin"],
    enabled: isAdmin,
    refetchInterval: 30000,
    queryFn: async () => {
      const since = new Date(Date.now() - 7 * 86400000).toISOString();
      const [
        profiles,
        subs,
        roles,
        plans,
        settings,
        tasks,
        logs,
        reports,
        usersCount,
        tasksCount,
        failedCount,
        usage,
      ] = await Promise.all([
        db.from("profiles").select("*").order("created_at", { ascending: false }).limit(200),
        db.from("subscriptions").select("*").limit(1000),
        db.from("user_roles").select("user_id,role").eq("role", "admin"),
        db.from("plans").select("*").order("sort"),
        db.from("platform_settings").select("*"),
        db
          .from("tasks")
          .select("id,user_id,title,status,error,started_at,model_used")
          .order("started_at", { ascending: false })
          .limit(60),
        db
          .from("task_logs")
          .select("id,level,message,created_at")
          .in("level", ["error", "warn"])
          .order("created_at", { ascending: false })
          .limit(80),
        db.from("reports").select("*").order("created_at", { ascending: false }).limit(80),
        db.from("profiles").select("id", { count: "exact", head: true }),
        db.from("tasks").select("id", { count: "exact", head: true }).gte("started_at", since),
        db
          .from("tasks")
          .select("id", { count: "exact", head: true })
          .gte("started_at", since)
          .eq("status", "failed"),
        db
          .from("usage_events")
          .select("id", { count: "exact", head: true })
          .gte("created_at", since),
      ]);
      return {
        profiles: profiles.data ?? [],
        subs: new Map((subs.data ?? []).map((s) => [s.user_id, s.plan_id])),
        admins: new Set((roles.data ?? []).map((r) => r.user_id)),
        plans: plans.data ?? [],
        settings: new Map((settings.data ?? []).map((s) => [s.key, s.value])),
        tasks: tasks.data ?? [],
        logs: logs.data ?? [],
        reports: reports.data ?? [],
        stats: {
          users: usersCount.count ?? 0,
          tasks: tasksCount.count ?? 0,
          failed: failedCount.count ?? 0,
          calls: usage.count ?? 0,
        },
      };
    },
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admin"] });
  if (!isAdmin)
    return (
      <EmptyState
        icon={ShieldOff}
        title="Accès réservé"
        text="Cet espace est réservé aux administrateurs de la plateforme."
      />
    );
  const emailOf = (id: string) => data?.profiles.find((p) => p.id === id)?.email ?? id.slice(0, 8);
  const features = (() => {
    const v = data?.settings.get("features");
    return (typeof v === "object" && v !== null && !Array.isArray(v) ? v : {}) as Record<
      string,
      unknown
    >;
  })();
  const billingOn = billingEnabled(data?.settings.get("billing"));
  const annValue = (() => {
    const v = data?.settings.get("announcement");
    return typeof v === "object" && v !== null && !Array.isArray(v) && typeof v["text"] === "string"
      ? v["text"]
      : "";
  })();
  const guard = (error: { message: string } | null, ok: string) => {
    if (error) toast.error(`Refusé : ${error.message}`);
    else toast.success(ok);
    refresh();
  };

  return (
    <>
      <PageHeader
        eyebrow="Plateforme"
        title="Administration"
        description="Les clés et secrets des membres ne sont accessibles à personne, administrateur compris."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Comptes", data?.stats.users],
          ["Tâches (7 j)", data?.stats.tasks],
          ["Échecs (7 j)", data?.stats.failed],
          ["Appels de modèles (7 j)", data?.stats.calls],
        ].map(([l, v]) => (
          <div key={String(l)} className="glass rounded-2xl p-4">
            <p className="text-xs text-muted-foreground">{l}</p>
            <p className="font-display mt-2 text-2xl font-bold tabular-nums">{v ?? "—"}</p>
          </div>
        ))}
      </div>
      <Tabs defaultValue="users">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="users">Utilisateurs</TabsTrigger>
          <TabsTrigger value="plans">Formules et limites</TabsTrigger>
          <TabsTrigger value="features">Paramètres globaux</TabsTrigger>
          <TabsTrigger value="tasks">Tâches et erreurs</TabsTrigger>
          <TabsTrigger value="reports">
            Signalements ({data?.reports.filter((r) => r.status === "open").length ?? 0})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="mt-4">
          <ul className="glass divide-y divide-border rounded-2xl">
            {(data?.profiles ?? []).map((p) => (
              <li
                key={p.id}
                className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-2 truncate text-sm">
                    {p.email}
                    {data?.admins.has(p.id) && (
                      <Pill tone="info">
                        <ShieldCheck className="size-3" /> Admin
                      </Pill>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">Inscrit {fmtDate(p.created_at)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={data?.subs.get(p.id) ?? "free"}
                    onValueChange={async (v) =>
                      guard(
                        (
                          await db
                            .from("subscriptions")
                            .update({
                              plan_id: v,
                              note: "Attribuée manuellement par un administrateur",
                              updated_at: new Date().toISOString(),
                            })
                            .eq("user_id", p.id)
                        ).error,
                        "Formule mise à jour.",
                      )
                    }
                  >
                    <SelectTrigger className="h-8 w-36" aria-label={`Formule de ${p.email}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(data?.plans ?? []).map((pl) => (
                        <SelectItem key={pl.id} value={pl.id}>
                          {pl.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {p.id !== user?.id &&
                    (data?.admins.has(p.id) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () =>
                          guard(
                            (
                              await db
                                .from("user_roles")
                                .delete()
                                .eq("user_id", p.id)
                                .eq("role", "admin")
                            ).error,
                            "Droits d'administration retirés.",
                          )
                        }
                      >
                        Retirer admin
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () =>
                          guard(
                            (await db.from("user_roles").insert({ user_id: p.id, role: "admin" }))
                              .error,
                            "Administrateur ajouté.",
                          )
                        }
                      >
                        Rendre admin
                      </Button>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        </TabsContent>

        <TabsContent value="plans" className="mt-4 space-y-4">
          <div className="glass rounded-2xl p-4">
            <label className="flex items-center gap-3 text-sm font-medium">
              <Switch
                aria-label="Formules et limites actives"
                checked={billingOn}
                onCheckedChange={async (v) => {
                  guard(
                    (
                      await db.from("platform_settings").upsert(
                        {
                          key: "billing",
                          value: { enabled: v },
                          updated_at: new Date().toISOString(),
                        },
                        { onConflict: "key" },
                      )
                    ).error,
                    v ? "Formules et limites réactivées." : "Formules et limites suspendues.",
                  );
                  void qc.invalidateQueries({ queryKey: ["billing"] });
                }}
              />
              Formules et limites actives
            </label>
            <p className="mt-2 text-xs text-muted-foreground">
              {billingOn
                ? "Les limites ci-dessous s'appliquent à chaque membre selon sa formule."
                : "Phase de tests : aucune formule ni limite n'est appliquée, et la page Abonnements est masquée pour les membres. Les valeurs ci-dessous sont conservées pour la réactivation."}
            </p>
          </div>
          <div className="glass overflow-x-auto rounded-2xl p-3">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2 font-medium">Formule</th>
                  {LIMIT_KEYS.map((k) => (
                    <th key={k} className="p-2 font-medium">
                      {k}
                    </th>
                  ))}
                  <th className="p-2 font-medium">Mention tarifaire</th>
                </tr>
              </thead>
              <tbody>
                {(data?.plans ?? []).map((pl) => {
                  const limits = (
                    typeof pl.limits === "object" && pl.limits !== null && !Array.isArray(pl.limits)
                      ? pl.limits
                      : {}
                  ) as Record<string, Json>;
                  return (
                    <tr key={pl.id} className="border-t border-border">
                      <td className="p-2 font-medium">{pl.name}</td>
                      {LIMIT_KEYS.map((k) => (
                        <td key={k} className="p-2">
                          <Input
                            aria-label={`${pl.name} ${k}`}
                            type="number"
                            className="h-8 w-20"
                            defaultValue={Number(limits[k] ?? 0)}
                            onBlur={async (e) => {
                              const n = Math.trunc(Number(e.target.value));
                              if (!Number.isFinite(n) || n === Number(limits[k])) return;
                              guard(
                                (
                                  await db
                                    .from("plans")
                                    .update({
                                      limits: { ...limits, [k]: n },
                                      updated_at: new Date().toISOString(),
                                    })
                                    .eq("id", pl.id)
                                ).error,
                                "Limite enregistrée.",
                              );
                            }}
                          />
                        </td>
                      ))}
                      <td className="p-2">
                        <Input
                          aria-label={`${pl.name} tarif`}
                          className="h-8 w-44"
                          defaultValue={pl.price_note}
                          onBlur={async (e) => {
                            if (e.target.value === pl.price_note) return;
                            guard(
                              (
                                await db
                                  .from("plans")
                                  .update({ price_note: e.target.value.slice(0, 80) })
                                  .eq("id", pl.id)
                              ).error,
                              "Mention enregistrée.",
                            );
                          }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-2 px-2 text-xs text-muted-foreground">
              -1 = illimité. Les limites agents, projets, connecteurs, tâches simultanées et durée
              de tâche sont appliquées immédiatement.
            </p>
          </div>
        </TabsContent>

        <TabsContent value="features" className="mt-4 grid gap-4 lg:grid-cols-2">
          <Section title="Fonctionnalités">
            <ul className="space-y-3">
              {Object.entries(FEATURES).map(([k, label]) => (
                <li key={k}>
                  <label className="flex items-center gap-3 text-sm">
                    <Switch
                      checked={features[k] !== false}
                      onCheckedChange={async (v) =>
                        guard(
                          (
                            await db
                              .from("platform_settings")
                              .update({
                                value: { ...features, [k]: v } as Json,
                                updated_at: new Date().toISOString(),
                              })
                              .eq("key", "features")
                          ).error,
                          "Réglage enregistré.",
                        )
                      }
                    />
                    {label}
                  </label>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              Le partage de connecteurs est appliqué dans l'interface. L'ouverture des inscriptions
              se règle dans les paramètres de connexion du backend.
            </p>
          </Section>
          <Section title="Annonce affichée à tous les membres">
            <form
              className="space-y-2"
              onSubmit={async (e) => {
                e.preventDefault();
                guard(
                  (
                    await db
                      .from("platform_settings")
                      .update({
                        value: { text: (announce ?? annValue).slice(0, 300) },
                        updated_at: new Date().toISOString(),
                      })
                      .eq("key", "announcement")
                  ).error,
                  "Annonce enregistrée.",
                );
                void qc.invalidateQueries({ queryKey: ["announcement"] });
              }}
            >
              <Input
                aria-label="Texte de l'annonce"
                placeholder="Laisser vide pour ne rien afficher"
                maxLength={300}
                value={announce ?? annValue}
                onChange={(e) => setAnnounce(e.target.value)}
              />
              <Button type="submit" variant="secondary">
                Enregistrer
              </Button>
            </form>
          </Section>
        </TabsContent>

        <TabsContent value="tasks" className="mt-4 grid gap-4 lg:grid-cols-2">
          <Section title="Dernières tâches">
            <ul className="space-y-1.5">
              {(data?.tasks ?? []).map((t) => (
                <li key={t.id} className="rounded-xl border border-border p-2.5 text-xs">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <span className="truncate">{emailOf(t.user_id)}</span>
                    <StatusPill status={t.status} />
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {fmtDate(t.started_at)}
                    {t.model_used ? ` · ${t.model_used}` : ""}
                  </p>
                  {t.error && <p className="mt-1 line-clamp-2 text-destructive">{t.error}</p>}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">
              Le contenu des conversations et des fichiers des membres n'est pas visible ici.
            </p>
          </Section>
          <Section title="Journal technique (erreurs et avertissements)">
            {data?.logs.length ? (
              <pre className="max-h-[32rem] overflow-auto rounded-xl bg-background/80 p-3 font-mono text-[11px] leading-relaxed">
                {data.logs.map((l) => (
                  <div
                    key={l.id}
                    className={l.level === "error" ? "text-destructive" : "text-warning"}
                  >
                    <span className="text-muted-foreground">{fmtDate(l.created_at)} </span>
                    {l.message}
                  </div>
                ))}
              </pre>
            ) : (
              <p className="text-sm text-muted-foreground">Aucune erreur récente.</p>
            )}
          </Section>
        </TabsContent>

        <TabsContent value="reports" className="mt-4">
          {!data?.reports.length ? (
            <p className="text-sm text-muted-foreground">Aucun signalement.</p>
          ) : (
            <ul className="space-y-2">
              {data.reports.map((r) => (
                <li
                  key={r.id}
                  className="glass grid gap-2 rounded-2xl p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{r.subject}</p>
                    <p className="text-xs text-muted-foreground">
                      {emailOf(r.user_id)} · {fmtDate(r.created_at)}
                    </p>
                    <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                      {r.message}
                    </p>
                  </div>
                  {r.status === "open" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () =>
                        guard(
                          (await db.from("reports").update({ status: "closed" }).eq("id", r.id))
                            .error,
                          "Signalement clos.",
                        )
                      }
                    >
                      Marquer comme traité
                    </Button>
                  ) : (
                    <Pill tone="ok">Traité</Pill>
                  )}
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>
    </>
  );
}
