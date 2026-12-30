import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bot, MessagesSquare, Plus } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { startConversation } from "@/lib/client-actions";
import { Button } from "@/components/ui/button";
import { EmptyState, errMsg, fmtDate, PageHeader, Section } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/chat/")({
  head: () => ({
    meta: [
      { title: "Chat et tâches — MS AGENT STUDIO" },
      { name: "description", content: "Ouvrez le chat d'un agent et confiez-lui une mission." },
      { property: "og:title", content: "Chat et tâches — MS AGENT STUDIO" },
      { property: "og:description", content: "Chat de vos agents." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ChatHome,
});

function ChatHome() {
  const navigate = useNavigate();
  const { data, isLoading } = useQuery({
    queryKey: ["chat-home"],
    queryFn: async () => {
      const [{ data: agents }, { data: convs }] = await Promise.all([
        db
          .from("agents")
          .select("id,name,avatar,role,project_id")
          .eq("archived", false)
          .order("updated_at", { ascending: false }),
        db
          .from("conversations")
          .select("id,title,updated_at,agent_id")
          .order("updated_at", { ascending: false })
          .limit(12),
      ]);
      return { agents: agents ?? [], convs: convs ?? [] };
    },
  });
  const agentOf = (id: string) => data?.agents.find((a) => a.id === id);
  return (
    <>
      <PageHeader
        eyebrow="Travail"
        title="Chat et tâches"
        description="Choisissez un agent pour démarrer une nouvelle conversation, ou reprenez une conversation récente."
      />
      {isLoading ? (
        <div className="skeleton-shimmer h-40 rounded-2xl" />
      ) : !data?.agents.length ? (
        <EmptyState
          icon={Bot}
          title="Aucun agent"
          text="Créez d'abord un agent pour ouvrir son chat."
          action={
            <Button asChild className="bg-brand border-0 text-primary-foreground">
              <Link to="/agents/new">
                <Plus /> Créer un agent
              </Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title="Nouvelle conversation">
            <ul className="space-y-2">
              {data.agents.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    className="tap grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border bg-surface/60 p-3 text-left hover:border-electric/40"
                    onClick={async () => {
                      try {
                        const id = await startConversation(a);
                        void navigate({
                          to: "/chat/$conversationId",
                          params: { conversationId: id },
                        });
                      } catch (e) {
                        toast.error(errMsg(e));
                      }
                    }}
                  >
                    <span
                      className="grid size-10 place-items-center rounded-xl bg-primary/20 text-xl"
                      aria-hidden
                    >
                      {a.avatar}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{a.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {a.role || "Agent polyvalent"}
                      </span>
                    </span>
                    <Plus className="size-4 text-electric" />
                  </button>
                </li>
              ))}
            </ul>
          </Section>
          <Section title="Conversations récentes">
            {data.convs.length ? (
              <ul className="space-y-2">
                {data.convs.map((c) => (
                  <li key={c.id}>
                    <Link
                      to="/chat/$conversationId"
                      params={{ conversationId: c.id }}
                      className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border border-border bg-surface/60 p-3 hover:border-electric/40"
                    >
                      <MessagesSquare className="size-4 text-electric" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm">{c.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {agentOf(c.agent_id)?.name ?? "Agent"} · {fmtDate(c.updated_at)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Aucune conversation pour l'instant.</p>
            )}
          </Section>
        </div>
      )}
    </>
  );
}
