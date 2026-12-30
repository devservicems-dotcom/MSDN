import { createFileRoute } from "@tanstack/react-router";
import { getSessionUser } from "@/lib/cloudflare/auth.server";
import { deleteObjects } from "@/lib/cloudflare/storage.server";
export const Route = createFileRoute("/api/storage/delete")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const user = await getSessionUser(request);
        if (!user) return Response.json({ error: "Non authentifié." }, { status: 401 });
        const origin = request.headers.get("origin");
        if (origin && new URL(origin).origin !== new URL(request.url).origin)
          return Response.json({ error: "Origine refusée." }, { status: 403 });
        const body = (await request.json().catch(() => null)) as any;
        if (!body || !Array.isArray(body.paths))
          return Response.json({ error: "Requête invalide." }, { status: 400 });
        try {
          await deleteObjects(user.id, String(body.bucket || ""), body.paths.map(String));
          return Response.json({ ok: true });
        } catch (e) {
          return Response.json(
            { error: e instanceof Error ? e.message : "Suppression impossible." },
            { status: 400 },
          );
        }
      },
    },
  },
});
