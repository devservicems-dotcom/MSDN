import { useEffect } from "react";
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { AppShell } from "@/components/app/shell";
import { LogoMark } from "@/components/app/logo";

// Garde d'affichage uniquement : chaque lecture et écriture est contrôlée par la base et les fonctions serveur.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: Gate,
});

function Gate() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !user) void navigate({ to: "/auth" });
  }, [loading, user, navigate]);
  if (loading || !user) {
    return (
      <div className="grid min-h-dvh place-items-center" role="status" aria-label="Chargement">
        <div className="relative grid size-20 place-items-center">
          <div className="animate-orbit absolute inset-0 rounded-full border border-dashed border-electric/50" />
          <LogoMark className="animate-float size-11" />
        </div>
      </div>
    );
  }
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
