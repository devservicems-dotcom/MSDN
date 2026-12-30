import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, CheckCheck, Loader2, Pause, Pencil, Play, RefreshCw, Sparkles, Trash2, Volume2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useAction, useRun } from "@/components/growth/hooks";
import { ChannelSelect } from "@/components/growth/pickers";
import { Empty, ErrorNote, Field, Loading, PageHeader, Panel, Pill, RichText, StatusBadge, formatDate, toLocalInput } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/growth/client";
import { FREQUENCY_LABELS } from "@/lib/growth/types";
import type { Course, CourseModule, Frequency, Lesson, Post } from "@/lib/growth/types";

export const Route = createFileRoute("/app/formations/$id")({
  component: CoursePage,
});

interface Detail {
  course: Course;
  modules: Array<CourseModule>;
  lessons: Array<Lesson>;
  posts: Array<Post>;
}

function CoursePage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const detail = useAction<Detail>("courses.get", { id });
  const update = useRun<{ id: string; channelId?: string; paused?: boolean }>("courses.update");
  const remove = useRun<{ id: string }>("courses.delete", "Formation supprimée.");
  const saveLesson = useRun<{ id: string; title: string; content: string }>("lessons.update", "Leçon enregistrée.");
  const prepare = useRun<{ id: string }, { posts: number }>("courses.preparePosts", (result) => `${result.posts} publications prêtes à relire.`);
  const approve = useRun<{ id: string }, { approved: number }>("courses.approveAll", (result) => `${result.approved} publications approuvées.`);
  const schedule = useRun<{ id: string; startAt: number; frequency: Frequency }, { scheduled: number }>("courses.schedule", (result) => `${result.scheduled} publications programmées.`);
  const [working, setWorking] = useState("");
  const [editing, setEditing] = useState<Lesson | null>(null);
  const [draft, setDraft] = useState({ title: "", content: "" });
  const [startAt, setStartAt] = useState(() => toLocalInput(Date.now() + 3600_000));
  const [frequency, setFrequency] = useState<Frequency>("daily");
  const [voiceName, setVoiceName] = useState("Kore");

  async function run(label: string, task: () => Promise<void>) {
    if (working) return;
    setWorking(label);
    try {
      await task();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action impossible.");
    } finally {
      setWorking("");
      await client.invalidateQueries({ queryKey: ["growth"] });
    }
  }

  if (detail.isLoading) return <Loading />;
  if (detail.error || !detail.data) {
    return (
      <>
        <PageHeader title="Formation" />
        <ErrorNote error={detail.error} />
      </>
    );
  }
  const { course, modules, lessons, posts } = detail.data;
  const pendingModules = modules.filter((module) => !module.generated);
  const hasClosing = lessons.some((lesson) => lesson.kind === "closing");
  const reviewCount = posts.filter((post) => ["DRAFT", "REVIEW"].includes(post.status)).length;
  const approvedCount = posts.filter((post) => ["APPROVED", "SCHEDULED"].includes(post.status)).length;

  const writeAll = () =>
    run("Rédaction des leçons…", async () => {
      let index = 0;
      for (const module of pendingModules) {
        index += 1;
        setWorking(`Rédaction du module ${module.order} (${index} sur ${pendingModules.length})…`);
        await api("courses.generateModule", { moduleId: module.id });
      }
      setWorking("Projet final guidé et message de clôture…");
      await api("courses.finalize", { id });
      toast.success("Toutes les leçons sont rédigées. Relis-les avant de publier.");
    });

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link to="/app/formations">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Formations
        </Link>
      </Button>
      <PageHeader
        title={course.title}
        description={`${course.level} · ${course.language} · ${modules.length} modules · ${lessons.length} leçons`}
        actions={
          <>
            {course.status === "scheduled" ? (
              <Button variant="secondary" disabled={update.isPending} onClick={() => update.mutate({ id, paused: !course.paused })}>
                {course.paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
                {course.paused ? "Reprendre la diffusion" : "Suspendre la diffusion"}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              className="text-destructive"
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm("Supprimer cette formation, ses leçons et ses publications non envoyées ?")) {
                  remove.mutate({ id }, { onSuccess: () => void navigate({ to: "/app/formations" }) });
                }
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
              Supprimer
            </Button>
          </>
        }
      />

      {working ? (
        <p role="status" className="mb-5 flex items-center gap-2 rounded-xl bg-primary/15 px-4 py-3 text-sm text-foreground">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden />
          {working} Garde cette page ouverte. Si une limite IA est atteinte, tu peux relancer plus tard : les modules déjà enregistrés seront conservés.
        </p>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1fr_0.9fr]">
        <div className="space-y-5">
          <Panel
            title="1 · Programme"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" disabled={working !== ""} onClick={() => void run(modules.length === 0 ? "L’IA construit le programme…" : "Reprise du programme…", async () => void (await api("courses.outline", { id })))}>
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                  {modules.length === 0 ? "Générer" : "Continuer"}
                </Button>
                {modules.length > 0 ? (
                  <Button size="sm" variant="ghost" disabled={working !== ""} onClick={() => {
                    if (window.confirm("Recréer entièrement le programme ? Les modules et leçons de cette formation seront remplacés. Les autres formations ne seront pas touchées.")) {
                      void run("Recréation du programme…", async () => void (await api("courses.outline", { id, replaceExisting: true })));
                    }
                  }}>
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                    Recréer
                  </Button>
                ) : null}
              </div>
            }
          >
            {modules.length === 0 ? (
              <Empty title="Programme pas encore généré" hint="L’IA propose les modules et les titres de leçons." />
            ) : (
              <>
                {course.presentation ? <p className="mb-3 text-sm text-muted-foreground">{course.presentation}</p> : null}
                {course.objectives.length > 0 ? (
                  <ul className="mb-4 grid gap-1 text-sm text-foreground/90">
                    {course.objectives.map((objective) => (
                      <li key={objective} className="flex gap-2">
                        <span className="text-accent">•</span>
                        <span className="min-w-0">{objective}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <ol className="space-y-2">
                  {modules.map((module) => (
                    <li key={module.id} className="rounded-xl border border-border bg-muted/30 p-3">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                        <p className="font-medium text-foreground">
                          {module.order}. {module.title}
                        </p>
                        <Pill tone={module.generated ? "good" : module.generationStatus === "paused" ? "bad" : "muted"}>
                          {module.generated ? "Rédigé" : module.generationStatus === "paused" ? "À reprendre" : module.generationStatus === "generating" || module.generationStatus === "saving" ? "En cours" : "À rédiger"}
                        </Pill>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{module.lessonTitles.join(" · ")}</p>
                      {!module.generated && module.generationError ? <p className="mt-2 text-xs text-destructive">Dernière tentative interrompue : {module.generationError}</p> : null}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </Panel>

          <Panel
            title="2 · Leçons"
            action={
              modules.length > 0 && (pendingModules.length > 0 || !hasClosing) ? (
                <Button size="sm" disabled={working !== ""} onClick={() => void writeAll()} className="bg-brand-gradient text-primary-foreground hover:opacity-95">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  Rédiger toutes les leçons
                </Button>
              ) : undefined
            }
          >
            {lessons.length === 0 ? (
              <Empty title="Aucune leçon rédigée" hint="Génère le programme, puis lance la rédaction." />
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-end gap-3">
                  <Field label="Voix Gemini">
                    <Select value={voiceName} onValueChange={setVoiceName}>
                      <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {["Kore", "Aoede", "Charon", "Fenrir", "Puck", "Zephyr"].map((voice) => <SelectItem key={voice} value={voice}>{voice}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                  <p className="max-w-md text-xs text-muted-foreground">Génère l’audio de chaque leçon avec les connexions Gemini de Growth → Paramètres → Fournisseurs IA & clés API, puis l’envoie sur la chaîne choisie. Les clés sont essayées dans l’ordre et chaque génération consomme le quota Gemini.</p>
                </div>
                <ul className="space-y-2">
                  {lessons.map((lesson) => (
                    <li key={lesson.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-foreground">{lesson.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{lesson.content.length.toLocaleString("fr-FR")} caractères{lesson.audioTelegramMessageId ? " · audio envoyé" : ""}</span>
                      </span>
                      <Button size="sm" variant="secondary" disabled={working !== "" || !course.channelId} onClick={() => void run("Gemini génère et publie l’audio…", async () => {
                        if (!window.confirm(`Créer la voix de « ${lesson.title} » et l’envoyer sur la chaîne Telegram ${course.channelId} ?`)) return;
                        const result = await api<{ messageId: number; channel: string }>("lessons.generateVoice", { id: lesson.id, voiceName });
                        toast.success(`Audio publié sur ${result.channel} (message ${result.messageId}).`);
                      })}>
                        <Volume2 className="h-3.5 w-3.5" aria-hidden />
                        Voix
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => { setEditing(lesson); setDraft({ title: lesson.title, content: lesson.content }); }}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                        Relire
                      </Button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="3 · Chaîne de destination">
            <ChannelSelect value={course.channelId} onChange={(channelId) => update.mutate({ id, channelId })} />
          </Panel>

          <Panel title="4 · Validation et diffusion">
            <ol className="space-y-4 text-sm">
              <li className="grid gap-2">
                <p className="text-muted-foreground">Transforme les leçons en publications Telegram, dans l’ordre.</p>
                <Button variant="secondary" disabled={prepare.isPending || lessons.length === 0} onClick={() => prepare.mutate({ id })}>
                  {prepare.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  Préparer les publications
                </Button>
              </li>
              <li className="grid gap-2">
                <p className="text-muted-foreground">
                  Validation humaine : {reviewCount} à relire · {approvedCount} approuvée{approvedCount > 1 ? "s" : ""}.
                </p>
                <Button variant="secondary" disabled={approve.isPending || reviewCount === 0} onClick={() => approve.mutate({ id })}>
                  <CheckCheck className="h-4 w-4" aria-hidden />
                  J’ai relu : tout approuver
                </Button>
              </li>
              <li className="grid gap-3">
                <Field label="Date et heure de la première publication">
                  <Input type="datetime-local" value={startAt} onChange={(event) => setStartAt(event.target.value)} />
                </Field>
                <Field label="Fréquence">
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
                <Button
                  disabled={schedule.isPending || approvedCount === 0}
                  onClick={() => schedule.mutate({ id, startAt: new Date(startAt).getTime(), frequency })}
                  className="bg-brand-gradient text-primary-foreground shadow-glow hover:opacity-95"
                >
                  <CalendarClock className="h-4 w-4" aria-hidden />
                  Programmer la diffusion
                </Button>
              </li>
            </ol>
          </Panel>

          <Panel title="Publications de cette formation">
            {posts.length === 0 ? (
              <Empty title="Aucune publication préparée" />
            ) : (
              <ul className="space-y-2">
                {posts.map((post) => (
                  <li key={post.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-muted/40 px-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm text-foreground">{post.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {post.status === "PUBLISHED" ? `Envoyée le ${formatDate(post.publishedAt)}` : post.scheduledAt ? `Prévue le ${formatDate(post.scheduledAt)}` : "Sans date"}
                        {post.error ? ` · ${post.error}` : ""}
                      </span>
                    </span>
                    <StatusBadge status={post.status} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <Dialog open={editing !== null} onOpenChange={(open) => (open ? undefined : setEditing(null))}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Relire la leçon</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Titre">
              <Input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            </Field>
            <Field label="Contenu" hint="Texte simple conseillé. Après une modification, prépare de nouveau les publications.">
              <Textarea rows={14} value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} />
            </Field>
            <div className="rounded-xl border border-border bg-muted/30 p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Aperçu</p>
              <RichText text={draft.content} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Fermer
            </Button>
            <Button
              disabled={saveLesson.isPending}
              onClick={() => {
                if (editing) saveLesson.mutate({ id: editing.id, ...draft }, { onSuccess: () => setEditing(null) });
              }}
            >
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
