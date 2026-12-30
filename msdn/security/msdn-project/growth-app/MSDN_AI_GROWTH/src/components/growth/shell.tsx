import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bot,
  CalendarClock,
  Clapperboard,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PenLine,
  ScrollText,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ApiError, signOutFounder } from "@/lib/growth/client";
import type { AppStatus } from "@/lib/growth/types";

import { useAuth } from "./auth";
import { useAction } from "./hooks";
import { Loading } from "./ui";

const NAV = [
  { to: "/app", label: "Tableau de bord", icon: LayoutDashboard, exact: true },
  { to: "/app/assistant", label: "Assistant IA", icon: Sparkles, exact: false },
  { to: "/app/formations", label: "Formations", icon: GraduationCap, exact: false },
  { to: "/app/publications", label: "Publications", icon: Send, exact: false },
  { to: "/app/planificateur", label: "Planificateur IA", icon: CalendarClock, exact: false },
  { to: "/app/contenus", label: "Contenus", icon: PenLine, exact: false },
  { to: "/app/motion", label: "Vidéo animée Pro", icon: Clapperboard, exact: false },
  { to: "/app/marketing", label: "Marketing", icon: Megaphone, exact: false },
  { to: "/app/telegram", label: "Telegram", icon: Bot, brandIcon: "/growth/icons/platform-logos/telegram.svg", exact: false },
  { to: "/app/bibliotheque", label: "Bibliothèque", icon: FolderOpen, exact: false },
  { to: "/app/journal", label: "Journal", icon: ScrollText, exact: false },
  { to: "/app/parametres", label: "Paramètres", icon: Settings, exact: false },
] as const;

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <img
        src="/growth/icons/msdn-growth-logo.png"
        alt="Logo MSDN AI Growth"
        width={44}
        height={44}
        decoding="async"
        className="h-11 w-11 shrink-0 rounded-xl object-contain shadow-glow"
      />
      {compact ? null : (
        <span className="min-w-0 leading-tight">
          <span className="block truncate font-display text-sm font-semibold text-foreground">
            MSDN AI GROWTH
          </span>
          <span className="block truncate text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
            MS Digital Network
          </span>
        </span>
      )}
    </div>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="grid gap-1" aria-label="Navigation principale">
      {NAV.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          activeOptions={{ exact: item.exact }}
          {...(onNavigate ? { onClick: onNavigate } : {})}
          className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground data-[status=active]:bg-primary/20 data-[status=active]:text-foreground"
        >
          {"brandIcon" in item ? (
            <img src={item.brandIcon} alt="" width={18} height={18} loading="lazy" decoding="async" className="h-[18px] w-[18px] shrink-0 object-contain" />
          ) : (
            <item.icon
              className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-accent group-data-[status=active]:text-accent"
              aria-hidden
            />
          )}
          <span className="truncate">{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}

function SetupBanner({ status }: { status: AppStatus }) {
  const missing: Array<string> = [];
  if (!status.firebaseAdmin)
    missing.push("Firebase Realtime Database (FIREBASE_SERVICE_ACCOUNT_JSON)");
  if (!status.telegramToken) missing.push("le bot Telegram (TELEGRAM_BOT_TOKEN)");
  if (status.aiProvider === "none") missing.push("l’IA (GROQ_API_KEY, GEMINI_API_KEY ou LOVABLE_API_KEY)");
  if (!status.cloudinary)
    missing.push("Cloudinary (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET)");
  if (missing.length === 0) return null;
  return (
    <div className="mb-5 flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
      <p className="min-w-0 text-foreground">
        Configuration à terminer : {missing.join(", ")}.{" "}
        <Link
          to="/app/parametres"
          className="font-semibold text-accent underline-offset-4 hover:underline"
        >
          Voir les étapes
        </Link>
      </p>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const status = useAction<AppStatus>("status");

  useEffect(() => {
    if (ready && user === null) void navigate({ to: "/" });
  }, [ready, user, navigate]);

  if (!ready || user === null) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background">
        <Loading label="Vérification de la session…" />
      </div>
    );
  }

  const denied =
    status.error instanceof ApiError &&
    (status.error.code === "NOT_FOUNDER" || status.error.status === 403);
  if (denied) {
    return (
      <div className="app-backdrop grid min-h-dvh place-items-center bg-background px-4">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-panel">
          <ShieldAlert className="mx-auto h-9 w-9 text-destructive" aria-hidden />
          <h1 className="mt-3 font-display text-xl font-semibold text-foreground">
            Accès réservé au Fondateur
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Le compte {user.email} n’est pas autorisé. Cette plateforme est privée et réservée au
            Fondateur de MS DIGITAL NETWORK.
          </p>
          <Button className="mt-5 w-full" variant="secondary" onClick={() => void signOutFounder()}>
            Se déconnecter
          </Button>
        </div>
      </div>
    );
  }

  const account = (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-sidebar-border bg-sidebar-accent/40 p-3">
      <div className="min-w-0">
        <p className="truncate text-xs text-muted-foreground">Fondateur</p>
        <p className="truncate text-sm font-medium text-foreground">{user.email}</p>
      </div>
      <Button
        size="icon"
        variant="ghost"
        aria-label="Se déconnecter"
        onClick={() => void signOutFounder()}
      >
        <LogOut className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );

  return (
    <div className="app-backdrop min-h-dvh bg-background lg:grid lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-sidebar-border bg-sidebar p-4 lg:flex">
        <Brand />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <NavLinks />
        </div>
        {account}
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border bg-background/85 px-4 py-3 backdrop-blur lg:hidden">
          <Brand />
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button size="icon" variant="secondary" aria-label="Ouvrir le menu">
                <Menu className="h-5 w-5" aria-hidden />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="flex w-[84vw] max-w-xs flex-col gap-6 border-sidebar-border bg-sidebar p-4"
            >
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <Brand />
              <div className="min-h-0 flex-1 overflow-y-auto">
                <NavLinks onNavigate={() => setOpen(false)} />
              </div>
              {account}
            </SheetContent>
          </Sheet>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
          {status.data ? <SetupBanner status={status.data} /> : null}
          <div className="animate-rise">{children}</div>
        </main>
        <nav
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
          aria-label="Raccourcis"
        >
          {[NAV[0], NAV[1], NAV[2], NAV[3], NAV[7]].map((item) => (
            <Link
              key={item.to}
              to={item.to}
              activeOptions={{ exact: item.exact }}
              className="flex flex-col items-center gap-1 px-1 py-2.5 text-[11px] font-medium text-muted-foreground data-[status=active]:text-accent"
            >
              <item.icon className="h-5 w-5" aria-hidden />
              <span className="max-w-full truncate">
                {item.label
                  .replace("Tableau de bord", "Accueil")
                  .replace("Assistant IA", "Assistant")}
              </span>
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
