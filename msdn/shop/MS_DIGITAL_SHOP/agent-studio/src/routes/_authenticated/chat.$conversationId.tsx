import { useEffect, useRef, useState, type ReactElement } from "react";
import type { Components } from "react-markdown";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  Bot,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  FolderOpen,
  ListChecks,
  Loader2,
  Paperclip,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  Shuffle,
  Square,
  SquareTerminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { streamChat, uploadToProject, type UploadedFile } from "@/lib/client-actions";
import type { AgentEvent } from "@/lib/core/engine";
import { FAILURE_CATEGORY_LABELS, type FailureCategory } from "@/lib/core/failover";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { errMsg, fmtBytes, fmtDate, Pill, StatusPill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/chat/$conversationId")({
  head: () => ({
    meta: [
      { title: "Chat — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Conversation avec un agent : plan, étapes, outils et fichiers produits.",
      },
      { property: "og:title", content: "Chat — MS AGENT STUDIO" },
      { property: "og:description", content: "Chat d'un agent." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Chat,
});

interface ToolView {
  id: string;
  label: string;
  name: string;
  args: string;
  ok?: boolean;
  summary?: string;
}
interface SwitchView {
  from: string;
  to: string;
  reason: string;
  category: FailureCategory;
}
interface Phase {
  kind: "thinking" | "writing" | "tool";
  label: string;
  since: number;
}
interface Live {
  draft: string;
  phase: Phase | null;
  switches: SwitchView[];
  tools: ToolView[];
  plan: { title: string; status: string }[];
  notices: string[];
  model: string;
  confirm: Extract<AgentEvent, { type: "confirm" }> | null;
  taskId: string | null;
  error: string | null;
}
const EMPTY: Live = {
  draft: "",
  phase: null,
  switches: [],
  tools: [],
  plan: [],
  notices: [],
  model: "",
  confirm: null,
  taskId: null,
  error: null,
};
const STEP_ICON: Record<string, ReactElement> = {
  todo: <CircleDashed className="size-3.5 text-muted-foreground" />,
  running: <Loader2 className="size-3.5 animate-spin text-electric" />,
  done: <Check className="size-3.5 text-success" />,
  failed: <X className="size-3.5 text-destructive" />,
  blocked: <AlertTriangle className="size-3.5 text-warning" />,
  waiting: <CircleDashed className="size-3.5 text-warning" />,
};
const STEP_LABEL: Record<string, string> = {
  todo: "À faire",
  running: "En cours",
  done: "Réussi",
  failed: "Échoué",
  blocked: "Bloqué",
  waiting: "En attente",
};

/** Les liens internes (/agents, /chat/…) s'ouvrent sans recharger l'application ; les liens externes dans un nouvel onglet. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mdComponents(navigate: (o: any) => unknown): Components {
  return {
    a: ({ href, children }) => {
      const internal = !!href && href.startsWith("/") && !href.startsWith("//");
      return internal ? (
        <a
          href={href}
          className="text-electric underline underline-offset-2"
          onClick={(e) => {
            e.preventDefault();
            void navigate({ to: href as never });
          }}
        >
          {children}
        </a>
      ) : (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-electric underline underline-offset-2"
        >
          {children}
        </a>
      );
    },
  };
}

function ToolCard({ t }: { t: ToolView }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="animate-rise rounded-xl border border-border bg-surface/60 text-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 p-2.5 text-left"
      >
        {t.ok === undefined ? (
          <Loader2 className="size-3.5 animate-spin text-electric" />
        ) : t.ok ? (
          <Check className="size-3.5 text-success" />
        ) : (
          <X className="size-3.5 text-destructive" />
        )}
        <span className="truncate font-medium">
          <Wrench className="mr-1 inline size-3 text-muted-foreground" />
          {t.label}
        </span>
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
      </button>
      {open && (
        <div className="space-y-2 border-t border-border p-2.5">
          <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-muted-foreground">
            {t.args}
          </pre>
          {t.summary !== undefined && (
            <pre
              className={`max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-background/70 p-2 font-mono text-[11px] ${t.ok ? "" : "text-destructive"}`}
            >
              {t.summary}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

/** Ligne d'activité : ce que fait l'agent en ce moment, et depuis combien de temps. */
function Working({ agent, phase }: { agent: string; phase: Phase | null }) {
  const since = phase?.since ?? 0;
  const [now, setNow] = useState(since);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  const secs = phase ? Math.max(0, Math.round((now - since) / 1000)) : 0;
  const what = !phase
    ? `${agent} travaille…`
    : phase.kind === "thinking"
      ? `${phase.label} réfléchit…`
      : phase.kind === "writing"
        ? `${phase.label} écrit la réponse…`
        : `Outil en cours : ${phase.label}`;
  return (
    <div className="px-1 text-xs text-muted-foreground" role="status" data-testid="working">
      <p className="flex flex-wrap items-center gap-1.5">
        <span className="typing-dot" />
        <span className="typing-dot" style={{ animationDelay: "0.15s" }} />
        <span className="typing-dot" style={{ animationDelay: "0.3s" }} />
        <span className="ml-1 min-w-0 break-words">{what}</span>
        {phase && <span className="tabular-nums text-foreground">{secs} s</span>}
      </p>
      {phase?.kind === "thinking" && secs >= 15 && (
        <p className="mt-1 text-warning">
          Ce modèle met du temps. S'il ne répond pas, l'agent passe automatiquement au modèle
          suivant.
        </p>
      )}
    </div>
  );
}

function SwitchNote({ s }: { s: SwitchView }) {
  return (
    <div
      className="animate-rise grid grid-cols-[auto_minmax(0,1fr)] gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs"
      data-testid="model-switch"
    >
      <Shuffle className="mt-0.5 size-3.5 text-warning" />
      <div className="min-w-0">
        <p className="font-medium">Changement automatique de modèle</p>
        <p className="break-words text-muted-foreground">
          <span className="font-mono">{s.from}</span> →{" "}
          <span className="font-mono text-foreground">{s.to}</span>
        </p>
        <p className="text-muted-foreground">
          Raison : {s.reason} ({(FAILURE_CATEGORY_LABELS[s.category] ?? "Erreur").toLowerCase()}).
          Le contexte, les consignes et les outils sont conservés.
        </p>
      </div>
    </div>
  );
}
function readSwitches(v: unknown): SwitchView[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const o = (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;
    const c = o["category"];
    return typeof o["from"] === "string" &&
      typeof o["to"] === "string" &&
      typeof o["reason"] === "string"
      ? [
          {
            from: o["from"],
            to: o["to"],
            reason: o["reason"],
            category: (c === "configuration" || c === "request"
              ? c
              : "temporary") as FailureCategory,
          },
        ]
      : [];
  });
}

function Chat() {
  const { conversationId } = Route.useParams();
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [atts, setAtts] = useState<UploadedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [running, setRunning] = useState(false);
  const [live, setLive] = useState<Live>(EMPTY);
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [panel, setPanel] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["chat", conversationId],
    queryFn: async () => {
      const { data: conv } = await db
        .from("conversations")
        .select("*")
        .eq("id", conversationId)
        .maybeSingle();
      if (!conv) return null;
      const [{ data: agent }, { data: messages }, { data: tasks }, { data: project }] =
        await Promise.all([
          db
            .from("agents")
            .select("id,name,avatar,role,runner_id,tools,archived")
            .eq("id", conv.agent_id)
            .maybeSingle(),
          db
            .from("messages")
            .select("*")
            .eq("conversation_id", conversationId)
            .order("created_at")
            .limit(300),
          db
            .from("tasks")
            .select("id,title,status,error,model_used,started_at,finished_at,usage")
            .eq("conversation_id", conversationId)
            .order("started_at", { ascending: false })
            .limit(30),
          conv.project_id
            ? db.from("projects").select("id,name").eq("id", conv.project_id).maybeSingle()
            : Promise.resolve({ data: null }),
        ]);
      return { conv, agent, messages: messages ?? [], tasks: tasks ?? [], project };
    },
  });
  const lastTask = data?.tasks[0];
  const { data: taskDetail } = useQuery({
    queryKey: ["task-detail", lastTask?.id, lastTask?.status, panel],
    enabled: !!lastTask && panel,
    refetchInterval: running ? 3000 : false,
    queryFn: async () => {
      const [{ data: steps }, { data: logs }] = await Promise.all([
        db
          .from("task_steps")
          .select("*")
          .eq("task_id", lastTask?.id ?? "")
          .order("idx"),
        db
          .from("task_logs")
          .select("*")
          .eq("task_id", lastTask?.id ?? "")
          .order("created_at")
          .limit(300),
      ]);
      return { steps: steps ?? [], logs: logs ?? [] };
    },
  });
  const { data: recentFiles } = useQuery({
    queryKey: ["chat-files", data?.project?.id, lastTask?.status],
    enabled: !!data?.project && panel,
    queryFn: async () =>
      (
        await db
          .from("project_files")
          .select("id,path,size,mime,updated_at")
          .eq("project_id", data?.project?.id ?? "")
          .eq("updated_by", "agent")
          .order("updated_at", { ascending: false })
          .limit(15)
      ).data ?? [],
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [
    data?.messages.length,
    live.tools.length,
    live.plan,
    live.confirm,
    live.draft.length,
    live.phase?.kind,
    pendingUser,
  ]);
  useEffect(() => () => abortRef.current?.abort(), []);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["chat", conversationId] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  async function run(body: Record<string, unknown>, keepLive = false) {
    setRunning(true);
    if (!keepLive) setLive(EMPTY);
    else setLive((l) => ({ ...l, confirm: null, error: null }));
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await streamChat(
        { conversationId, ...body },
        (ev) => {
          setLive((l) => {
            switch (ev.type) {
              case "task":
                return { ...l, taskId: ev.taskId };
              case "model":
                return { ...l, model: ev.label };
              case "thinking":
                return {
                  ...l,
                  model: ev.label,
                  draft: "",
                  phase: { kind: "thinking", label: ev.label, since: Date.now() },
                };
              case "delta":
                return {
                  ...l,
                  draft: l.draft + ev.content,
                  phase:
                    l.phase?.kind === "writing"
                      ? l.phase
                      : { kind: "writing", label: l.model || "Le modèle", since: Date.now() },
                };
              case "model_switch":
                return {
                  ...l,
                  model: ev.to,
                  draft: "",
                  switches: [
                    ...l.switches,
                    { from: ev.from, to: ev.to, reason: ev.reason, category: ev.category },
                  ],
                };
              case "notice":
                return { ...l, notices: [...l.notices, ev.message] };
              case "plan":
                return { ...l, plan: ev.steps };
              case "tool_start":
                return {
                  ...l,
                  draft: "",
                  phase: { kind: "tool", label: ev.label, since: Date.now() },
                  tools: [...l.tools, { id: ev.id, label: ev.label, name: ev.name, args: ev.args }],
                };
              case "tool_end":
                return {
                  ...l,
                  phase: null,
                  tools: l.tools.map((t) =>
                    t.id === ev.id ? { ...t, ok: ev.ok, summary: ev.summary } : t,
                  ),
                };
              case "confirm":
                return { ...l, confirm: ev };
              case "error":
                return { ...l, draft: "", error: ev.message };
              default:
                return l;
            }
          });
          if (ev.type === "text" || ev.type === "done") {
            setPendingUser(null);
            refresh();
          }
        },
        ctrl.signal,
      );
    } catch (e) {
      setLive((l) =>
        ctrl.signal.aborted ? { ...l, draft: "" } : { ...l, draft: "", error: errMsg(e) },
      );
    } finally {
      setRunning(false);
      setPendingUser(null);
      abortRef.current = null;
      refresh();
    }
  }
  function send() {
    const t = text.trim();
    if ((!t && !atts.length) || running) return;
    setPendingUser(t || "(pièces jointes)");
    setText("");
    const a = atts;
    setAtts([]);
    void run({ text: t, attachments: a });
  }
  async function stop() {
    abortRef.current?.abort();
    const id = live.taskId ?? lastTask?.id;
    if (id)
      await db
        .from("tasks")
        .update({
          status: "cancelled",
          error: "Tâche arrêtée par l'utilisateur.",
          finished_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("status", "running");
    toast.message("Tâche arrêtée.");
    refresh();
  }
  async function attach(list: FileList | null) {
    if (!list?.length || !user || !data?.project) return;
    setUploading(true);
    for (const f of Array.from(list).slice(0, 12)) {
      try {
        const up = await uploadToProject(data.project.id, user.id, f, "pieces-jointes");
        setAtts((a) => [...a.filter((x) => x.path !== up.path), up]);
      } catch (e) {
        toast.error(errMsg(e));
      }
    }
    setUploading(false);
  }

  if (isLoading)
    return (
      <div className="p-6">
        <div className="skeleton-shimmer h-64 rounded-2xl" />
      </div>
    );
  if (!data)
    return (
      <p className="p-8 text-center text-muted-foreground">
        Conversation introuvable.{" "}
        <Link to="/chat" className="text-electric underline">
          Retour
        </Link>
      </p>
    );
  const { agent, messages, project } = data;
  const resumable =
    !running && lastTask && ["cancelled", "failed", "blocked"].includes(lastTask.status);
  const waiting = !running && lastTask?.status === "waiting";
  const lastMsg = messages[messages.length - 1];
  // Le brouillon reçu en direct s'efface dès que le message enregistré correspondant est affiché.
  const draft =
    live.draft.trim() &&
    !(lastMsg?.role === "assistant" && lastMsg.content.trim() === live.draft.trim())
      ? live.draft
      : "";
  const showLive =
    running ||
    !!draft ||
    live.tools.length > 0 ||
    live.plan.length > 0 ||
    live.notices.length > 0 ||
    !!live.error ||
    !!live.confirm;

  return (
    <div className="flex h-[calc(100dvh-57px)] flex-col lg:h-dvh">
      <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-border bg-background/70 px-3 py-2.5 backdrop-blur-xl sm:px-5">
        <Button asChild variant="ghost" size="icon" aria-label="Retour aux conversations">
          <Link to="/chat">
            <ArrowLeft />
          </Link>
        </Button>
        <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5">
          <span
            className={`grid size-9 place-items-center rounded-xl bg-primary/20 text-lg ${running ? "animate-pulse-ring" : ""}`}
            aria-hidden
          >
            <Bot className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold">{agent?.name ?? "Agent supprimé"}</h1>
            <p className="truncate text-[11px] text-muted-foreground">
              {running ? live.model || "Démarrage…" : data.conv.title}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => setPanel(true)}>
            <SquareTerminal /> <span className="hidden sm:inline">Tâches et journal</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Supprimer la conversation"
            onClick={async () => {
              if (!window.confirm("Supprimer cette conversation et ses tâches ?")) return;
              await db.from("conversations").delete().eq("id", conversationId);
              void navigate({ to: "/chat" });
            }}
          >
            <Trash2 />
          </Button>
        </div>
      </header>
      {running && (
        <div
          className="progress-sweep h-0.5 bg-muted"
          role="progressbar"
          aria-label="Mission en cours"
        />
      )}

      <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-5">
        <div className="mx-auto max-w-3xl space-y-4">
          {!messages.length && !pendingUser && !showLive && (
            <div className="animate-rise py-10 text-center">
              <div className="animate-float mx-auto grid size-16 place-items-center rounded-2xl bg-primary/20 text-3xl">
                {agent?.avatar}
              </div>
              <h2 className="mt-4 text-lg font-semibold">Que doit faire {agent?.name} ?</h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                Décrivez votre mission. L'agent planifie, utilise uniquement les outils que vous lui
                avez autorisés, et vous demande votre accord avant toute action sensible.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {[
                  "Analyse les fichiers de ce projet et résume leur rôle.",
                  "Crée une page web de présentation dans le projet.",
                  "Rédige un README pour ce projet.",
                ].map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="tap rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground hover:border-electric/50 hover:text-foreground"
                    onClick={() => setText(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m) => {
            const meta = (
              typeof m.meta === "object" && m.meta !== null && !Array.isArray(m.meta) ? m.meta : {}
            ) as Record<string, unknown>;
            const files = Array.isArray(meta["attachments"])
              ? (meta["attachments"] as { path?: string }[])
              : [];
            return m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <div className="bg-brand max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm text-primary-foreground shadow-glow">
                  <p className="whitespace-pre-wrap break-words">{m.content}</p>
                  {files.length > 0 && (
                    <p className="mt-1.5 flex flex-wrap gap-1">
                      {files.map((f) => (
                        <span
                          key={f.path}
                          className="rounded-full bg-background/25 px-2 py-0.5 text-[11px]"
                        >
                          <Paperclip className="mr-1 inline size-3" />
                          {f.path?.split("/").pop()}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div
                key={m.id}
                className="glass max-w-[92%] rounded-2xl rounded-bl-md px-4 py-3 text-sm"
              >
                <div className="prose-chat break-words">
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents(navigate)}>
                    {m.content}
                  </ReactMarkdown>
                </div>
              </div>
            );
          })}
          {pendingUser && (
            <div className="flex justify-end">
              <div className="bg-brand max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm text-primary-foreground opacity-80">
                <p className="whitespace-pre-wrap break-words">{pendingUser}</p>
              </div>
            </div>
          )}

          {showLive && (
            <div className="space-y-2">
              {live.plan.length > 0 && (
                <div className="glass animate-rise rounded-2xl p-3">
                  <p className="mb-2 flex items-center gap-2 text-xs font-semibold">
                    <ListChecks className="size-4 text-electric" /> Plan
                  </p>
                  <ol className="space-y-1.5">
                    {live.plan.map((s, i) => (
                      <li
                        key={i}
                        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-sm"
                      >
                        {STEP_ICON[s.status] ?? STEP_ICON["todo"]}
                        <span className={s.status === "done" ? "text-muted-foreground" : ""}>
                          {s.title}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {STEP_LABEL[s.status] ?? s.status}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              {live.notices.map((n, i) => (
                <p
                  key={i}
                  className="animate-rise rounded-xl border border-border bg-surface/50 px-3 py-2 text-xs text-muted-foreground"
                >
                  {n}
                </p>
              ))}
              {live.tools.map((t) => (
                <ToolCard key={t.id} t={t} />
              ))}
              {draft && (
                <div
                  className="glass max-w-[92%] rounded-2xl rounded-bl-md px-4 py-3 text-sm"
                  data-testid="live-draft"
                >
                  <div className="prose-chat break-words">
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents(navigate)}>
                      {draft}
                    </ReactMarkdown>
                  </div>
                </div>
              )}
              {running && !live.confirm && (
                <Working agent={agent?.name ?? "L'agent"} phase={live.phase} />
              )}
              {live.error && (
                <div className="animate-rise flex gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                  <p className="whitespace-pre-wrap break-words">{live.error}</p>
                </div>
              )}
            </div>
          )}

          {(live.confirm || waiting) && !running && (
            <div className="animate-rise rounded-2xl border border-warning/40 bg-warning/10 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <ShieldAlert className="size-4 text-warning" /> Votre accord est nécessaire
              </p>
              {live.confirm ? (
                <ul className="mt-2 space-y-2">
                  {live.confirm.items.map((it) => (
                    <li key={it.id} className="rounded-lg bg-background/60 p-2 text-xs">
                      <p className="font-medium">{it.label}</p>
                      <p className="text-muted-foreground">{it.reason}</p>
                      <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]">
                        {it.args}
                      </pre>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  Une action sensible de la dernière tâche attend votre décision. Le détail figure
                  dans « Tâches et journal ».
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="bg-brand border-0 text-primary-foreground"
                  onClick={() =>
                    void run(
                      {
                        resume: {
                          taskId: live.confirm?.taskId ?? lastTask?.id,
                          decision: "approve",
                        },
                      },
                      true,
                    )
                  }
                >
                  <Check /> Autoriser
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void run(
                      {
                        resume: {
                          taskId: live.confirm?.taskId ?? lastTask?.id,
                          decision: "reject",
                        },
                      },
                      true,
                    )
                  }
                >
                  <X /> Refuser
                </Button>
              </div>
            </div>
          )}
          {resumable && !live.confirm && (
            <div className="animate-rise grid gap-2 rounded-2xl border border-border bg-surface/60 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0">
                <p className="flex items-center gap-2">
                  <StatusPill status={lastTask.status} />
                  <span className="truncate">{lastTask.title}</span>
                </p>
                {lastTask.error && (
                  <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-xs text-muted-foreground">
                    {lastTask.error}
                  </p>
                )}
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void run({ resume: { taskId: lastTask.id, decision: "continue" } })}
              >
                <RefreshCw /> Reprendre la tâche
              </Button>
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      <footer className="border-t border-border bg-background/80 px-3 py-3 backdrop-blur-xl sm:px-5">
        <div className="mx-auto max-w-3xl">
          {atts.length > 0 && (
            <ul className="mb-2 flex flex-wrap gap-1.5">
              {atts.map((a) => (
                <li key={a.path}>
                  <Pill tone="info">
                    <Paperclip className="size-3" />
                    {a.path.split("/").pop()} · {fmtBytes(a.size)}
                    <button
                      type="button"
                      aria-label={`Retirer ${a.path}`}
                      onClick={() => setAtts(atts.filter((x) => x.path !== a.path))}
                    >
                      <X className="size-3" />
                    </button>
                  </Pill>
                </li>
              ))}
            </ul>
          )}
          <form
            className="glass grid grid-cols-[auto_minmax(0,1fr)_auto] items-end gap-2 rounded-2xl p-2"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              accept="image/*,audio/*,video/*,.zip,.pdf,.txt,.md,.json,.csv,.js,.ts,.tsx,.jsx,.py,.html,.css,.yml,.yaml,.toml,.sql,.srt,.vtt,*/*"
              onChange={(e) => {
                void attach(e.target.files);
                e.target.value = "";
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={uploading || !project}
              aria-label="Joindre des fichiers"
              title={
                project
                  ? "Images, ZIP, code, documents, audio, vidéo (enregistrés dans le projet)"
                  : "Aucun projet associé"
              }
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? <Loader2 className="animate-spin" /> : <Paperclip />}
            </Button>
            <Textarea
              aria-label="Votre message"
              rows={1}
              placeholder={agent?.archived ? "Agent archivé" : "Décrivez votre mission…"}
              disabled={agent?.archived || !agent}
              className="max-h-40 min-h-9 resize-none border-0 bg-transparent px-1 shadow-none focus-visible:ring-0"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            {running ? (
              <Button
                type="button"
                size="icon"
                variant="destructive"
                aria-label="Arrêter la tâche"
                onClick={() => void stop()}
              >
                <Square />
              </Button>
            ) : (
              <Button
                type="submit"
                size="icon"
                disabled={(!text.trim() && !atts.length) || !agent || agent.archived}
                aria-label="Envoyer"
                className="bg-brand tap border-0 text-primary-foreground"
              >
                <Send />
              </Button>
            )}
          </form>
          {project && (
            <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
              Projet :{" "}
              <Link
                to="/projects/$projectId"
                params={{ projectId: project.id }}
                className="text-electric hover:underline"
              >
                {project.name}
              </Link>
              {!agent?.runner_id && agent?.tools.includes("terminal")
                ? " · terminal non connecté"
                : ""}
            </p>
          )}
        </div>
      </footer>

      <Sheet open={panel} onOpenChange={setPanel}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>Tâches et journal</SheetTitle>
            <SheetDescription>
              Étapes, outils utilisés, sorties du terminal et fichiers produits, sans quitter le
              chat.
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-5 px-4 pb-6">
            <section>
              <h3 className="mb-2 text-sm font-semibold">Tâches de cette conversation</h3>
              {data.tasks.length ? (
                <ul className="space-y-1.5">
                  {data.tasks.map((t) => (
                    <li key={t.id} className="rounded-xl border border-border p-2.5 text-xs">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                        <span className="truncate text-sm">{t.title}</span>
                        <StatusPill status={t.status} />
                      </div>
                      <p className="mt-1 truncate text-muted-foreground">
                        {fmtDate(t.started_at)}
                        {t.model_used ? ` · ${t.model_used}` : ""}
                      </p>
                      {t.error && <p className="mt-1 text-destructive">{t.error}</p>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Aucune tâche.</p>
              )}
            </section>
            {!!taskDetail?.steps.length && (
              <section>
                <h3 className="mb-2 text-sm font-semibold">Étapes de la dernière tâche</h3>
                <ol className="space-y-1.5">
                  {taskDetail.steps.map((s) => (
                    <li
                      key={s.id}
                      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-sm"
                    >
                      {STEP_ICON[s.status] ?? STEP_ICON["todo"]}
                      <span>{s.title}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {STEP_LABEL[s.status] ?? s.status}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <SquareTerminal className="size-4 text-electric" /> Journal et terminal
              </h3>
              {taskDetail?.logs.length ? (
                <pre className="max-h-80 overflow-auto rounded-xl bg-background/80 p-3 font-mono text-[11px] leading-relaxed">
                  {taskDetail.logs.map((l) => (
                    <div
                      key={l.id}
                      className={
                        l.level === "error"
                          ? "text-destructive"
                          : l.level === "warn"
                            ? "text-warning"
                            : ""
                      }
                    >
                      <span className="text-muted-foreground">
                        {new Date(l.created_at).toLocaleTimeString("fr-FR")}{" "}
                      </span>
                      {l.message}
                    </div>
                  ))}
                </pre>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Aucune entrée.{" "}
                  {agent?.runner_id
                    ? ""
                    : "Le terminal n'est disponible que si un environnement d'exécution est connecté à l'agent."}
                </p>
              )}
            </section>
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <FolderOpen className="size-4 text-electric" /> Fichiers produits par l'agent
              </h3>
              {recentFiles?.length && project ? (
                <ul className="space-y-1.5">
                  {recentFiles.map((f) => (
                    <li key={f.id}>
                      <Link
                        to="/projects/$projectId"
                        params={{ projectId: project.id }}
                        search={{ file: f.path }}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-border p-2.5 text-xs hover:border-electric/40"
                      >
                        <span className="truncate font-mono">{f.path}</span>
                        <span className="text-muted-foreground">{fmtBytes(f.size)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Aucun fichier produit pour l'instant.
                </p>
              )}
              {project && (
                <Button asChild size="sm" variant="outline" className="mt-3">
                  <Link to="/projects/$projectId" params={{ projectId: project.id }}>
                    <Play /> Ouvrir le projet (aperçu, téléchargement, export ZIP)
                  </Link>
                </Button>
              )}
            </section>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
