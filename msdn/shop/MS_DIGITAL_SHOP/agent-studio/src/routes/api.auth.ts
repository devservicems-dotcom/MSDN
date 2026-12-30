import { createFileRoute } from "@tanstack/react-router";
import { handleAuth } from "@/lib/cloudflare/auth.server";
export const Route = createFileRoute("/api/auth")({
  server: {
    handlers: {
      GET: ({ request }) => handleAuth(request),
      POST: async ({ request }) => {
        const origin = request.headers.get("origin");
        const url = new URL(request.url);
        if (origin && new URL(origin).origin !== url.origin)
          return Response.json({ error: "Origine refusée." }, { status: 403 });
        const length = Number(request.headers.get("content-length") || 0);
        if (length > 64 * 1024)
          return Response.json({ error: "Requête trop volumineuse." }, { status: 413 });
        return handleAuth(request);
      },
    },
  },
});
