import { Outlet, createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/growth/shell";

export const Route = createFileRoute("/app")({
  head: () => ({
    meta: [
      { title: "Espace Fondateur — MSDN AI GROWTH" },
      { name: "description", content: "Espace privé du Fondateur de MS DIGITAL NETWORK." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AppLayout,
});

function AppLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
