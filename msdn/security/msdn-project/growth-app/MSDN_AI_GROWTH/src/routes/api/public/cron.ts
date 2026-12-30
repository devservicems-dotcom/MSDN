import { createFileRoute } from "@tanstack/react-router";

// L’exécution réelle est déclenchée par le Cron Trigger Cloudflare via le handler
// scheduled du Worker. Cette route historique ne lance aucune tâche depuis HTTP.
export const Route = createFileRoute("/api/public/cron")({
  server: {
    handlers: {
      GET: async () => Response.json({ ok: false, error: "Cron HTTP désactivé ; utilisez le Cron Trigger Cloudflare." }, { status: 404 }),
      POST: async () => Response.json({ ok: false, error: "Cron HTTP désactivé ; utilisez le Cron Trigger Cloudflare." }, { status: 404 }),
    },
  },
});
