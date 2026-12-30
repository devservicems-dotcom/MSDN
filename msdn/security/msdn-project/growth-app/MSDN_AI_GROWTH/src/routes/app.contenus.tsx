import { createFileRoute } from "@tanstack/react-router";
import { Copy, Loader2, Save, Sparkles } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { useRun } from "@/components/growth/hooks";
import { ChannelSelect } from "@/components/growth/pickers";
import { Empty, Field, PageHeader, Panel, RichText } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/app/contenus")({
  component: ContentPage,
});

const TYPES = [
  ["publication", "Publication professionnelle"],
  ["annonce", "Annonce"],
  ["bienvenue", "Message de bienvenue"],
  ["presentation", "Présentation de formation"],
  ["motivation", "Message de motivation"],
  ["conseil", "Conseil entrepreneurial"],
  ["educatif", "Publication éducative"],
  ["resume", "Résumé de formation"],
  ["quiz", "Quiz"],
  ["cta", "Appel à l’action"],
  ["lancement", "Message de lancement"],
  ["rappel", "Message de rappel"],
] as const;

function ContentPage() {
  const generate = useRun<{ type: string; topic: string; details: string; tone: string }, { text: string }>("content.generate");
  const save = useRun<object, { id: string }>("posts.save", "Enregistré dans les brouillons de publication.");
  const [type, setType] = useState<string>("publication");
  const [topic, setTopic] = useState("");
  const [details, setDetails] = useState("");
  const [tone, setTone] = useState("");
  const [channelId, setChannelId] = useState("");
  const [text, setText] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    generate.mutate({ type, topic, details, tone }, { onSuccess: (result) => setText(result.text) });
  }

  return (
    <>
      <PageHeader title="AI Content Generator" description="Des contenus structurés pour Telegram. Tu relis, tu ajustes, puis tu enregistres en brouillon." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Demande">
          <form onSubmit={submit} className="grid gap-4">
            <Field label="Type de contenu">
              <Select value={type} onValueChange={setType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPES.map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Sujet principal">
              <Textarea rows={3} required value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Exemple : lancement d’une formation Marketing digital au Niger." />
            </Field>
            <Field label="Ce que le contenu doit réellement inclure" hint="Ajoute les informations, points, étapes, prix confirmés, date, public visé, exemple ou appel à l’action que l’IA doit intégrer. Ne renseigne que des faits vérifiés.">
              <Textarea rows={7} maxLength={4000} value={details} onChange={(event) => setDetails(event.target.value)} placeholder="À inclure :
- Date de début et durée
- Compétences qui seront enseignées
- Public concerné
- Conditions d’inscription et lien
- Exemple concret ou programme…" />
            </Field>
            <Field label="Ton (facultatif)">
              <Input value={tone} onChange={(event) => setTone(event.target.value)} placeholder="Professionnel, chaleureux, direct…" />
            </Field>
            <Button type="submit" disabled={generate.isPending || topic.trim() === ""} className="h-11 bg-brand-gradient text-primary-foreground shadow-glow hover:opacity-95">
              {generate.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
              Générer
            </Button>
          </form>
        </Panel>
        <Panel title="Résultat">
          {text === "" ? (
            <Empty title="Le texte généré apparaîtra ici" />
          ) : (
            <div className="grid gap-4">
              <Textarea rows={12} value={text} onChange={(event) => setText(event.target.value)} />
              <div className="rounded-xl border border-border bg-muted/30 p-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Aperçu Telegram</p>
                <RichText text={text} />
              </div>
              <Field label="Chaîne">
                <ChannelSelect value={channelId} onChange={setChannelId} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={save.isPending}
                  onClick={() => save.mutate({ title: topic.slice(0, 80), text, channelId, kind: "text" })}
                >
                  <Save className="h-4 w-4" aria-hidden />
                  Enregistrer en brouillon
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    void navigator.clipboard.writeText(text).then(() => toast.success("Texte copié."));
                  }}
                >
                  <Copy className="h-4 w-4" aria-hidden />
                  Copier
                </Button>
              </div>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
