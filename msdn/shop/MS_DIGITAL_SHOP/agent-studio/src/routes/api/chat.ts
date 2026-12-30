import { createFileRoute } from "@tanstack/react-router";
import { authFromRequest } from "@/lib/server-auth.server";
import { chatInputSchema, runChat } from "@/lib/chat-run.server";
import type { AgentEvent } from "@/lib/core/engine";

// Flux d'exécution d'une mission d'agent (événements JSON, un par ligne « data: »).
export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const origin = request.headers.get("origin");
        if (origin && new URL(origin).origin !== new URL(request.url).origin)
          return Response.json({ error: "Origine refusée." }, { status: 403 });
        const auth = await authFromRequest(request);
        if (!auth) return Response.json({ error: "Non authentifié." }, { status: 401 });
        const parsed = chatInputSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ error: "Requête invalide." }, { status: 400 });
        const encoder = new TextEncoder();
        const abort = new AbortController();
        request.signal.addEventListener("abort", () => abort.abort());
        let closed = false;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const emit = (ev: AgentEvent) => {
              if (closed) return;
              try {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
              } catch {
                closed = true;
                abort.abort();
              }
            };
            const ping = setInterval(() => {
              if (closed) return;
              try {
                controller.enqueue(encoder.encode(": ping\n\n"));
              } catch {
                closed = true;
                abort.abort();
              }
            }, 15000);
            void runChat(auth, parsed.data, emit, () => abort.signal.aborted, abort.signal)
              .catch((e: unknown) => {
                console.error("chat run failed", e instanceof Error ? e.message : e);
                emit({ type: "error", message: "Erreur interne pendant l'exécution." });
                emit({ type: "done", status: "failed" });
              })
              .finally(() => {
                clearInterval(ping);
                if (!closed) {
                  closed = true;
                  try {
                    controller.close();
                  } catch {
                    /* déjà fermé */
                  }
                }
              });
          },
          cancel() {
            closed = true;
            abort.abort();
          },
        });
        return new Response(stream, {
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-store",
            "x-accel-buffering": "no",
          },
        });
      },
    },
  },
});
