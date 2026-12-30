import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FolderOpen, Search } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, fmtBytes, fmtDate, PageHeader, Pill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/files")({
  head: () => ({
    meta: [
      { title: "Fichiers et références — MS AGENT STUDIO" },
      {
        name: "description",
        content:
          "Tous vos fichiers, références de marque, images, sons et vidéos, tous projets confondus.",
      },
      { property: "og:title", content: "Fichiers et références — MS AGENT STUDIO" },
      { property: "og:description", content: "Vos fichiers et références." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Files,
});

const KINDS: Record<string, string | null> = {
  all: null,
  image: "image/%",
  audio: "audio/%",
  video: "video/%",
  pdf: "application/pdf",
};

function Files() {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const { data: projects } = useQuery({
    queryKey: ["projects", "names"],
    queryFn: async () =>
      new Map(
        ((await db.from("projects").select("id,name")).data ?? []).map((p) => [p.id, p.name]),
      ),
  });
  const { data: files, isLoading } = useQuery({
    queryKey: ["all-files", q, kind],
    queryFn: async () => {
      let query = db
        .from("project_files")
        .select("id,project_id,path,size,mime,updated_at,updated_by")
        .order("updated_at", { ascending: false })
        .order("id")
        .limit(60);
      if (q.trim()) query = query.ilike("path", `%${q.trim().replace(/[%_]/g, "")}%`);
      const like = KINDS[kind];
      if (like) query = query.like("mime", like);
      return (await query).data ?? [];
    },
  });
  return (
    <>
      <PageHeader
        eyebrow="Travail"
        title="Fichiers et références"
        description="Les fichiers les plus récents de tous vos projets. Pour importer, modifier ou exporter, ouvrez le projet concerné."
        actions={
          <Button asChild variant="outline">
            <Link to="/projects">Ouvrir les projets</Link>
          </Button>
        }
      />
      <div className="mb-4 grid gap-2 sm:flex sm:items-center">
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Rechercher un fichier"
            placeholder="Rechercher par nom…"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Tabs value={kind} onValueChange={setKind}>
          <TabsList>
            <TabsTrigger value="all">Tous</TabsTrigger>
            <TabsTrigger value="image">Images</TabsTrigger>
            <TabsTrigger value="audio">Audio</TabsTrigger>
            <TabsTrigger value="video">Vidéo</TabsTrigger>
            <TabsTrigger value="pdf">PDF</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {isLoading ? (
        <div className="skeleton-shimmer h-48 rounded-2xl" />
      ) : !files?.length ? (
        <EmptyState
          icon={FolderOpen}
          title="Aucun fichier"
          text="Importez des fichiers ou un ZIP dans un projet, ou joignez-les directement dans le chat d'un agent."
        />
      ) : (
        <ul className="glass divide-y divide-border rounded-2xl">
          {files.map((f) => (
            <li key={f.id}>
              <Link
                to="/projects/$projectId"
                params={{ projectId: f.project_id }}
                search={{ file: f.path }}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 hover:bg-accent/40"
              >
                <span className="min-w-0">
                  <span className="block truncate font-mono text-sm">{f.path}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {projects?.get(f.project_id) ?? "Projet"} · {fmtDate(f.updated_at)}
                  </span>
                </span>
                <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
                  <Pill>{fmtBytes(f.size)}</Pill>
                  {f.updated_by === "agent" && <Pill tone="info">Agent</Pill>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
