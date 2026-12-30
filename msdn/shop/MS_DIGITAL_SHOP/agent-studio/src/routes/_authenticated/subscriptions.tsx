import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Info } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { audit } from "@/lib/client-actions";
import { useAuth } from "@/hooks/use-auth";
import { useBillingEnabled } from "@/hooks/use-billing";
import { Button } from "@/components/ui/button";
import { PageHeader, Pill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/subscriptions")({
  head: () => ({
    meta: [
      { title: "Abonnements — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Formules Free, Starter, Plus, Pro et Enterprise et leurs limites.",
      },
      { property: "og:title", content: "Abonnements — MS AGENT STUDIO" },
      { property: "og:description", content: "Formules et limites." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Subscriptions,
});

const LABELS: [string, string, (n: number) => string][] = [
  ["agents", "Agents", (n) => `${n}`],
  ["projects", "Projets", (n) => `${n}`],
  ["connectors", "Connecteurs", (n) => `${n}`],
  ["storage_mb", "Stockage (indicatif)", (n) => (n >= 1024 ? `${n / 1024} Go` : `${n} Mo`)],
  ["concurrent_tasks", "Tâches simultanées", (n) => `${n}`],
  ["task_minutes", "Durée max. d'une tâche", (n) => `${n} min`],
];

function Subscriptions() {
  const { user } = useAuth();
  const billing = useBillingEnabled();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["plans", user?.id],
    queryFn: async () => {
      const [{ data: plans }, { data: sub }, { data: pending }] = await Promise.all([
        db.from("plans").select("*").order("sort"),
        db
          .from("subscriptions")
          .select("plan_id,status,note")
          .eq("user_id", user?.id ?? "")
          .maybeSingle(),
        db
          .from("reports")
          .select("id,subject")
          .eq("user_id", user?.id ?? "")
          .eq("status", "open")
          .like("subject", "Formule :%"),
      ]);
      return { plans: plans ?? [], current: sub?.plan_id ?? "free", pending: pending ?? [] };
    },
  });
  async function request(planId: string, name: string) {
    const { error } = await db.from("reports").insert({
      subject: `Formule : ${name}`,
      message: `Demande de passage à la formule ${name} (${planId}).`,
    });
    if (error) return void toast.error(error.message);
    void audit("plan_request", planId);
    toast.success("Demande envoyée à l'administrateur. Aucun paiement n'a été effectué.");
    void qc.invalidateQueries({ queryKey: ["plans"] });
  }
  if (billing === false) {
    return (
      <>
        <PageHeader
          eyebrow="Suivi"
          title="Abonnements"
          description="Aucun abonnement n'est en place pour le moment."
        />
        <div
          className="flex gap-3 rounded-2xl border border-electric/25 bg-electric/5 p-4 text-sm"
          data-testid="billing-off"
        >
          <Info className="mt-0.5 size-4 shrink-0 text-electric" />
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">
              Phase de tests : aucune formule, aucune limite.
            </span>{" "}
            Vous pouvez créer autant d'agents, de projets et de connecteurs que nécessaire, et
            lancer des tâches sans limite de nombre ni de durée. Les quotas et la facturation de vos
            fournisseurs IA restent ceux de vos propres comptes.
          </p>
        </div>
      </>
    );
  }
  return (
    <>
      <PageHeader
        eyebrow="Suivi"
        title="Abonnements"
        description="Les formules fixent les limites de MS AGENT STUDIO. Elles sont indépendantes des quotas et de la facturation de vos fournisseurs IA, qui restent ceux de vos propres comptes."
      />
      <div className="mb-5 flex gap-3 rounded-2xl border border-electric/25 bg-electric/5 p-4 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-electric" />
        <p className="text-muted-foreground">
          <span className="font-medium text-foreground">Paiement en ligne : non disponible.</span>{" "}
          Aucun moyen de paiement n'est branché et aucun prélèvement automatique n'existe. Un
          changement de formule est une demande, activée manuellement par l'administrateur. Les
          tarifs ne sont pas encore définis.
        </p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {(data?.plans ?? []).map((p, i) => {
          const limits = (
            typeof p.limits === "object" && p.limits !== null && !Array.isArray(p.limits)
              ? p.limits
              : {}
          ) as Record<string, unknown>;
          const isCurrent = p.id === data?.current;
          const asked = data?.pending.some((r) => r.subject === `Formule : ${p.name}`);
          return (
            <li
              key={p.id}
              className={`glass animate-rise flex flex-col rounded-2xl p-4 ${isCurrent ? "shadow-glow ring-1 ring-electric/60" : ""}`}
              style={{ animationDelay: `${i * 50}ms` }}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold">{p.name}</h2>
                {isCurrent && <Pill tone="ok">Actuelle</Pill>}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{p.price_note}</p>
              <ul className="mt-4 flex-1 space-y-2 text-sm">
                {LABELS.map(([k, label, fmt]) => {
                  const n = Number(limits[k]);
                  return (
                    <li key={k} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
                      <Check className="mt-0.5 size-3.5 text-electric" />
                      <span>
                        <span className="text-muted-foreground">{label} : </span>
                        {Number.isFinite(n) ? (n < 0 ? "illimité" : fmt(n)) : "—"}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {!isCurrent && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-4"
                  disabled={asked}
                  onClick={() => void request(p.id, p.name)}
                >
                  {asked ? "Demande en attente" : "Demander cette formule"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-muted-foreground">
        Limites appliquées par la plateforme : nombre d'agents, de projets et de connecteurs, tâches
        simultanées et durée d'une tâche. La limite de stockage est indicative et n'est pas encore
        contrôlée automatiquement.
      </p>
    </>
  );
}
