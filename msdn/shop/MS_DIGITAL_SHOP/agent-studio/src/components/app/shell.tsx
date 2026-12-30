import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BookOpen,
  Bot,
  Boxes,
  Cable,
  CreditCard,
  FolderKanban,
  FolderOpen,
  History,
  LayoutDashboard,
  LogOut,
  WandSparkles,
  Menu,
  MessagesSquare,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Wrench,
  Cpu,
  type LucideIcon,
} from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { useAuth } from "@/hooks/use-auth";
import { useBillingEnabled } from "@/hooks/use-billing";
import { Logo } from "./logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}
const GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Travail",
    items: [
      { to: "/dashboard", label: "Accueil", icon: LayoutDashboard },
      { to: "/assistant", label: "Assistant MS", icon: WandSparkles },
      { to: "/agents", label: "Mes agents", icon: Bot },
      { to: "/chat", label: "Chat et tâches", icon: MessagesSquare },
      { to: "/projects", label: "Projets", icon: FolderKanban },
      { to: "/files", label: "Fichiers et références", icon: FolderOpen },
    ],
  },
  {
    title: "Capacités",
    items: [
      { to: "/providers", label: "Fournisseurs IA", icon: Cpu },
      { to: "/models", label: "Catalogue des modèles", icon: Boxes },
      { to: "/connectors", label: "MS Connector Hub", icon: Cable },
      { to: "/skills", label: "Skills", icon: Sparkles },
      { to: "/tools", label: "Outils et intégrations", icon: Wrench },
      { to: "/documentation", label: "Documentation", icon: BookOpen },
    ],
  },
  {
    title: "Suivi",
    items: [
      { to: "/history", label: "Historique", icon: History },
      { to: "/activity", label: "Activité et journaux", icon: Activity },
      { to: "/subscriptions", label: "Abonnements", icon: CreditCard },
      { to: "/settings", label: "Paramètres", icon: Settings },
    ],
  },
];

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const { isAdmin, user, signOut } = useAuth();
  const navigate = useNavigate();
  // Formules suspendues : l'entrée « Abonnements » disparaît du menu.
  const billing = useBillingEnabled();
  const base =
    billing === true
      ? GROUPS
      : GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.to !== "/subscriptions") }));
  const groups = isAdmin
    ? [
        ...base,
        {
          title: "Plateforme",
          items: [{ to: "/admin", label: "Administration", icon: ShieldCheck }],
        },
      ]
    : base;
  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pb-4 pt-5">
        <Link to="/dashboard" {...(onNavigate ? { onClick: onNavigate } : {})}>
          <Logo />
        </Link>
      </div>
      <div className="px-3">
        <Button
          asChild
          className="bg-brand tap w-full border-0 text-primary-foreground shadow-glow hover:opacity-95"
        >
          <Link to="/agents/new" {...(onNavigate ? { onClick: onNavigate } : {})}>
            <Plus /> Créer un agent
          </Link>
        </Button>
      </div>
      <nav
        className="mt-4 flex-1 space-y-5 overflow-y-auto px-3 pb-4"
        aria-label="Navigation principale"
      >
        {groups.map((g) => (
          <div key={g.title}>
            <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              {g.title}
            </p>
            <ul className="space-y-0.5">
              {g.items.map((it) => {
                const active = pathname === it.to || pathname.startsWith(`${it.to}/`);
                return (
                  <li key={it.to}>
                    <Link
                      to={it.to}
                      {...(onNavigate ? { onClick: onNavigate } : {})}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "tap group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors",
                        active
                          ? "bg-sidebar-accent font-medium text-foreground"
                          : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                      )}
                    >
                      {active && (
                        <span className="bg-brand absolute inset-y-2 left-0 w-1 rounded-full" />
                      )}
                      <it.icon
                        className={cn(
                          "size-4 shrink-0 transition-colors",
                          active && "text-electric",
                        )}
                      />
                      <span className="truncate">{it.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-sidebar-border p-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <p className="truncate text-xs text-muted-foreground" title={user?.email ?? ""}>
            {user?.email}
          </p>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Se déconnecter"
            onClick={async () => {
              await signOut();
              void navigate({ to: "/auth" });
            }}
          >
            <LogOut />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { data: settings } = useQuery({
    queryKey: ["user-settings", user?.id],
    enabled: !!user,
    queryFn: async () =>
      (
        await db
          .from("user_settings")
          .select("reduce_motion")
          .eq("user_id", user?.id ?? "")
          .maybeSingle()
      ).data,
  });
  useEffect(() => {
    document.documentElement.dataset["reduceMotion"] = settings?.reduce_motion ? "true" : "false";
  }, [settings?.reduce_motion]);
  const { data: announcement } = useQuery({
    queryKey: ["announcement"],
    queryFn: async () => {
      const { data } = await db
        .from("platform_settings")
        .select("value")
        .eq("key", "announcement")
        .maybeSingle();
      const v = data?.value;
      return typeof v === "object" &&
        v !== null &&
        !Array.isArray(v) &&
        typeof v["text"] === "string"
        ? v["text"]
        : "";
    },
  });
  const isChat = pathname.startsWith("/chat/");
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-sidebar-border bg-sidebar/85 backdrop-blur-xl lg:block">
        <Nav />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-border bg-background/80 px-3 py-2.5 backdrop-blur-xl lg:hidden">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Ouvrir le menu">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 border-sidebar-border bg-sidebar p-0">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <Nav onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <Link to="/dashboard" className="min-w-0">
            <Logo />
          </Link>
          <Button
            asChild
            size="icon"
            className="bg-brand border-0 text-primary-foreground"
            aria-label="Créer un agent"
          >
            <Link to="/agents/new">
              <Plus />
            </Link>
          </Button>
        </header>
        {announcement ? (
          <div className="border-b border-electric/30 bg-electric/10 px-4 py-2 text-center text-xs text-electric">
            {announcement}
          </div>
        ) : null}
        <main
          key={isChat ? "chat" : pathname}
          className={cn(
            "animate-fade mx-auto w-full flex-1",
            isChat ? "max-w-none" : "max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8",
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
