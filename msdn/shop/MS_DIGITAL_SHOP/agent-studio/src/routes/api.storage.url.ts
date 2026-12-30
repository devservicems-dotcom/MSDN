import { createFileRoute } from "@tanstack/react-router";
import { getSessionUser } from "@/lib/cloudflare/auth.server";
import { storageUrl } from "@/lib/cloudflare/storage.server";
export const Route = createFileRoute("/api/storage/url")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const user = await getSessionUser(request);
        if (!user) return Response.json({ error: "Non authentifié." }, { status: 401 });
        const origin = request.headers.get("origin");
        if (origin && new URL(origin).origin !== new URL(request.url).origin)
          return Response.json({ error: "Origine refusée." }, { status: 403 });
        const body = (await request.json().catch(() => null)) as any;
        try {
          return Response.json({
            url: await storageUrl(
              user.id,
              String(body?.bucket || ""),
              String(body?.path || ""),
              Number(body?.expiresIn) || 3600,
              new URL(request.url).origin,
            ),
          });
        } catch (e) {
          return Response.json(
            { error: e instanceof Error ? e.message : "Lien impossible." },
            { status: 404 },
          );
        }
      },
    },
  },
});
