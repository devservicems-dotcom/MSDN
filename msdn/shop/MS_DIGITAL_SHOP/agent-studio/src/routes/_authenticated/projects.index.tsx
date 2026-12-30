import { useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileArchive, FolderKanban, Loader2, Plus } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { importZip } from "@/lib/client-actions";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  EmptyState,
  errMsg,
  fmtBytes,
  fmtDate,
  PageHeader,
  Pill,
  SkeletonCards,
} from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/projects/")({
  head: () => ({
    meta: [
      { title: "Projets — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Vos espaces de travail : fichiers, références, import et export ZIP.",
      },
      { property: "og:title", content: "Projets — MS AGENT STUDIO" },
      { property: "og:description", content: "Vos projets." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Projects,
});

function Projects() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const zipRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<{ name: string; description: string } | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const { data: projects } = await db
        .from("projects")
        .select("*")
        .order("updated_at", { ascending: false });
      const stats = await Promise.all(
        (projects ?? []).map(async (p) => {
          const { data: files, count } = await db
            .from("project_files")
            .select("size", { count: "exact" })
            .eq("project_id", p.id)
            .limit(1000);
          return { count: count ?? 0, bytes: (files ?? []).reduce((n, f) => n + f.size, 0) };
        }),
      );
      return (projects ?? []).map((p, i) => ({
        ...p,
        files: stats[i]?.count ?? 0,
        bytes: stats[i]?.bytes ?? 0,
      }));
    },
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["projects"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  async function create(name: string, description: string): Promise<string> {
    const { data: p, error } = await db
      .from("projects")
      .insert({ name: name.trim().slice(0, 80), description })
      .select("id")
      .single();
    if (error) throw error;
    return p.id;
  }
  async function onZip(file: File | undefined) {
    if (!file || !user) return;
    setImporting("Lecture de l'archive…");
    try {
      const id = await create(
        file.name.replace(/\.zip$/i, "") || "Projet importé",
        `Importé depuis ${file.name}`,
      );
      const report = await importZip(file, id, user.id, (d, t) =>
        setImporting(`Import : ${d} / ${t} fichiers`),
      );
      toast.success(
        `${report.imported} fichier(s) importé(s).${report.skipped.length ? ` ${report.skipped.length} ignoré(s).` : ""}`,
      );
      refresh();
      void navigate({ to: "/projects/$projectId", params: { projectId: id } });
    } catch (e) {
      toast.error(errMsg(e));
      refresh();
    } finally {
      setImporting(null);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Travail"
        title="Projets"
        description="Un projet regroupe les fichiers sur lesquels vos agents travaillent : code, documents, images, sons, vidéos."
        actions={
          <>
            <Button
              className="bg-brand tap border-0 text-primary-foreground"
              onClick={() => setForm({ name: "", description: "" })}
            >
              <Plus /> Nouveau projet
            </Button>
            <Button
              variant="outline"
              disabled={!!importing}
              onClick={() => zipRef.current?.click()}
            >
              {importing ? <Loader2 className="animate-spin" /> : <FileArchive />}{" "}
              {importing ?? "Importer un ZIP"}
            </Button>
          </>
        }
      />
      <input
        ref={zipRef}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(e) => {
          void onZip(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {importing && (
        <div
          className="progress-sweep mb-4 h-1 rounded-full bg-muted"
          role="progressbar"
          aria-label="Import en cours"
        />
      )}
      {isLoading ? (
        <SkeletonCards />
      ) : !data?.length ? (
        <EmptyState
          icon={FolderKanban}
          title="Aucun projet"
          text="Créez un projet vide ou importez une archive ZIP (50 Mo maximum, chemins et contenus contrôlés)."
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((p, i) => (
            <li key={p.id}>
              <Link
                to="/projects/$projectId"
                params={{ projectId: p.id }}
                className="glass card-interactive animate-rise block rounded-2xl p-4"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
                  <span className="grid size-11 place-items-center rounded-xl bg-primary/20 text-electric">
                    <FolderKanban className="size-5" />
                  </span>
                  <h2 className="truncate font-semibold">{p.name}</h2>
                </div>
                <p className="mt-3 line-clamp-2 min-h-10 text-sm text-muted-foreground">
                  {p.description || "Sans description."}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Pill tone="info">{p.files} fichier(s)</Pill>
                  <Pill>{fmtBytes(p.bytes)}</Pill>
                  <Pill>{fmtDate(p.updated_at)}</Pill>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouveau projet</DialogTitle>
            <DialogDescription>
              Vous pourrez y importer des fichiers ou un ZIP ensuite.
            </DialogDescription>
          </DialogHeader>
          {form && (
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const id = await create(form.name, form.description);
                  setForm(null);
                  refresh();
                  void navigate({ to: "/projects/$projectId", params: { projectId: id } });
                } catch (err) {
                  toast.error(errMsg(err));
                }
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="pn">Nom</Label>
                <Input
                  id="pn"
                  required
                  maxLength={80}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pd">Description</Label>
                <Input
                  id="pd"
                  maxLength={300}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setForm(null)}>
                  Annuler
                </Button>
                <Button type="submit" className="bg-brand border-0 text-primary-foreground">
                  Créer
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
