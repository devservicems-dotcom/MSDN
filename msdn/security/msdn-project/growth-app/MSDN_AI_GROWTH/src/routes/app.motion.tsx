import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowUp,
  Clapperboard,
  Copy,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { useAction, useRun } from "@/components/growth/hooks";
import { AssetPicker } from "@/components/growth/pickers";
import { RichText, formatDate } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MOTION_FORMATS } from "@/lib/growth/types";
import type { Generation } from "@/lib/growth/types";

export const Route = createFileRoute("/app/motion")({
  component: MotionPage,
});

const DURATIONS = [10, 20, 30, 45, 60];
const IDEAS = [
  "Teaser de lancement d’une formation, rythme rapide, logo MSDN en ouverture.",
  "Présentation de MS DIGITAL NETWORK en 20 secondes pour la chaîne Telegram.",
  "Annonce d’une nouvelle leçon avec 3 points clés animés.",
];

function MotionPage() {
  const projects = useAction<Array<Generation>>("generations.list", { kind: "motion" });
  const generate = useRun<object, { id: string; output: string }>("motion.generate");
  const remove = useRun<{ id: string }>("generations.delete", "Projet supprimé.");
  const [selected, setSelected] = useState<Generation | null>(null);
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [format, setFormat] = useState<string>(MOTION_FORMATS[0].id);
  const [duration, setDuration] = useState(20);
  const [assetIds, setAssetIds] = useState<Array<string>>([]);
  const [showAssets, setShowAssets] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (brief.trim() === "" || generate.isPending) return;
    const name = title.trim() || brief.trim().slice(0, 60);
    generate.mutate(
      { title: name, brief, format, duration, assetIds },
      {
        onSuccess: (result) => {
          setSelected({
            id: result.id,
            kind: "motion",
            title: name,
            output: result.output,
            provider: "",
            createdAt: Date.now(),
          });
          setBrief("");
          setTitle("");
        },
      },
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="order-2 lg:order-1">
        <Button
          variant="secondary"
          className="mb-3 w-full justify-start"
          onClick={() => setSelected(null)}
        >
          <Plus className="h-4 w-4" aria-hidden />
          Nouveau projet
        </Button>
        <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Projets
        </p>
        {(projects.data ?? []).length === 0 ? (
          <p className="px-1 text-sm text-muted-foreground">Aucun projet enregistré.</p>
        ) : null}
        <ul className="grid gap-1">
          {(projects.data ?? []).map((project) => (
            <li key={project.id}>
              <button
                type="button"
                onClick={() => setSelected(project)}
                className={`grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors ${selected?.id === project.id ? "bg-primary/20 text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
              >
                <FileText className="h-4 w-4 text-accent" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate">{project.title}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {formatDate(project.createdAt)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="order-1 min-w-0 lg:order-2">
        {selected ? (
          <article className="rounded-3xl border border-border bg-card shadow-panel">
            <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                  Dossier de production
                </p>
                <h1 className="truncate font-display text-xl font-semibold text-foreground">
                  {selected.title}
                </h1>
              </div>
              <div className="flex gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Copier le dossier"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(selected.output)
                      .then(() => toast.success("Dossier copié."))
                  }
                >
                  <Copy className="h-4 w-4" aria-hidden />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Supprimer le projet"
                  className="text-destructive"
                  onClick={() =>
                    remove.mutate({ id: selected.id }, { onSuccess: () => setSelected(null) })
                  }
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              </div>
            </header>
            <div className="px-5 py-5">
              <p className="mb-4 rounded-xl bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                Aperçu animé intégré pour valider la direction visuelle. Le dossier contient le
                storyboard, la voix off et les consignes d’export vers un moteur vidéo.
              </p>
              <div
                className="motion-preview mb-5 overflow-hidden rounded-2xl border border-primary/30 bg-[#071426] p-6 text-white shadow-glow"
                aria-label="Aperçu animé MSDN"
              >
                <div className="motion-orb motion-orb-one" aria-hidden />
                <div className="motion-orb motion-orb-two" aria-hidden />
                <div className="relative z-10 flex min-h-44 flex-col justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#48B6FF]">
                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#1677FF] font-display text-sm text-white">
                      M
                    </span>
                    MS DIGITAL NETWORK
                  </div>
                  <div>
                    <p className="motion-kicker text-xs uppercase tracking-[0.18em] text-white/60">
                      Vidéo animée · prévisualisation
                    </p>
                    <h2 className="motion-title mt-2 max-w-xl font-display text-2xl font-semibold sm:text-3xl">
                      {selected.title}
                    </h2>
                    <div className="motion-line mt-4 h-1 w-24 rounded-full bg-[#48B6FF]" />
                  </div>
                </div>
              </div>
              <RichText text={selected.output} />
            </div>
          </article>
        ) : (
          <div className="mx-auto flex min-h-[60dvh] w-full max-w-2xl flex-col justify-center">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-gradient text-primary-foreground shadow-glow">
              <Clapperboard className="h-6 w-6" aria-hidden />
            </span>
            <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight text-foreground">
              Vidéo animée Pro
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Décris la vidéo que tu veux. Claude Opus 5.5 prépare le concept, le storyboard minuté,
              la voix off et le prompt vidéo, avec un aperçu animé de la direction visuelle.
            </p>
            <form
              onSubmit={submit}
              className="mt-6 rounded-3xl border border-border bg-card p-3 shadow-panel"
            >
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Titre du projet (facultatif)"
                className="border-0 bg-transparent px-2 font-display text-base shadow-none focus-visible:ring-0"
              />
              <label htmlFor="motion-brief" className="sr-only">
                Brief de la vidéo
              </label>
              <textarea
                id="motion-brief"
                rows={4}
                value={brief}
                onChange={(event) => setBrief(event.target.value)}
                placeholder="Décris la vidéo : message, public, ambiance, éléments à montrer…"
                className="block w-full resize-none bg-transparent px-2 py-2 text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
              />
              <div className="flex flex-wrap items-center gap-2 border-t border-border px-1 pt-3">
                {MOTION_FORMATS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFormat(item.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${format === item.id ? "border-primary bg-primary/20 text-foreground" : "border-border text-muted-foreground"}`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-1">
                <div className="flex flex-wrap items-center gap-2">
                  {DURATIONS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setDuration(value)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums ${duration === value ? "border-primary bg-primary/20 text-foreground" : "border-border text-muted-foreground"}`}
                    >
                      {value} s
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShowAssets(!showAssets)}
                    className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground"
                  >
                    <Paperclip className="h-3 w-3" aria-hidden />
                    Ressources{assetIds.length > 0 ? ` · ${assetIds.length}` : ""}
                  </button>
                </div>
                <Button
                  type="submit"
                  size="icon"
                  aria-label="Générer le dossier"
                  disabled={brief.trim() === "" || generate.isPending}
                  className="bg-brand-gradient text-primary-foreground hover:opacity-95"
                >
                  {generate.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <ArrowUp className="h-4 w-4" aria-hidden />
                  )}
                </Button>
              </div>
              {showAssets ? (
                <div className="mt-3 border-t border-border px-1 pt-3">
                  <AssetPicker value={assetIds} onChange={setAssetIds} />
                </div>
              ) : null}
            </form>
            {generate.isPending ? (
              <p
                role="status"
                className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"
              >
                <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden />
                Préparation du dossier… cela peut prendre une minute.
              </p>
            ) : null}
            <div className="mt-5 grid gap-2">
              {IDEAS.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  onClick={() => setBrief(idea)}
                  className="rounded-2xl border border-border bg-card/60 px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:border-accent/60 hover:text-foreground"
                >
                  {idea}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
