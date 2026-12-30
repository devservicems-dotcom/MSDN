import { createFileRoute } from "@tanstack/react-router";
import { ChevronDown, Loader2, Megaphone, Pause, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";

import { useAction, useRun } from "@/components/growth/hooks";
import { ChannelSelect } from "@/components/growth/pickers";
import { Empty, ErrorNote, Field, Loading, PageHeader, Panel, Pill, RichText, formatDate } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Campaign } from "@/lib/growth/types";

export const Route = createFileRoute("/app/marketing")({
  component: MarketingPage,
});

function MarketingPage() {
  const campaigns = useAction<Array<Campaign>>("campaigns.list");
  const create = useRun<{ name: string; goal: string; audience: string; channelId: string }, { id: string }>("campaigns.create", "Campagne préparée.");
  const setStatus = useRun<{ id: string; status: Campaign["status"] }>("campaigns.setStatus");
  const remove = useRun<{ id: string }>("campaigns.delete", "Campagne supprimée.");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [audience, setAudience] = useState("");
  const [channelId, setChannelId] = useState("");
  const [open, setOpen] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate(
      { name, goal, audience, channelId },
      {
        onSuccess: (result) => {
          setName("");
          setGoal("");
          setAudience("");
          setOpen(result.id);
        },
      },
    );
  }

  return (
    <>
      <PageHeader title="Telegram Marketing Engine" description="Promotion organique uniquement : pas de messages privés non sollicités, pas d’ajout forcé, pas de spam." />
      <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <Panel title="Nouvelle campagne">
          <form onSubmit={submit} className="grid gap-4">
            <Field label="Nom de la campagne">
              <Input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Lancement formation Marketing digital" />
            </Field>
            <Field label="Objectif">
              <Textarea required rows={3} value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="Faire connaître la chaîne et obtenir des inscriptions." />
            </Field>
            <Field label="Public visé (facultatif)">
              <Input value={audience} onChange={(event) => setAudience(event.target.value)} placeholder="Jeunes entrepreneurs d’Afrique francophone" />
            </Field>
            <Field label="Chaîne concernée">
              <ChannelSelect value={channelId} onChange={setChannelId} />
            </Field>
            <Button type="submit" disabled={create.isPending} className="h-11 bg-brand-gradient text-primary-foreground shadow-glow hover:opacity-95">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Megaphone className="h-4 w-4" aria-hidden />}
              Préparer la campagne avec l’IA
            </Button>
            <p className="text-xs text-muted-foreground">Les liens d’invitation se créent depuis la page Telegram, sur chaque chaîne.</p>
          </form>
        </Panel>

        <Panel title="Campagnes">
          {campaigns.isLoading ? <Loading /> : null}
          {campaigns.error ? <ErrorNote error={campaigns.error} /> : null}
          {campaigns.data && campaigns.data.length === 0 ? <Empty title="Aucune campagne" hint="Prépare ta première campagne de promotion." /> : null}
          <ul className="space-y-3">
            {(campaigns.data ?? []).map((campaign) => (
              <li key={campaign.id} className="rounded-xl border border-border bg-muted/30">
                <button type="button" onClick={() => setOpen(open === campaign.id ? "" : campaign.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 p-3 text-left">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-foreground">{campaign.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{formatDate(campaign.createdAt)}</span>
                  </span>
                  <Pill tone={campaign.status === "active" ? "good" : "muted"}>{campaign.status === "active" ? "Active" : campaign.status === "paused" ? "Suspendue" : "Terminée"}</Pill>
                  <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open === campaign.id ? "rotate-180" : ""}`} aria-hidden />
                </button>
                {open === campaign.id ? (
                  <div className="border-t border-border p-3">
                    <RichText text={campaign.strategy} />
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: campaign.id, status: campaign.status === "active" ? "paused" : "active" })}>
                        {campaign.status === "active" ? <Pause className="h-3.5 w-3.5" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
                        {campaign.status === "active" ? "Suspendre" : "Reprendre"}
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive" disabled={remove.isPending} onClick={() => remove.mutate({ id: campaign.id })}>
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        Supprimer
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
