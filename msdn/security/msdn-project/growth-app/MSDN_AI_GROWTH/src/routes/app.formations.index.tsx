import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { GraduationCap, Layers, Loader2, Plus, Sparkles } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { useAction } from "@/components/growth/hooks";
import { AssetPicker, ChannelSelect } from "@/components/growth/pickers";
import { Empty, ErrorNote, Field, Loading, PageHeader, Panel, Pill, formatDate } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/growth/client";
import { FREQUENCY_LABELS } from "@/lib/growth/types";
import type { Course, Frequency } from "@/lib/growth/types";

export const Route = createFileRoute("/app/formations/")({
  component: CoursesPage,
});

const STATUS_TEXT: Record<Course["status"], string> = {
  draft: "Brouillon",
  outlined: "Programme prêt",
  generated: "Leçons rédigées",
  scheduled: "Diffusion programmée",
};

const BLANK = { title: "", subject: "", description: "", objective: "", audience: "", ideas: "" };

function CoursesPage() {
  const courses = useAction<Array<Course>>("courses.list");
  const client = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState(BLANK);
  const [level, setLevel] = useState<Course["level"]>("débutant");
  const [language, setLanguage] = useState("Français");
  const [channelId, setChannelId] = useState("");
  const [modulesCount, setModulesCount] = useState(5);
  const [frequency, setFrequency] = useState<Frequency>("daily");
  const [assetIds, setAssetIds] = useState<Array<string>>([]);
  const [busy, setBusy] = useState(false);
  const [batch, setBatch] = useState(["", "", "", ""]);
  const [progress, setProgress] = useState("");

  const shared = () => ({ level, language, channelId, modulesCount, frequency, assetIds });

  async function createOne(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    let createdId = "";
    try {
      const { id } = await api<{ id: string }>("courses.create", { ...form, ...shared() });
      createdId = id;
      setProgress("L’IA construit le programme…");
      await api("courses.outline", { id });
      toast.success("Formation créée et programme généré.");
      setForm(BLANK);
      await client.invalidateQueries({ queryKey: ["growth"] });
      void navigate({ to: "/app/formations/$id", params: { id } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Création impossible.");
      await client.invalidateQueries({ queryKey: ["growth"] });
      if (createdId) {
        toast.info("La formation est sauvegardée en brouillon. Tu pourras reprendre le programme depuis sa page.");
        void navigate({ to: "/app/formations/$id", params: { id: createdId } });
      }
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  async function createBatch(event: FormEvent) {
    event.preventDefault();
    const titles = batch.map((title) => title.trim()).filter((title) => title !== "");
    if (busy || titles.length === 0) return;
    setBusy(true);
    let done = 0;
    let incompleteId = "";
    try {
      for (const title of titles) {
        setProgress(`Formation ${done + 1} sur ${titles.length} : « ${title} »…`);
        const { id } = await api<{ id: string }>("courses.create", { title, subject: title, ...shared() });
        incompleteId = id;
        await api("courses.outline", { id });
        incompleteId = "";
        done += 1;
      }
      toast.success(`${done} formation${done > 1 ? "s" : ""} créée${done > 1 ? "s" : ""} avec leur programme.`);
      setBatch(["", "", "", ""]);
    } catch (error) {
      toast.error(`${done} formation(s) terminée(s). ${error instanceof Error ? error.message : "La suite a échoué."}`);
      if (incompleteId) toast.info("La dernière formation est sauvegardée. Tu peux reprendre sa génération.");
    } finally {
      await client.invalidateQueries({ queryKey: ["growth"] });
      if (incompleteId) void navigate({ to: "/app/formations/$id", params: { id: incompleteId } });
      setBusy(false);
      setProgress("");
    }
  }

  const options = (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Niveau">
        <Select value={level} onValueChange={(value) => setLevel(value as Course["level"])}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="débutant">Débutant</SelectItem>
            <SelectItem value="intermédiaire">Intermédiaire</SelectItem>
            <SelectItem value="avancé">Avancé</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="Langue">
        <Input value={language} onChange={(event) => setLanguage(event.target.value)} />
      </Field>
      <Field label="Nombre de modules">
        <Input type="number" min={2} max={12} value={modulesCount} onChange={(event) => setModulesCount(Number(event.target.value) || 5)} />
      </Field>
      <Field label="Fréquence de publication">
        <Select value={frequency} onValueChange={(value) => setFrequency(value as Frequency)}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(FREQUENCY_LABELS) as Array<Frequency>).map((key) => (
              <SelectItem key={key} value={key}>
                {FREQUENCY_LABELS[key]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <Field label="Chaîne Telegram de destination">
          <ChannelSelect value={channelId} onChange={setChannelId} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <p className="mb-1.5 text-sm font-medium text-foreground">Documents à analyser (facultatif)</p>
        <AssetPicker value={assetIds} onChange={setAssetIds} categories={["pdf", "zip", "docx", "txt"]} />
        <p className="mt-1.5 text-xs text-muted-foreground">L’IA s’appuie sur ces documents et n’invente rien qui n’y figure pas. La date et l’heure de début se choisissent au moment de programmer.</p>
      </div>
    </div>
  );

  return (
    <>
      <PageHeader title="Formations" description="Crée un guide pédagogique détaillé : l’IA propose les idées, organise les modules et explique chaque étape. Aucun quiz automatique." />
      <div className="grid gap-5 lg:grid-cols-[1.05fr_1fr]">
        <Panel title="AI Training Creator">
          <Tabs defaultValue="one">
            <TabsList className="mb-4 grid w-full grid-cols-2">
              <TabsTrigger value="one">Une formation</TabsTrigger>
              <TabsTrigger value="batch">4 formations d’un coup</TabsTrigger>
            </TabsList>
            <TabsContent value="one">
              <form onSubmit={(event) => void createOne(event)} className="grid gap-4">
                <Field label="Nom de la formation">
                  <Input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Marketing digital pour entrepreneurs" />
                </Field>
                <Field label="Sujet">
                  <Input value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} />
                </Field>
                <Field label="Description">
                  <Textarea rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
                </Field>
                <Field label="Idées à intégrer dans le guide" hint="Ajoute des exemples, projets, outils ou idées pratiques que l’IA devra développer étape par étape.">
                  <Textarea rows={3} value={form.ideas} onChange={(event) => setForm({ ...form, ideas: event.target.value })} placeholder="Ex. créer une petite activité, utiliser WhatsApp Business, réaliser un projet concret…" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Objectif">
                    <Input value={form.objective} onChange={(event) => setForm({ ...form, objective: event.target.value })} />
                  </Field>
                  <Field label="Public cible">
                    <Input value={form.audience} onChange={(event) => setForm({ ...form, audience: event.target.value })} />
                  </Field>
                </div>
                {options}
                <Button type="submit" disabled={busy} className="h-11 bg-brand-gradient text-primary-foreground shadow-glow hover:opacity-95">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
                  Créer et générer le programme
                </Button>
              </form>
            </TabsContent>
            <TabsContent value="batch">
              <form onSubmit={(event) => void createBatch(event)} className="grid gap-4">
                <p className="text-sm text-muted-foreground">Écris jusqu’à 4 sujets. L’IA crée chaque formation et son programme l’une après l’autre.</p>
                {batch.map((title, index) => (
                  <Field key={`batch-${index}`} label={`Formation ${index + 1}`}>
                    <Input
                      value={title}
                      onChange={(event) => setBatch(batch.map((item, position) => (position === index ? event.target.value : item)))}
                      placeholder={["Marketing digital", "Vente sur WhatsApp et Telegram", "Création de contenu avec l’IA", "Gestion financière de l’entrepreneur"][index] ?? ""}
                    />
                  </Field>
                ))}
                {options}
                <Button type="submit" disabled={busy || batch.every((title) => title.trim() === "")} className="h-11 bg-brand-gradient text-primary-foreground shadow-glow hover:opacity-95">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
                  Créer ces formations
                </Button>
              </form>
            </TabsContent>
          </Tabs>
          {progress ? (
            <p role="status" className="mt-4 flex items-center gap-2 rounded-xl bg-primary/15 px-3 py-2 text-sm text-foreground">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden />
              {progress}
            </p>
          ) : null}
        </Panel>

        <Panel title="Mes formations">
          {courses.isLoading ? <Loading /> : null}
          {courses.error ? <ErrorNote error={courses.error} /> : null}
          {courses.data && courses.data.length === 0 ? <Empty title="Aucune formation" hint="Crée ta première formation avec le formulaire." /> : null}
          <ul className="space-y-3">
            {(courses.data ?? []).map((course) => (
              <li key={course.id}>
                <Link
                  to="/app/formations/$id"
                  params={{ id: course.id }}
                  className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-xl border border-border bg-muted/30 p-3 transition-colors hover:border-accent/60"
                >
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/20 text-accent">
                    <GraduationCap className="h-5 w-5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-foreground">{course.title}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Pill tone={course.status === "scheduled" ? "good" : "info"}>{STATUS_TEXT[course.status]}</Pill>
                      {course.paused ? <Pill tone="bad">Suspendue</Pill> : null}
                      <span className="inline-flex items-center gap-1">
                        <Layers className="h-3 w-3" aria-hidden />
                        {course.modulesCount} modules
                      </span>
                      <span>{formatDate(course.createdAt)}</span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
