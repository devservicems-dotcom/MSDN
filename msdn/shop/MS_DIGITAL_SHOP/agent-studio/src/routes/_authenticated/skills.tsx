import { useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  Copy,
  FileUp,
  FolderUp,
  History,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { parseSkillFile, scanSkill, slugify, type SkillFinding } from "@/lib/core/skill-scan";
import { BUILTIN_TOOLS } from "@/lib/core/tools";
import type { Row } from "@/lib/db-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, errMsg, fmtDate, PageHeader, Pill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/skills")({
  head: () => ({
    meta: [
      { title: "Skills — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Gérez les compétences de vos agents : bibliothèque, création, import, versions.",
      },
      { property: "og:title", content: "Skills — MS AGENT STUDIO" },
      { property: "og:description", content: "Compétences de vos agents." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Skills,
});

type Skill = Row<"skills">;
interface Draft {
  id?: string;
  name: string;
  description: string;
  content: string;
  required_tools: string[];
  version: number;
  previous: string;
}

function Skills() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [history, setHistory] = useState<Skill | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);
  const { data: skills, isLoading } = useQuery({
    queryKey: ["skills"],
    queryFn: async () => (await db.from("skills").select("*").order("name")).data ?? [],
  });
  const { data: versions } = useQuery({
    queryKey: ["skill-versions", history?.id],
    enabled: !!history,
    queryFn: async () =>
      (
        await db
          .from("skill_versions")
          .select("*")
          .eq("skill_id", history?.id ?? "")
          .order("version", { ascending: false })
      ).data ?? [],
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["skills"] });
  const match = (s: Skill) =>
    !q.trim() || `${s.name} ${s.description} ${s.slug}`.toLowerCase().includes(q.toLowerCase());
  const mine = (skills ?? []).filter((s) => !s.is_builtin && match(s));
  const builtin = (skills ?? []).filter((s) => s.is_builtin && match(s));
  const findings: SkillFinding[] = draft ? scanSkill(draft.content) : [];

  async function saveDraft(d: Draft) {
    try {
      if (!d.name.trim() || !d.content.trim())
        throw new Error("Le nom et les instructions sont obligatoires.");
      if (d.id) {
        const changed = d.content !== d.previous;
        if (changed)
          await db
            .from("skill_versions")
            .insert({ skill_id: d.id, version: d.version, content: d.previous });
        const { error } = await db
          .from("skills")
          .update({
            name: d.name,
            description: d.description,
            content: d.content,
            required_tools: d.required_tools,
            version: changed ? d.version + 1 : d.version,
            updated_at: new Date().toISOString(),
          })
          .eq("id", d.id);
        if (error) throw error;
      } else {
        const { error } = await db.from("skills").insert({
          name: d.name,
          slug: slugify(d.name),
          description: d.description,
          content: d.content,
          required_tools: d.required_tools,
          source: "custom",
        });
        if (error) throw error;
      }
      toast.success("Skill enregistrée.");
      setDraft(null);
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  async function importFiles(files: FileList | null) {
    if (!files?.length) return;
    let ok = 0;
    let flagged = 0;
    for (const f of Array.from(files).slice(0, 50)) {
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      if (!/\.(md|markdown|txt|json)$/i.test(f.name) || f.size > 200_000) continue;
      try {
        const parsed = parseSkillFile(rel, await f.text());
        const risky = scanSkill(parsed.content).some((x) => x.level === "danger");
        if (risky) flagged++;
        // Une Skill importée arrive désactivée si l'analyse détecte un risque, et ses permissions déclarées ne sont jamais appliquées d'office.
        const { error } = await db
          .from("skills")
          .insert({ ...parsed, slug: slugify(parsed.name), source: "import", enabled: !risky });
        if (!error) ok++;
      } catch {
        /* fichier ignoré */
      }
    }
    refresh();
    if (!ok) toast.error("Aucune Skill valide trouvée (fichiers .md, .txt ou .json).");
    else
      toast[flagged ? "warning" : "success"](
        `${ok} Skill(s) importée(s).${flagged ? ` ${flagged} désactivée(s) : contenu à risque à vérifier.` : ""}`,
      );
  }

  const card = (s: Skill, i: number) => {
    const risks = scanSkill(s.content).filter((x) => x.level === "danger").length;
    return (
      <li
        key={s.id}
        className="glass animate-rise flex flex-col rounded-2xl p-4"
        style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold">{s.name}</h3>
            <p className="truncate font-mono text-[11px] text-muted-foreground">
              {s.slug} · v{s.version}
            </p>
          </div>
          {!s.is_builtin && (
            <Switch
              checked={s.enabled}
              aria-label={`Activer ${s.name}`}
              onCheckedChange={async (v) => {
                await db.from("skills").update({ enabled: v }).eq("id", s.id);
                refresh();
              }}
            />
          )}
        </div>
        <p className="mt-2 line-clamp-3 flex-1 text-sm text-muted-foreground">
          {s.description || s.content.slice(0, 140)}
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {s.required_tools.map((t) => (
            <Pill key={t} tone="info">
              Outil : {BUILTIN_TOOLS.find((b) => b.id === t)?.label ?? t}
            </Pill>
          ))}
          {s.source === "import" && <Pill>Importée</Pill>}
          {risks > 0 && (
            <Pill tone="error">
              <AlertTriangle className="size-3" /> {risks} alerte(s)
            </Pill>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {s.is_builtin ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setDraft({
                    name: s.name,
                    description: s.description,
                    content: s.content,
                    required_tools: s.required_tools,
                    version: 1,
                    previous: "",
                  })
                }
              >
                <Copy /> Personnaliser une copie
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setHistory(s)}>
                Lire
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setDraft({
                    id: s.id,
                    name: s.name,
                    description: s.description,
                    content: s.content,
                    required_tools: s.required_tools,
                    version: s.version,
                    previous: s.content,
                  })
                }
              >
                <Pencil /> Modifier
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setHistory(s)}>
                <History /> Versions
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                aria-label={`Supprimer ${s.name}`}
                onClick={async () => {
                  const { error } = await db.from("skills").delete().eq("id", s.id);
                  if (error) toast.error(error.message);
                  else toast.success("Skill supprimée.");
                  refresh();
                }}
              >
                <Trash2 />
              </Button>
            </>
          )}
        </div>
      </li>
    );
  };

  return (
    <>
      <PageHeader
        eyebrow="Capacités"
        title="Skills"
        description="Des consignes spécialisées que vous associez à vos agents. Une Skill décrit une méthode : elle ne peut ni s'accorder des outils ni contourner les confirmations."
        actions={
          <>
            <Button
              className="bg-brand tap border-0 text-primary-foreground"
              onClick={() =>
                setDraft({
                  name: "",
                  description: "",
                  content: "",
                  required_tools: [],
                  version: 1,
                  previous: "",
                })
              }
            >
              <Plus /> Créer une Skill
            </Button>
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <FileUp /> Importer un fichier
            </Button>
            <Button variant="outline" onClick={() => dirRef.current?.click()}>
              <FolderUp /> Importer un dossier
            </Button>
          </>
        }
      />
      <input
        ref={fileRef}
        type="file"
        accept=".md,.markdown,.txt,.json"
        multiple
        hidden
        onChange={(e) => {
          void importFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={dirRef}
        type="file"
        hidden
        multiple
        onChange={(e) => {
          void importFiles(e.target.files);
          e.target.value = "";
        }}
        {...({ webkitdirectory: "" } as Record<string, string>)}
      />
      <div className="relative mb-4 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="Rechercher une Skill"
          placeholder="Rechercher une Skill…"
          className="pl-9"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <Tabs defaultValue="mine">
        <TabsList>
          <TabsTrigger value="mine">Mes Skills ({mine.length})</TabsTrigger>
          <TabsTrigger value="lib">Bibliothèque ({builtin.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="mine" className="mt-4">
          {isLoading ? (
            <div className="skeleton-shimmer h-32 rounded-2xl" />
          ) : mine.length ? (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{mine.map(card)}</ul>
          ) : (
            <EmptyState
              icon={Sparkles}
              title="Aucune Skill personnelle"
              text="Créez la vôtre, importez un fichier ou personnalisez une Skill de la bibliothèque. Les Skills de la bibliothèque sont utilisables telles quelles par vos agents."
            />
          )}
        </TabsContent>
        <TabsContent value="lib" className="mt-4">
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{builtin.map(card)}</ul>
        </TabsContent>
      </Tabs>

      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Modifier la Skill" : "Nouvelle Skill"}</DialogTitle>
            <DialogDescription>
              {draft?.id
                ? `Version actuelle : v${draft.version}. Modifier les instructions crée une nouvelle version.`
                : "Décrivez une méthode de travail réutilisable."}
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void saveDraft(draft);
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="sn">Nom</Label>
                  <Input
                    id="sn"
                    required
                    maxLength={80}
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sd">Description courte</Label>
                  <Input
                    id="sd"
                    maxLength={300}
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sc">Instructions</Label>
                <Textarea
                  id="sc"
                  required
                  rows={12}
                  maxLength={40000}
                  className="font-mono text-xs"
                  value={draft.content}
                  onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                />
              </div>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">
                  Outils requis (information affichée ; l'autorisation se fait sur l'agent)
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {BUILTIN_TOOLS.map((t) => (
                    <label key={t.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={draft.required_tools.includes(t.id)}
                        onCheckedChange={(v) =>
                          setDraft({
                            ...draft,
                            required_tools: v
                              ? [...draft.required_tools, t.id]
                              : draft.required_tools.filter((x) => x !== t.id),
                          })
                        }
                      />
                      {t.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              {findings.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-warning/30 bg-warning/10 p-3">
                  <p className="flex items-center gap-2 text-sm font-medium text-warning">
                    <AlertTriangle className="size-4" /> Analyse du contenu
                  </p>
                  {findings.map((f) => (
                    <p
                      key={f.message}
                      className={`text-xs ${f.level === "danger" ? "text-destructive" : "text-muted-foreground"}`}
                    >
                      • {f.message}
                    </p>
                  ))}
                </div>
              )}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
                  Annuler
                </Button>
                <Button type="submit" className="bg-brand border-0 text-primary-foreground">
                  Enregistrer
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!history} onOpenChange={(o) => !o && setHistory(null)}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{history?.name}</DialogTitle>
            <DialogDescription>Version actuelle : v{history?.version}</DialogDescription>
          </DialogHeader>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-background/70 p-3 font-mono text-xs">
            {history?.content}
          </pre>
          {!history?.is_builtin &&
            (versions?.length ? (
              <ul className="space-y-2">
                {versions.map((v) => (
                  <li key={v.id} className="rounded-xl border border-border p-3">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span>
                        v{v.version} · {fmtDate(v.created_at)}
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={async () => {
                          if (!history) return;
                          await db.from("skill_versions").insert({
                            skill_id: history.id,
                            version: history.version,
                            content: history.content,
                          });
                          const { error } = await db
                            .from("skills")
                            .update({
                              content: v.content,
                              version: history.version + 1,
                              updated_at: new Date().toISOString(),
                            })
                            .eq("id", history.id);
                          if (error) toast.error(error.message);
                          else toast.success(`Version v${v.version} restaurée.`);
                          setHistory(null);
                          refresh();
                          void qc.invalidateQueries({ queryKey: ["skill-versions"] });
                        }}
                      >
                        Restaurer
                      </Button>
                    </div>
                    <pre className="mt-2 max-h-28 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">
                      {v.content}
                    </pre>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Aucune version antérieure.</p>
            ))}
        </DialogContent>
      </Dialog>
    </>
  );
}
