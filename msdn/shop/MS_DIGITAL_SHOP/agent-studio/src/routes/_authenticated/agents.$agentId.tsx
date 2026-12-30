import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { db } from "@/integrations/cloudflare/client";
import { AgentForm, agentToForm } from "@/components/app/agent-form";
import { PageHeader } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/agents/$agentId")({
  head: () => ({
    meta: [
      { title: "Modifier l'agent — MS AGENT STUDIO" },
      { name: "description", content: "Modifiez la configuration de votre agent." },
      { property: "og:title", content: "Modifier l'agent — MS AGENT STUDIO" },
      { property: "og:description", content: "Configuration d'un agent." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: EditAgent,
});

function EditAgent() {
  const { agentId } = Route.useParams();
  const { data, isLoading } = useQuery({
    queryKey: ["agent", agentId],
    queryFn: async () => {
      const [{ data: agent }, { data: sk }, { data: cn }] = await Promise.all([
        db.from("agents").select("*").eq("id", agentId).maybeSingle(),
        db.from("agent_skills").select("skill_id").eq("agent_id", agentId),
        db.from("agent_connectors").select("connector_id").eq("agent_id", agentId),
      ]);
      return agent
        ? agentToForm(
            agent,
            (sk ?? []).map((x) => x.skill_id),
            (cn ?? []).map((x) => x.connector_id),
          )
        : null;
    },
    gcTime: 0,
  });
  if (isLoading) return <div className="skeleton-shimmer h-64 rounded-2xl" />;
  if (!data)
    return (
      <p className="p-8 text-center text-muted-foreground">
        Agent introuvable.{" "}
        <Link to="/agents" className="text-electric underline">
          Retour
        </Link>
      </p>
    );
  return (
    <>
      <PageHeader eyebrow="Mes agents" title={`Modifier ${data.name}`} />
      <AgentForm agentId={agentId} initial={data} />
    </>
  );
}
