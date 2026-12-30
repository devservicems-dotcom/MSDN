import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Archive,
  ArchiveRestore,
  Bot,
  Copy,
  Download,
  MessagesSquare,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { audit, downloadBlob, startConversation } from "@/lib/client-actions";
import type { Row } from "@/lib/db-types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, errMsg, PageHeader, Pill, SkeletonCards } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/agents/")({
  head: () => ({
    meta: [
      { title: "Mes agents — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Créez, modifiez, dupliquez, archivez et exportez vos agents IA.",
      },
      { property: "og:title", content: "Mes agents — MS AGENT STUDIO" },
      { property: "og:description", content: "Vos agents IA polyvalents." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Agents,
});

type Agent = Row<"agents">;

function Agents() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState("active");
  const [toDelete, setToDelete] = useState<Agent | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["agents"],
    queryFn: async () => {
      const [{ data: agents }, { data: models }, { data: sk }, { data: cn }] = await Promise.all([
        db.from("agents").select("*").order("updated_at", { ascending: false }),
        db.from("provider_models").select("id,model_id").limit(1000),
        db.from("agent_skills").select("agent_id,skill_id"),
        db.from("agent_connectors").select("agent_id,connector_id"),
      ]);
      return {
        agents: agents ?? [],
        models: new Map((models ?? []).map((m) => [m.id, m.model_id])),
        sk: sk ?? [],
        cn: cn ?? [],
      };
    },
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["agents"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const list = (data?.agents ?? []).filter((a) => (tab === "archived" ? a.archived : !a.archived));

  async function chat(a: Agent) {
    try {
      const id = await startConversation(a);
      void navigate({ to: "/chat/$conversationId", params: { conversationId: id } });
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  async function duplicate(a: Agent) {
    try {
      const { id: _id, created_at: _c, updated_at: _u, user_id: _uid, ...rest } = a;
      const { data: copy, error } = await db
        .from("agents")
        .insert({ ...rest, name: `${a.name} (copie)`.slice(0, 60), memory: "", project_id: null })
        .select("id")
        .single();
      if (error) throw error;
      const sk = (data?.sk ?? []).filter((x) => x.agent_id === a.id);
      const cn = (data?.cn ?? []).filter((x) => x.agent_id === a.id);
      if (sk.length)
        await db
          .from("agent_skills")
          .insert(sk.map((x) => ({ agent_id: copy.id, skill_id: x.skill_id })));
      if (cn.length)
        await db
          .from("agent_connectors")
          .insert(cn.map((x) => ({ agent_id: copy.id, connector_id: x.connector_id })));
      toast.success("Agent dupliqué.");
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  async function exportAgent(a: Agent) {
    const [{ data: skills }, { data: connectors }] = await Promise.all([
      db.from("agent_skills").select("skills(slug,name,is_builtin)").eq("agent_id", a.id),
      db.from("agent_connectors").select("connectors(name,type,base_url)").eq("agent_id", a.id),
    ]);
    // Export de configuration : aucun secret, aucune clé, aucun identifiant interne de connexion.
    const out = {
      format: "ms-agent-studio/agent@1",
      name: a.name,
      avatar: a.avatar,
      description: a.description,
      role: a.role,
      instructions: a.instructions,
      language: a.language,
      style: a.style,
      routing_strategy: a.routing_strategy,
      primary_model: a.primary_model_id ? (data?.models.get(a.primary_model_id) ?? null) : null,
      fallback_models: a.fallback_model_ids.map((id) => data?.models.get(id)).filter(Boolean),
      tools: a.tools,
      memory_enabled: a.memory_enabled,
      permissions: a.permissions,
      cost_limit_usd: a.cost_limit_usd,
      skills: (skills ?? []).map((s) => s.skills).filter(Boolean),
      connectors: (connectors ?? []).map((c) => c.connectors).filter(Boolean),
    };
    downloadBlob(
      `${a.name.replace(/[^\w.-]+/g, "-")}.agent.json`,
      new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }),
    );
    toast.success("Configuration exportée (sans secrets).");
  }

  return (
    <>
      <PageHeader
        eyebrow="Travail"
        title="Mes agents"
        description="Chaque agent combine ses propres instructions, modèles, Skills, outils et connecteurs."
        actions={
          <Button asChild className="bg-brand tap border-0 text-primary-foreground shadow-glow">
            <Link to="/agents/new">
              <Plus /> Créer un agent
            </Link>
          </Button>
        }
      />
      <Tabs value={tab} onValueChange={setTab} className="mb-4">
        <TabsList>
          <TabsTrigger value="active">Actifs</TabsTrigger>
          <TabsTrigger value="archived">Archivés</TabsTrigger>
        </TabsList>
      </Tabs>
      {isLoading ? (
        <SkeletonCards />
      ) : !list.length ? (
        <EmptyState
          icon={Bot}
          title={tab === "archived" ? "Aucun agent archivé" : "Aucun agent pour l'instant"}
          text={
            tab === "archived"
              ? "Les agents archivés restent ici avec leur historique."
              : "Créez votre premier agent. Vous pouvez le faire avant ou après avoir connecté un fournisseur."
          }
          action={
            tab === "active" ? (
              <Button asChild variant="outline">
                <Link to="/agents/new">
                  <Plus /> Créer un agent
                </Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((a, i) => {
            const modelName = a.primary_model_id ? data?.models.get(a.primary_model_id) : null;
            return (
              <li
                key={a.id}
                className="glass card-interactive animate-rise flex flex-col rounded-2xl p-4"
                style={{ animationDelay: `${i * 50}ms` }}
              >
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
                  <span
                    className="grid size-12 place-items-center rounded-2xl bg-primary/20 text-2xl"
                    aria-hidden
                  >
                    {a.avatar}
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold">{a.name}</h2>
                    <p className="truncate text-xs text-muted-foreground">
                      {a.role || "Agent polyvalent"}
                    </p>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={`Actions pour ${a.name}`}>
                        <MoreVertical />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild>
                        <Link to="/agents/$agentId" params={{ agentId: a.id }}>
                          <Pencil /> Modifier
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void duplicate(a)}>
                        <Copy /> Dupliquer
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void exportAgent(a)}>
                        <Download /> Exporter la configuration
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={async () => {
                          await db.from("agents").update({ archived: !a.archived }).eq("id", a.id);
                          refresh();
                          toast.success(a.archived ? "Agent restauré." : "Agent archivé.");
                        }}
                      >
                        {a.archived ? (
                          <>
                            <ArchiveRestore /> Restaurer
                          </>
                        ) : (
                          <>
                            <Archive /> Archiver
                          </>
                        )}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive"
                        onSelect={() => setToDelete(a)}
                      >
                        <Trash2 /> Supprimer
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <p className="mt-3 line-clamp-2 flex-1 text-sm text-muted-foreground">
                  {a.description || "Sans description."}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {modelName ? (
                    <Pill tone="info" className="max-w-full">
                      <span className="truncate">{modelName}</span>
                    </Pill>
                  ) : a.routing_strategy === "auto" ? (
                    <Pill tone="info">Routage automatique</Pill>
                  ) : (
                    <Pill tone="warn">Aucun modèle</Pill>
                  )}
                  <Pill>{(data?.sk ?? []).filter((x) => x.agent_id === a.id).length} Skill(s)</Pill>
                  <Pill>{a.tools.length} outil(s)</Pill>
                  <Pill>
                    {(data?.cn ?? []).filter((x) => x.agent_id === a.id).length} connecteur(s)
                  </Pill>
                </div>
                {!a.archived && (
                  <Button className="tap mt-4" variant="secondary" onClick={() => void chat(a)}>
                    <MessagesSquare /> Ouvrir le chat
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer « {toDelete?.name} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              L'agent, ses conversations et ses tâches seront définitivement supprimés. Les fichiers
              du projet associé sont conservés. Pour garder l'historique, archivez-le plutôt.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground"
              onClick={async () => {
                if (!toDelete) return;
                const { error } = await db.from("agents").delete().eq("id", toDelete.id);
                if (error) toast.error(error.message);
                else {
                  toast.success("Agent supprimé.");
                  void audit("agent_deleted", toDelete.id);
                }
                refresh();
              }}
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
