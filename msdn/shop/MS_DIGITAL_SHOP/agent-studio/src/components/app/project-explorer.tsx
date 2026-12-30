import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  File as FileIcon,
  FileArchive,
  FilePlus,
  FileUp,
  Folder,
  FolderUp,
  History,
  Loader2,
  Music,
  Image as ImageIcon,
  Save,
  Search,
  Trash2,
  Video,
} from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import {
  downloadBlob,
  exportProjectZip,
  importZip,
  signedUrl,
  uploadToProject,
} from "@/lib/client-actions";
import { isSecretPath, sanitizePath } from "@/lib/core/zip";
import { useAuth } from "@/hooks/use-auth";
import type { Row } from "@/lib/db-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, errMsg, fmtBytes, fmtDate, Pill } from "./ui";

type FileRow = Pick<
  Row<"project_files">,
  "id" | "path" | "size" | "mime" | "storage_path" | "updated_at" | "updated_by" | "meta"
>;
interface Node {
  name: string;
  path: string;
  file?: FileRow;
  children: Node[];
}

function buildTree(files: FileRow[]): Node[] {
  const root: Node = { name: "", path: "", children: [] };
  for (const f of files) {
    const parts = f.path.split("/");
    let cur = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      let next = cur.children.find((c) => c.name === part && (i === parts.length - 1) === !!c.file);
      if (!next) {
        next = { name: part, path, children: [], ...(i === parts.length - 1 ? { file: f } : {}) };
        cur.children.push(next);
      }
      cur = next;
    });
  }
  const sort = (n: Node) => {
    n.children.sort((a, b) => Number(!!a.file) - Number(!!b.file) || a.name.localeCompare(b.name));
    n.children.forEach(sort);
  };
  sort(root);
  return root.children;
}
const iconFor = (mime: string) =>
  mime.startsWith("image/")
    ? ImageIcon
    : mime.startsWith("audio/")
      ? Music
      : mime.startsWith("video/")
        ? Video
        : FileIcon;

/** Différences ligne à ligne (plus longue sous-séquence commune), limitées aux fichiers raisonnables. */
function lineDiff(a: string, b: string): { t: "same" | "add" | "del"; s: string }[] {
  const x = a.split("\n").slice(0, 600);
  const y = b.split("\n").slice(0, 600);
  const dp: number[][] = Array.from({ length: x.length + 1 }, () =>
    new Array<number>(y.length + 1).fill(0),
  );
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      dp[i]![j] =
        x[i] === y[j]
          ? (dp[i + 1]![j + 1] ?? 0) + 1
          : Math.max(dp[i + 1]![j] ?? 0, dp[i]![j + 1] ?? 0);
  const out: { t: "same" | "add" | "del"; s: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      out.push({ t: "same", s: x[i] ?? "" });
      i++;
      j++;
    } else if ((dp[i + 1]![j] ?? 0) >= (dp[i]![j + 1] ?? 0)) {
      out.push({ t: "del", s: x[i] ?? "" });
      i++;
    } else {
      out.push({ t: "add", s: y[j] ?? "" });
      j++;
    }
  }
  while (i < x.length) out.push({ t: "del", s: x[i++] ?? "" });
  while (j < y.length) out.push({ t: "add", s: y[j++] ?? "" });
  return out;
}

export function ProjectExplorer({
  project,
  initialFile,
}: {
  project: { id: string; name: string };
  initialFile?: string;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(initialFile ?? null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [content, setContent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [newPath, setNewPath] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [preview, setPreview] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [withSecrets, setWithSecrets] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);

  const { data: files, isLoading } = useQuery({
    queryKey: ["files", project.id],
    queryFn: async () =>
      (
        await db
          .from("project_files")
          .select("id,path,size,mime,storage_path,updated_at,updated_by,meta")
          .eq("project_id", project.id)
          .order("path")
          .limit(2000)
      ).data ?? [],
    refetchInterval: 15000,
  });
  const { data: hits } = useQuery({
    queryKey: ["file-search", project.id, q],
    enabled: q.trim().length >= 2,
    queryFn: async () =>
      (
        await db
          .from("project_files")
          .select("path")
          .eq("project_id", project.id)
          .ilike("content", `%${q.trim().replace(/[%_\\]/g, "\\$&")}%`)
          .limit(50)
      ).data?.map((f) => f.path) ?? [],
  });
  const current = files?.find((f) => f.path === selected);
  const { data: body, isFetching } = useQuery({
    queryKey: ["file-body", current?.id, current?.updated_at],
    enabled: !!current,
    queryFn: async () => {
      if (!current) return null;
      if (current.storage_path) return { text: null, url: await signedUrl(current.storage_path) };
      const { data } = await db
        .from("project_files")
        .select("content")
        .eq("id", current.id)
        .maybeSingle();
      return { text: data?.content ?? "", url: null };
    },
  });
  const { data: versions } = useQuery({
    queryKey: ["file-versions", current?.id, current?.updated_at],
    enabled: !!current && showHistory,
    queryFn: async () =>
      (
        await db
          .from("project_file_versions")
          .select("*")
          .eq("file_id", current?.id ?? "")
          .order("created_at", { ascending: false })
          .limit(20)
      ).data ?? [],
  });
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const loadedId = useRef<string | null>(null);
  useEffect(() => {
    // Ne jamais écraser une saisie en cours quand le fichier est simplement rechargé.
    if (dirtyRef.current && loadedId.current === (current?.id ?? null)) return;
    if (body?.text !== null && body?.text !== undefined) {
      setContent(body.text);
      setDirty(false);
      loadedId.current = current?.id ?? null;
    }
    setPreview(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return files ?? [];
    const set = new Set(hits ?? []);
    return (files ?? []).filter((f) => f.path.toLowerCase().includes(s) || set.has(f.path));
  }, [files, q, hits]);
  const tree = useMemo(() => buildTree(filtered), [filtered]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["files", project.id] });
    void qc.invalidateQueries({ queryKey: ["projects"] });
  };

  async function upload(list: FileList | null) {
    if (!list?.length || !user) return;
    setBusy(`Envoi de ${list.length} fichier(s)…`);
    let ok = 0;
    for (const f of Array.from(list).slice(0, 300)) {
      try {
        await uploadToProject(project.id, user.id, f);
        ok++;
      } catch (e) {
        toast.error(errMsg(e));
      }
    }
    setBusy(null);
    if (ok) toast.success(`${ok} fichier(s) ajouté(s).`);
    refresh();
  }
  async function save() {
    if (!current) return;
    const { error } = await db
      .from("project_files")
      .update({
        content,
        size: new TextEncoder().encode(content).length,
        updated_by: "user",
        updated_at: new Date().toISOString(),
      })
      .eq("id", current.id);
    if (error) return void toast.error(error.message);
    toast.success("Fichier enregistré. La version précédente est dans l'historique.");
    setDirty(false);
    refresh();
  }
  async function remove(f: FileRow) {
    const { error } = await db.from("project_files").delete().eq("id", f.id);
    if (error) return void toast.error(error.message);
    if (f.storage_path) await db.storage.from("project-files").remove([f.storage_path]);
    if (selected === f.path) setSelected(null);
    toast.success("Fichier supprimé.");
    refresh();
  }
  async function download(f: FileRow) {
    if (f.storage_path) {
      const dl = await db.storage.from("project-files").download(f.storage_path);
      if (dl.error) return void toast.error(dl.error.message);
      downloadBlob(f.path.split("/").pop() ?? "fichier", dl.data);
    } else {
      const { data } = await db
        .from("project_files")
        .select("content")
        .eq("id", f.id)
        .maybeSingle();
      downloadBlob(
        f.path.split("/").pop() ?? "fichier",
        new Blob([data?.content ?? ""], { type: f.mime }),
      );
    }
  }

  const renderNode = (n: Node, depth: number) => {
    if (n.file) {
      const Icon = iconFor(n.file.mime);
      const f = n.file;
      return (
        <li key={n.path}>
          <button
            type="button"
            onClick={() => setSelected(f.path)}
            className={`tap flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${selected === f.path ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"}`}
            style={{ paddingLeft: 8 + depth * 14 }}
          >
            <Icon className="size-3.5 shrink-0" />
            <span className="truncate">{n.name}</span>
            {f.updated_by === "agent" && (
              <span
                className="ml-auto size-1.5 shrink-0 rounded-full bg-electric"
                title="Modifié par un agent"
              />
            )}
          </button>
        </li>
      );
    }
    const isOpen = q.trim() ? true : open.has(n.path);
    return (
      <li key={n.path}>
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() =>
            setOpen((s) => {
              const x = new Set(s);
              if (x.has(n.path)) x.delete(n.path);
              else x.add(n.path);
              return x;
            })
          }
          className="tap flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-sm font-medium hover:bg-accent/50"
          style={{ paddingLeft: 4 + depth * 14 }}
        >
          {isOpen ? (
            <ChevronDown className="size-3.5 shrink-0" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0" />
          )}
          <Folder className="size-3.5 shrink-0 text-electric" />
          <span className="truncate">{n.name}</span>
        </button>
        {isOpen && <ul>{n.children.map((c) => renderNode(c, depth + 1))}</ul>}
      </li>
    );
  };
  const meta = (
    typeof current?.meta === "object" && current.meta !== null && !Array.isArray(current.meta)
      ? current.meta
      : {}
  ) as Record<string, unknown>;
  const secretCount = (files ?? []).filter((f) => isSecretPath(f.path)).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setNewPath("")}>
          <FilePlus /> Nouveau fichier
        </Button>
        <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
          <FileUp /> Importer des fichiers
        </Button>
        <Button size="sm" variant="outline" onClick={() => dirRef.current?.click()}>
          <FolderUp /> Importer un dossier
        </Button>
        <Button size="sm" variant="outline" onClick={() => zipRef.current?.click()}>
          <FileArchive /> Importer un ZIP
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!files?.length}
          onClick={() => setExportOpen(true)}
        >
          <Download /> Exporter en ZIP
        </Button>
        {busy && (
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            {busy}
          </span>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void upload(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={dirRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void upload(e.target.files);
          e.target.value = "";
        }}
        {...({ webkitdirectory: "" } as Record<string, string>)}
      />
      <input
        ref={zipRef}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f || !user) return;
          setBusy("Import de l'archive…");
          try {
            const r = await importZip(f, project.id, user.id, (d, t) =>
              setBusy(`Import : ${d} / ${t}`),
            );
            toast.success(
              `${r.imported} fichier(s) importé(s).${
                r.skipped.length
                  ? ` ${r.skipped.length} ignoré(s) : ${r.skipped
                      .slice(0, 3)
                      .map((s) => `${s.path} (${s.reason})`)
                      .join(", ")}`
                  : ""
              }`,
            );
          } catch (err) {
            toast.error(errMsg(err));
          }
          setBusy(null);
          refresh();
        }}
      />

      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="glass rounded-2xl p-3">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Rechercher dans les fichiers"
              placeholder="Nom ou contenu…"
              className="h-8 pl-8 text-xs"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {isLoading ? (
            <div className="skeleton-shimmer h-40 rounded-xl" />
          ) : !files?.length ? (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">Projet vide.</p>
          ) : !tree.length ? (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">Aucun résultat.</p>
          ) : (
            <ul className="max-h-[60dvh] overflow-y-auto">{tree.map((n) => renderNode(n, 0))}</ul>
          )}
          <p className="mt-2 px-2 text-[11px] text-muted-foreground">
            {files?.length ?? 0} fichier(s) ·{" "}
            {fmtBytes((files ?? []).reduce((n, f) => n + f.size, 0))}
          </p>
        </aside>

        <section className="glass min-w-0 rounded-2xl p-4">
          {!current ? (
            <EmptyState
              icon={FileIcon}
              title="Sélectionnez un fichier"
              text="Ouvrez un fichier pour le lire, le modifier, le prévisualiser ou consulter son historique."
            />
          ) : (
            <>
              <div className="mb-3 grid grid-cols-[minmax(0,1fr)] gap-2 sm:flex sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h2 className="truncate font-mono text-sm font-medium">{current.path}</h2>
                  <p className="mt-1 flex flex-wrap gap-1.5">
                    <Pill>{current.mime}</Pill>
                    <Pill>{fmtBytes(current.size)}</Pill>
                    <Pill>{fmtDate(current.updated_at)}</Pill>
                    {current.updated_by === "agent" && (
                      <Pill tone="info">Modifié par un agent</Pill>
                    )}
                    {typeof meta["duration_seconds"] === "number" && (
                      <Pill tone="info">{meta["duration_seconds"]} s</Pill>
                    )}
                    {isSecretPath(current.path) && <Pill tone="warn">Exclu des exports</Pill>}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  {body?.text !== null &&
                    body?.text !== undefined &&
                    /\.html?$/i.test(current.path) && (
                      <Button
                        size="sm"
                        variant={preview ? "secondary" : "ghost"}
                        onClick={() => setPreview(!preview)}
                      >
                        <Eye /> Aperçu
                      </Button>
                    )}
                  {!current.storage_path && (
                    <Button
                      size="sm"
                      variant={showHistory ? "secondary" : "ghost"}
                      onClick={() => setShowHistory(!showHistory)}
                    >
                      <History /> Historique
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => void download(current)}>
                    <Download /> Télécharger
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => void remove(current)}
                  >
                    <Trash2 /> Supprimer
                  </Button>
                </div>
              </div>
              {isFetching && !body ? (
                <div className="skeleton-shimmer h-64 rounded-xl" />
              ) : body?.url ? (
                <div className="grid place-items-center rounded-xl bg-background/60 p-4">
                  {current.mime.startsWith("image/") ? (
                    <img src={body.url} alt={current.path} className="max-h-[60dvh] rounded-lg" />
                  ) : current.mime.startsWith("audio/") ? (
                    <audio controls src={body.url} className="w-full max-w-lg" />
                  ) : current.mime.startsWith("video/") ? (
                    <video controls src={body.url} className="max-h-[60dvh] w-full rounded-lg" />
                  ) : (
                    <p className="py-8 text-sm text-muted-foreground">
                      Fichier binaire : aperçu indisponible. Téléchargez-le pour l'ouvrir.
                    </p>
                  )}
                </div>
              ) : preview ? (
                <iframe
                  title="Aperçu du fichier"
                  sandbox="allow-scripts"
                  srcDoc={content}
                  className="h-[60dvh] w-full rounded-xl border border-border bg-white"
                />
              ) : (
                <>
                  <Textarea
                    aria-label="Contenu du fichier"
                    spellCheck={false}
                    className="h-[55dvh] resize-none font-mono text-xs leading-relaxed"
                    value={content}
                    onChange={(e) => {
                      setContent(e.target.value);
                      setDirty(true);
                    }}
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      {dirty ? "Modifications non enregistrées" : "À jour"}
                    </p>
                    <Button
                      size="sm"
                      disabled={!dirty}
                      onClick={() => void save()}
                      className="bg-brand border-0 text-primary-foreground"
                    >
                      <Save /> Enregistrer
                    </Button>
                  </div>
                </>
              )}
              {showHistory && !current.storage_path && (
                <div className="mt-4 border-t border-border pt-4">
                  <h3 className="mb-2 text-sm font-semibold">
                    Versions précédentes (20 dernières conservées)
                  </h3>
                  {!versions?.length ? (
                    <p className="text-sm text-muted-foreground">Aucune version antérieure.</p>
                  ) : (
                    <ul className="space-y-2">
                      {versions.map((v) => (
                        <li key={v.id} className="rounded-xl border border-border p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span>
                              {fmtDate(v.created_at)} · {v.author === "agent" ? "agent" : "vous"}
                            </span>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                const { error } = await db
                                  .from("project_files")
                                  .update({
                                    content: v.content ?? "",
                                    size: (v.content ?? "").length,
                                    updated_by: "user",
                                    updated_at: new Date().toISOString(),
                                  })
                                  .eq("id", current.id);
                                if (error) toast.error(error.message);
                                else toast.success("Version restaurée.");
                                refresh();
                              }}
                            >
                              Restaurer
                            </Button>
                          </div>
                          <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-background/70 p-2 font-mono text-[11px] leading-relaxed">
                            {lineDiff(v.content ?? "", content)
                              .filter((d) => d.t !== "same")
                              .slice(0, 120)
                              .map((d, i) => (
                                <div
                                  key={i}
                                  className={d.t === "add" ? "text-success" : "text-destructive"}
                                >
                                  {d.t === "add" ? "+ " : "- "}
                                  {d.s}
                                </div>
                              ))}
                          </pre>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            En rouge : lignes de cette version absentes aujourd'hui. En vert :
                            lignes ajoutées depuis.
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <Dialog open={newPath !== null} onOpenChange={(o) => !o && setNewPath(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouveau fichier</DialogTitle>
            <DialogDescription>Indiquez son chemin, dossiers compris.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const path = sanitizePath(newPath ?? "");
              if (!path) return void toast.error("Chemin invalide.");
              const { error } = await db
                .from("project_files")
                .insert({ project_id: project.id, path, content: "", size: 0 });
              if (error)
                return void toast.error(
                  (error as { code?: string }).code === "23505"
                    ? "Ce fichier existe déjà."
                    : error.message,
                );
              setNewPath(null);
              setSelected(path);
              refresh();
            }}
          >
            <Input
              autoFocus
              aria-label="Chemin du fichier"
              placeholder="src/index.html"
              className="font-mono"
              value={newPath ?? ""}
              onChange={(e) => setNewPath(e.target.value)}
            />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setNewPath(null)}>
                Annuler
              </Button>
              <Button type="submit" className="bg-brand border-0 text-primary-foreground">
                Créer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Exporter le projet en ZIP</DialogTitle>
            <DialogDescription>
              {secretCount > 0
                ? `${secretCount} fichier(s) susceptibles de contenir des secrets (.env, clés, identifiants) sont exclus par défaut.`
                : "Aucun fichier de secrets détecté dans ce projet."}
            </DialogDescription>
          </DialogHeader>
          {secretCount > 0 && (
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={withSecrets} onCheckedChange={setWithSecrets} /> Inclure quand même
              ces fichiers
            </label>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setExportOpen(false)}>
              Annuler
            </Button>
            <Button
              className="bg-brand border-0 text-primary-foreground"
              onClick={async () => {
                setExportOpen(false);
                setBusy("Préparation de l'archive…");
                try {
                  const r = await exportProjectZip(project, withSecrets);
                  toast.success(
                    `Archive téléchargée : ${r.files} fichier(s)${r.excluded.length ? `, ${r.excluded.length} exclu(s)` : ""}.`,
                  );
                } catch (err) {
                  toast.error(errMsg(err));
                }
                setBusy(null);
              }}
            >
              Télécharger
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
