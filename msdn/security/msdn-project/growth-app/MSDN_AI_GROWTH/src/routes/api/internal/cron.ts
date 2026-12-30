import { createFileRoute } from "@tanstack/react-router";

function equalToken(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let mismatch = a.length ^ b.length;
  const size = Math.max(a.length, b.length);
  for (let index = 0; index < size; index += 1) {
    mismatch |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return mismatch === 0;
}

export const Route = createFileRoute("/api/internal/cron")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const configured = (process.env["MSDN_WORKER_INTERNAL_TOKEN"] ?? "").trim();
        const authorization = request.headers.get("authorization") ?? "";
        const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
        if (configured.length < 32 || !equalToken(supplied, configured)) {
          return Response.json({ ok: false, message: "Accès interne refusé." }, {
            status: 403,
            headers: { "Cache-Control": "no-store" },
          });
        }

        const { runGrowthCron } = await import("@/lib/growth/cron.server");
        const result = await runGrowthCron();
        return Response.json({ ok: true, data: result }, {
          headers: { "Cache-Control": "no-store" },
        });
      },
      GET: async () => Response.json({ ok: false }, { status: 404 }),
    },
  },
});
