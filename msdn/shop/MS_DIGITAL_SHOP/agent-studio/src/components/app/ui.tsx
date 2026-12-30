import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <header className="animate-rise mb-6 grid grid-cols-[minmax(0,1fr)] gap-4 sm:flex sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-electric">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

/** État vide illustré : orbite animée autour de l'icône. */
export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="glass animate-rise flex flex-col items-center rounded-2xl px-6 py-12 text-center">
      <div className="relative mb-5 grid size-24 place-items-center">
        <div className="animate-orbit absolute inset-0 rounded-full border border-dashed border-electric/40">
          <span className="absolute -top-1 left-1/2 size-2 -translate-x-1/2 rounded-full bg-electric" />
        </div>
        <div className="absolute inset-3 rounded-full bg-primary/15 blur-md" />
        <div className="animate-float bg-brand relative grid size-14 place-items-center rounded-2xl shadow-glow">
          <Icon className="size-6 text-primary-foreground" />
        </div>
      </div>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1.5 max-w-md text-sm text-muted-foreground">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  ok: "bg-success/15 text-success border-success/30",
  warn: "bg-warning/15 text-warning border-warning/30",
  error: "bg-destructive/15 text-destructive border-destructive/30",
  info: "bg-electric/15 text-electric border-electric/30",
  muted: "bg-muted text-muted-foreground border-border",
};
export function Pill({
  tone = "muted",
  children,
  className,
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export const TASK_STATUS: Record<string, { label: string; tone: keyof typeof TONES }> = {
  todo: { label: "À faire", tone: "muted" },
  running: { label: "En cours", tone: "info" },
  waiting: { label: "En attente", tone: "warn" },
  success: { label: "Réussi", tone: "ok" },
  done: { label: "Réussi", tone: "ok" },
  failed: { label: "Échoué", tone: "error" },
  blocked: { label: "En pause", tone: "warn" },
  cancelled: { label: "Arrêté", tone: "muted" },
};
export function StatusPill({ status }: { status: string }) {
  const s = TASK_STATUS[status] ?? { label: status, tone: "muted" as const };
  return (
    <Pill tone={s.tone}>
      {status === "running" && (
        <span className="animate-pulse-ring size-1.5 rounded-full bg-electric" />
      )}
      {s.label}
    </Pill>
  );
}

export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <div
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
      aria-busy="true"
      aria-label="Chargement"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton-shimmer h-36 rounded-2xl" />
      ))}
    </div>
  );
}

export function Monogram({ text, className }: { text: string; className?: string }) {
  return (
    <span
      className={cn(
        "font-display grid size-11 shrink-0 place-items-center rounded-xl border border-electric/30 bg-primary/20 text-sm font-bold text-electric",
        className,
      )}
    >
      {text}
    </span>
  );
}

export function Section({
  title,
  hint,
  children,
  actions,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="glass animate-rise rounded-2xl p-4 sm:p-5">
      <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{title}</h2>
          {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} Ko`;
  return `${(n / 1024 / 1024).toFixed(1)} Mo`;
}
export function errMsg(e: unknown): string {
  const m =
    e instanceof Error
      ? e.message
      : typeof e === "object" && e !== null && "message" in e
        ? String((e as { message: unknown }).message)
        : "Erreur inattendue.";
  const limit = /PLAN_LIMIT: (.*)/.exec(m);
  return limit?.[1] ? `${limit[1]}. Consultez la page Abonnements.` : m;
}
