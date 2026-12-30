import { createFileRoute } from "@tanstack/react-router";
import { getCloudflareEnv } from "@/lib/cloudflare/env.server";
import { getSessionUser } from "@/lib/cloudflare/auth.server";
import { createD1Client } from "@/lib/cloudflare/d1-client";

export const Route = createFileRoute("/api/db")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const origin = request.headers.get("origin");
        const url = new URL(request.url);
        if (origin && new URL(origin).origin !== url.origin)
          return Response.json({ error: "Origine refusée." }, { status: 403 });
        const user = await getSessionUser(request);
        if (!user) return Response.json({ error: "Non authentifié." }, { status: 401 });
        const length = Number(request.headers.get("content-length") || 0);
        if (length > 5 * 1024 * 1024)
          return Response.json({ error: "Requête trop volumineuse." }, { status: 413 });
        const body = (await request.json().catch(() => null)) as any;
        if (
          !body ||
          typeof body.table !== "string" ||
          !["select", "insert", "upsert", "update", "delete"].includes(body.op)
        )
          return Response.json({ error: "Requête invalide." }, { status: 400 });
        const db = createD1Client({
          db: getCloudflareEnv().DB,
          userId: user.id,
          isAdmin: user.isAdmin,
        });
        try {
          let q: any = db.from(body.table);
          if (body.op === "select")
            q = q.select(body.cols || "*", {
              count: body.countMode ?? undefined,
              head: !!body.head,
            });
          else if (body.op === "insert") q = q.insert(body.values);
          else if (body.op === "upsert") q = q.upsert(body.values, { onConflict: body.conflict });
          else if (body.op === "update") q = q.update(body.values?.[0] ?? {});
          else q = q.delete();
          for (const f of body.filters ?? []) {
            if (!f || typeof f.col !== "string") continue;
            const methods: any = {
              "=": "eq",
              "!=": "neq",
              ">": "gt",
              ">=": "gte",
              "<": "lt",
              "<=": "lte",
              LIKE: "like",
              ILIKE: "ilike",
              IS: "is",
              IN: "in",
              CONTAINS: "contains",
              NOT_IS: "not",
              NOT_LIKE: "not",
              NOT_IN: "not",
              NOT_EQ: "not",
              NOT_NEQ: "not",
            };
            const method = methods[f.op];
            if (method)
              q = q[method](
                f.col,
                ...(method === "not" ? [f.op.slice(4).toLowerCase(), f.value] : [f.value]),
              );
          }
          for (const o of body.orders ?? [])
            q = q.order(o.col, { ascending: o.ascending !== false });
          if (Number.isFinite(body.limit)) q = q.limit(body.limit);
          if (Number.isFinite(body.offset) && body.offset > 0)
            q = q.range(body.offset, body.offset + (Number(body.limit) || 1000) - 1);
          if (body.returning) q = q.select(body.cols || "*");
          const result = await q;
          if (result.error) return Response.json({ error: result.error.message }, { status: 400 });
          return Response.json({ data: result.data, count: result.count, error: null });
        } catch (e) {
          return Response.json(
            { error: e instanceof Error ? e.message : "Erreur D1." },
            { status: 400 },
          );
        }
      },
    },
  },
});
