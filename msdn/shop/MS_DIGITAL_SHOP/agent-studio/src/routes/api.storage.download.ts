import { createFileRoute } from "@tanstack/react-router";
import { getSessionUser } from "@/lib/cloudflare/auth.server";
import { downloadObject, downloadObjectWithToken } from "@/lib/cloudflare/storage.server";
export const Route = createFileRoute("/api/storage/download")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const u = new URL(request.url);
        const token = u.searchParams.get("token");
        try {
          if (token) return await downloadObjectWithToken(token);
          const user = await getSessionUser(request);
          if (!user) return new Response("Non authentifié.", { status: 401 });
          return await downloadObject(
            user.id,
            u.searchParams.get("bucket") || "",
            u.searchParams.get("path") || "",
          );
        } catch {
          return new Response("Accès refusé.", { status: 403 });
        }
      },
    },
  },
});
