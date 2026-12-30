import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { ProjectExplorer } from "@/components/app/project-explorer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { PageHeader } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/projects/$projectId")({
  validateSearch: (s: Record<string, unknown>): { file?: string } =>
    typeof s["file"] === "string" ? { file: s["file"] } : {},
  head: () => ({
    meta: [
      { title: "Projet — MS AGENT STUDIO" },
      {
        name: "description",
        content:
          "Explorateur de fichiers du projet : lecture, modification, historique, import et export.",
      },
      { property: "og:title", content: "Projet — MS AGENT STUDIO" },
      { property: "og:description", content: "Fichiers du projet." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProjectDetail,
});

function ProjectDetail() {
  const { projectId } = Route.useParams();
  const { file } = Route.useSearch();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [rename, setRename] = useState<string | null>(null);
  const { data: p, isLoading } = useQuery({
    queryKey: ["project", projectId],
    queryFn: async () =>
      (await db.from("projects").select("*").eq("id", projectId).maybeSingle()).data,
  });
  if (isLoading) return <div className="skeleton-shimmer h-64 rounded-2xl" />;
  if (!p)
    return (
      <p className="p-8 text-center text-muted-foreground">
        Projet introuvable.{" "}
        <Link to="/projects" className="text-electric underline">
          Retour
        </Link>
      </p>
    );
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link to="/projects">
          <ArrowLeft /> Projets
        </Link>
      </Button>
      <PageHeader
        title={p.name}
        {...(p.description ? { description: p.description } : {})}
        actions={
          <>
            {rename === null ? (
              <Button variant="outline" size="sm" onClick={() => setRename(p.name)}>
                <Pencil /> Renommer
              </Button>
            ) : (
              <form
                className="flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  await db
                    .from("projects")
                    .update({
                      name: rename.trim().slice(0, 80) || p.name,
                      updated_at: new Date().toISOString(),
                    })
                    .eq("id", p.id);
                  setRename(null);
                  void qc.invalidateQueries({ queryKey: ["project", projectId] });
                  void qc.invalidateQueries({ queryKey: ["projects"] });
                }}
              >
                <Input
                  autoFocus
                  aria-label="Nouveau nom"
                  className="h-8 w-48"
                  value={rename}
                  onChange={(e) => setRename(e.target.value)}
                />
                <Button size="sm" type="submit">
                  OK
                </Button>
              </form>
            )}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="sm" className="text-destructive">
                  <Trash2 /> Supprimer
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Supprimer « {p.name} » ?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Tous les fichiers du projet et leur historique seront définitivement supprimés.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Annuler</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground"
                    onClick={async () => {
                      const { data: bin } = await db
                        .from("project_files")
                        .select("storage_path")
                        .eq("project_id", p.id)
                        .not("storage_path", "is", null)
                        .limit(1000);
                      const paths = (bin ?? [])
                        .map((b) => b.storage_path)
                        .filter((x): x is string => !!x);
                      if (paths.length) await db.storage.from("project-files").remove(paths);
                      const { error } = await db.from("projects").delete().eq("id", p.id);
                      if (error) return void toast.error(error.message);
                      toast.success("Projet supprimé.");
                      void qc.invalidateQueries({ queryKey: ["projects"] });
                      void navigate({ to: "/projects" });
                    }}
                  >
                    Supprimer
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        }
      />
      <ProjectExplorer
        project={{ id: p.id, name: p.name }}
        {...(file ? { initialFile: file } : {})}
      />
    </>
  );
}
