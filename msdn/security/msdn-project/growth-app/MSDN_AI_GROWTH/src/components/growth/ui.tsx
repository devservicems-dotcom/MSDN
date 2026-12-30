import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import { STATUS_LABELS } from "@/lib/growth/types";
import type { PostStatus } from "@/lib/growth/types";
import { cn } from "@/lib/utils";

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-4 shadow-panel sm:p-5", className)}>
      {title || action ? (
        <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          {title ? <h2 className="truncate font-display text-base font-semibold text-foreground">{title}</h2> : <span />}
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

const STATUS_STYLE: Record<PostStatus, string> = {
  DRAFT: "bg-muted text-muted-foreground",
  REVIEW: "bg-warning/15 text-warning",
  APPROVED: "bg-accent/15 text-accent",
  SCHEDULED: "bg-primary/20 text-accent",
  PUBLISHING: "bg-primary/20 text-accent",
  PUBLISHED: "bg-success/15 text-success",
  FAILED: "bg-destructive/15 text-destructive",
  CANCELLED: "bg-muted text-muted-foreground line-through",
};

export function StatusBadge({ status }: { status: PostStatus }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium", STATUS_STYLE[status])}>
      {STATUS_LABELS[status]}
    </span>
  );
}

export function Pill({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "good" | "bad" | "info" }) {
  const tones = {
    muted: "bg-muted text-muted-foreground",
    good: "bg-success/15 text-success",
    bad: "bg-destructive/15 text-destructive",
    info: "bg-primary/20 text-accent",
  };
  return <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium", tones[tone])}>{children}</span>;
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center">
      <Inbox className="h-7 w-7 text-muted-foreground" aria-hidden />
      <p className="font-medium text-foreground">{title}</p>
      {hint ? <p className="max-w-md text-sm text-muted-foreground">{hint}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Loading({ label = "Chargement…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {label}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : "Une erreur est survenue.";
  return (
    <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-foreground">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
      <p className="min-w-0">{message}</p>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium text-foreground">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

export function formatDate(value: number | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

/** Valeur pour un champ datetime-local à partir d'un instant. */
export function toLocalInput(value: number): string {
  const date = new Date(value - new Date(value).getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
}

function inline(text: string, keyPrefix: string): Array<ReactNode> {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={`${keyPrefix}-${index}`} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={`${keyPrefix}-${index}`} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{part.slice(1, -1)}</code>;
    return part;
  });
}

/** Affichage simple du texte IA : titres, listes, gras. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const lines = text.split("\n");
  return (
    <div className={cn("space-y-1.5 text-sm leading-relaxed text-foreground/90", className)}>
      {lines.map((line, index) => {
        const key = `l-${index}`;
        const trimmed = line.trim();
        if (trimmed === "") return <div key={key} className="h-1.5" />;
        const heading = /^#{1,4}\s+(.*)$/.exec(trimmed);
        if (heading) return <p key={key} className="pt-2 font-display text-base font-semibold text-foreground">{inline(heading[1] ?? "", key)}</p>;
        const bullet = /^[-•*]\s+(.*)$/.exec(trimmed);
        if (bullet) return <p key={key} className="flex gap-2 pl-1"><span className="text-accent">•</span><span className="min-w-0">{inline(bullet[1] ?? "", key)}</span></p>;
        const numbered = /^(\d+)[.)]\s+(.*)$/.exec(trimmed);
        if (numbered) return <p key={key} className="flex gap-2 pl-1"><span className="font-medium text-accent">{numbered[1]}.</span><span className="min-w-0">{inline(numbered[2] ?? "", key)}</span></p>;
        return <p key={key} className="whitespace-pre-wrap break-words">{inline(line, key)}</p>;
      })}
    </div>
  );
}
