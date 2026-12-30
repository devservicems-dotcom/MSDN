import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Activity as ActivityIcon } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { useAuth } from "@/hooks/use-auth";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, fmtDate, PageHeader, Pill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/activity")({
  head: () => ({
    meta: [
      { title: "Activité et journaux — MS AGENT STUDIO" },
      {
        name: "description",
        content:
          "Journal technique de vos tâches, consommation par modèle et actions sur votre compte.",
      },
      { property: "og:title", content: "Activité et journaux — MS AGENT STUDIO" },
      { property: "og:description", content: "Journaux et consommation." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ActivityPage,
});

const ACTIONS: Record<string, string> = {
  connection_created: "Connexion fournisseur ajoutée",
  connection_deleted: "Connexion fournisseur supprimée",
  connector_created: "Connecteur créé",
  agent_created: "Agent créé",
  agent_deleted: "Agent supprimé",
  zip_import: "Archive ZIP importée",
  zip_export: "Projet exporté en ZIP",
  settings_updated: "Paramètres modifiés",
  plan_request: "Demande de changement de formule",
};

function ActivityPage() {
  const { user } = useAuth();
  const uid = user?.id ?? "";
  const [level, setLevel] = useState("all");
  const { data: logs } = useQuery({
    queryKey: ["activity-logs", level, uid],
    refetchInterval: 15000,
    queryFn: async () => {
      let q = db
        .from("task_logs")
        .select("id,level,kind,message,created_at,task_id")
        .eq("user_id", uid)
        .order("created_at", { ascending: false })
        .limit(150);
      if (level !== "all") q = q.eq("level", level);
      return (await q).data ?? [];
    },
  });
  const { data: usage } = useQuery({
    queryKey: ["activity-usage", uid],
    queryFn: async () =>
      (
        await db
          .from("usage_events")
          .select("id,model,prompt_tokens,completion_tokens,est_cost_usd,created_at")
          .eq("user_id", uid)
          .order("created_at", { ascending: false })
          .limit(200)
      ).data ?? [],
  });
  const { data: audits } = useQuery({
    queryKey: ["activity-audit", uid],
    queryFn: async () =>
      (
        await db
          .from("audit_logs")
          .select("*")
          .eq("user_id", uid)
          .order("created_at", { ascending: false })
          .limit(100)
      ).data ?? [],
  });
  const byModel = new Map<
    string,
    { calls: number; tokens: number; cost: number; unknown: boolean }
  >();
  for (const u of usage ?? []) {
    const m = byModel.get(u.model) ?? { calls: 0, tokens: 0, cost: 0, unknown: false };
    m.calls++;
    m.tokens += u.prompt_tokens + u.completion_tokens;
    m.cost += Number(u.est_cost_usd ?? 0);
    if (u.est_cost_usd === null) m.unknown = true;
    byModel.set(u.model, m);
  }
  return (
    <>
      <PageHeader
        eyebrow="Suivi"
        title="Activité et journaux"
        description="Les journaux ne contiennent jamais vos clés : elles sont masquées avant tout enregistrement."
      />
      <Tabs defaultValue="logs">
        <TabsList>
          <TabsTrigger value="logs">Journal des tâches</TabsTrigger>
          <TabsTrigger value="usage">Consommation</TabsTrigger>
          <TabsTrigger value="audit">Actions du compte</TabsTrigger>
        </TabsList>
        <TabsContent value="logs" className="mt-4">
          <div className="mb-3 w-56">
            <Select value={level} onValueChange={setLevel}>
              <SelectTrigger aria-label="Niveau">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les niveaux</SelectItem>
                <SelectItem value="error">Erreurs</SelectItem>
                <SelectItem value="warn">Avertissements</SelectItem>
                <SelectItem value="info">Informations</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {!logs?.length ? (
            <EmptyState
              icon={ActivityIcon}
              title="Journal vide"
              text="Les appels d'outils, changements de modèle et erreurs de vos tâches s'affichent ici."
            />
          ) : (
            <ul className="glass divide-y divide-border rounded-2xl font-mono text-xs">
              {logs.map((l) => (
                <li key={l.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 px-4 py-2.5">
                  <span className="whitespace-nowrap text-muted-foreground">
                    {fmtDate(l.created_at)}
                  </span>
                  <span
                    className={`break-words ${l.level === "error" ? "text-destructive" : l.level === "warn" ? "text-warning" : ""}`}
                  >
                    {l.message}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="usage" className="mt-4">
          {!byModel.size ? (
            <EmptyState
              icon={ActivityIcon}
              title="Aucune consommation"
              text="Les jetons consommés par vos agents sont comptés ici, par modèle (200 derniers appels)."
            />
          ) : (
            <div className="glass overflow-x-auto rounded-2xl">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Modèle</th>
                    <th className="px-4 py-3 font-medium">Appels</th>
                    <th className="px-4 py-3 font-medium">Jetons</th>
                    <th className="px-4 py-3 font-medium">Coût estimé</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[...byModel.entries()].map(([m, v]) => (
                    <tr key={m}>
                      <td className="max-w-64 truncate px-4 py-2.5 font-mono text-xs">{m}</td>
                      <td className="px-4 py-2.5 tabular-nums">{v.calls}</td>
                      <td className="px-4 py-2.5 tabular-nums">
                        {v.tokens.toLocaleString("fr-FR")}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">
                        {v.unknown ? (
                          <Pill tone="warn">tarif non communiqué</Pill>
                        ) : (
                          `${v.cost.toFixed(4)} USD`
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Estimation à partir des jetons déclarés et des tarifs publiés par l'API du fournisseur.
            La facture réelle est celle de votre compte chez lui.
          </p>
        </TabsContent>
        <TabsContent value="audit" className="mt-4">
          {!audits?.length ? (
            <EmptyState
              icon={ActivityIcon}
              title="Aucune action enregistrée"
              text="Créations, suppressions, imports et exports sont consignés ici."
            />
          ) : (
            <ul className="glass divide-y divide-border rounded-2xl text-sm">
              {audits.map((a) => (
                <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-2.5">
                  <span className="truncate">{ACTIONS[a.action] ?? a.action}</span>
                  <span className="text-xs text-muted-foreground">{fmtDate(a.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>
    </>
  );
}
