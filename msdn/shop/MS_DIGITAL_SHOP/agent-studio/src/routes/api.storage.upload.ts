import { createFileRoute } from "@tanstack/react-router";
import { getSessionUser } from "@/lib/cloudflare/auth.server";
import { uploadObject } from "@/lib/cloudflare/storage.server";
export const Route = createFileRoute("/api/storage/upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const user = await getSessionUser(request);
        if (!user) return Response.json({ error: "Non authentifié." }, { status: 401 });
        const origin = request.headers.get("origin");
        if (origin && new URL(origin).origin !== new URL(request.url).origin)
          return Response.json({ error: "Origine refusée." }, { status: 403 });
        const length = Number(request.headers.get("content-length") || 0);
        if (length > 52 * 1024 * 1024)
          return Response.json(
            { error: "Fichier trop volumineux (50 Mo maximum)." },
            { status: 413 },
          );
        try {
          const form = await request.formData();
          const file = form.get("file");
          if (!(file instanceof File))
            return Response.json({ error: "Fichier absent." }, { status: 400 });
          await uploadObject(
            user.id,
            String(form.get("bucket") || ""),
            String(form.get("path") || ""),
            file,
          );
          return Response.json({ ok: true });
        } catch (e) {
          return Response.json(
            { error: e instanceof Error ? e.message : "Transfert impossible." },
            { status: 400 },
          );
        }
      },
    },
  },
});
