import { createFileRoute } from "@tanstack/react-router";
import { CalendarClock, Loader2, Pause, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";

import { useAction, useRun } from "@/components/growth/hooks";
import { ChannelSelect } from "@/components/growth/pickers";
import { Empty, Field, Loading, PageHeader, Panel, Pill, formatDate, toLocalInput } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { AutomationPlan, AutomationPlanFrequency } from "@/lib/growth/types";

export const Route = createFileRoute("/app/planificateur")({ component: PlannerPage });

const FREQUENCIES: Record<AutomationPlanFrequency, string> = {
  every_4_hours: "Toutes les 4 heures",
  every_8_hours: "Toutes les 8 heures",
  every_12_hours: "Toutes les 12 heures",
  daily: "Chaque jour",
  twice_weekly: "Deux fois par semaine",
  weekly: "Chaque semaine",
};
const STATUS: Record<AutomationPlan["status"], { label: string; tone: "muted" | "good" | "bad" | "info" }> = {
  ACTIVE: { label: "Actif", tone: "good" },
  RUNNING: { label: "En cours", tone: "info" },
  PAUSED: { label: "Suspendu", tone: "muted" },
  ERROR: { label: "À vérifier", tone: "bad" },
};

function PlannerPage() {
  const plans = useAction<Array<AutomationPlan>>("plans.list", {}, { refetchInterval: 30_000 });
  const create = useRun<{ title: string; brief: string; channelId: string; frequency: AutomationPlanFrequency; nextRunAt: number; autoPublish: boolean }, { id: string }>("plans.create", "Plan activé. La première exécution sera programmée dans file D1/Cron Cloudflare.");
  const status = useRun<{ id: string; status: "ACTIVE" | "PAUSED" }>("plans.setStatus");
  const remove = useRun<{ id: string }>("plans.delete", "Plan supprimé.");
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [channelId, setChannelId] = useState("");
  const [frequency, setFrequency] = useState<AutomationPlanFrequency>("daily");
  const [nextRunAt, setNextRunAt] = useState(() => toLocalInput(Date.now() + 10 * 60_000));
  const [authorized, setAuthorized] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!authorized) return;
    const timestamp = new Date(nextRunAt).getTime();
    if (!Number.isFinite(timestamp)) return;
    if (!window.confirm("Confirmer l’autorisation : l’IA créera et publiera automatiquement des messages sur la chaîne Telegram choisie, selon cette fréquence, sans validation à chaque envoi ?")) return;
    create.mutate({ title, brief, channelId, frequency, nextRunAt: timestamp, autoPublish: true }, {
      onSuccess: () => {
        setTitle(""); setBrief(""); setAuthorized(false);
        setNextRunAt(toLocalInput(Date.now() + 10 * 60_000));
      },
    });
  }

  return (
    <>
      <PageHeader title="Planificateur IA" description="Prépare des instructions une seule fois. file D1/Cron Cloudflare réveille l’IA en arrière-plan, crée un contenu et le publie sur Telegram à la fréquence choisie." />
      <div className="grid gap-5 lg:grid-cols-[0.95fr_1.05fr]">
        <Panel title="Créer une automatisation">
          <form className="grid gap-4" onSubmit={submit}>
            <Field label="Nom du plan">
              <Input required maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Conseils quotidiens MSDN" />
            </Field>
            <Field label="Consignes pour l’IA" hint="Décris le sujet, le public, le ton, les idées récurrentes et l’action que tu souhaites proposer. L’IA ne doit pas inventer de faits.">
              <Textarea required minLength={20} maxLength={1800} rows={6} value={brief} onChange={(event) => setBrief(event.target.value)} placeholder="Prépare des conseils pratiques sur l’entrepreneuriat numérique au Niger : une idée utile, une méthode détaillée, un exemple et une petite action à essayer…" />
            </Field>
            <Field label="Chaîne Telegram">
              <ChannelSelect value={channelId} onChange={setChannelId} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Fréquence">
                <Select value={frequency} onValueChange={(value) => setFrequency(value as AutomationPlanFrequency)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(FREQUENCIES).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Première publication">
                <Input required type="datetime-local" value={nextRunAt} onChange={(event) => setNextRunAt(event.target.value)} />
              </Field>
            </div>
            <label className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--primary)]" checked={authorized} onChange={(event) => setAuthorized(event.target.checked)} />
              <span>J’autorise la création et la publication automatiques sur cette chaîne, sans approbation individuelle de chaque message. Je peux suspendre le plan à tout moment.</span>
            </label>
            <Button type="submit" disabled={create.isPending || !authorized || !title.trim() || brief.trim().length < 20 || !channelId} className="bg-brand-gradient text-primary-foreground">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              Créer et activer le plan
            </Button>
          </form>
          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">L’automatisation fonctionne sans navigateur après activation de file D1/Cron Cloudflare, configuration des secrets et confirmation d’une première tâche dans Paramètres. Elle dépend aussi de Realtime Database, d’un fournisseur IA actif et d’un bot administrateur de la chaîne. Publication automatique sur Telegram uniquement.</p>
        </Panel>

        <Panel title="Mes plans actifs" action={<Button size="icon" variant="ghost" aria-label="Actualiser" onClick={() => void plans.refetch()}><RefreshCw className="h-4 w-4" aria-hidden /></Button>}>
          {plans.isLoading ? <Loading label="Chargement des plans…" /> : null}
          {plans.error ? <p className="rounded-xl bg-destructive/10 p-3 text-sm text-foreground">{plans.error.message}</p> : null}
          {(plans.data ?? []).length === 0 && !plans.isLoading ? <Empty title="Aucun plan enregistré" hint="Crée un plan pour confier à l’IA une publication récurrente sur Telegram." /> : null}
          <ul className="space-y-3">
            {(plans.data ?? []).map((plan) => {
              const meta = STATUS[plan.status];
              return (
                <li key={plan.id} className="rounded-xl border border-border bg-muted/30 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{plan.title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{FREQUENCIES[plan.frequency]} · prochaine exécution : {formatDate(plan.nextRunAt)}</p>
                    </div>
                    <Pill tone={meta.tone}>{meta.label}</Pill>
                  </div>
                  {plan.lastRunAt ? <p className="mt-2 text-xs text-muted-foreground">Dernière exécution : {formatDate(plan.lastRunAt)}</p> : null}
                  {plan.lastError ? <p className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-foreground">Dernière erreur : {plan.lastError}</p> : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {plan.status !== "RUNNING" ? <Button size="sm" variant="secondary" disabled={status.isPending} onClick={() => status.mutate({ id: plan.id, status: plan.status === "ACTIVE" ? "PAUSED" : "ACTIVE" })}>{plan.status === "ACTIVE" ? <Pause className="h-3.5 w-3.5" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}{plan.status === "ACTIVE" ? "Suspendre" : "Reprendre"}</Button> : null}
                    <Button size="sm" variant="ghost" className="text-destructive" disabled={remove.isPending || plan.status === "RUNNING"} onClick={() => { if (window.confirm(`Supprimer le plan « ${plan.title} » ?`)) remove.mutate({ id: plan.id }); }}><Trash2 className="h-3.5 w-3.5" aria-hidden />Supprimer</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>
    </>
  );
}
