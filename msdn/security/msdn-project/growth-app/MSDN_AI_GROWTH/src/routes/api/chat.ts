import { createFileRoute } from "@tanstack/react-router";

import { runAssistant } from "@/lib/growth/assistant.server";
import type { ChatTurn } from "@/lib/growth/assistant.server";
import { errorResponse, requireFounder } from "@/lib/growth/auth.server";

// Conversation avec l'assistant : une ligne JSON par événement (texte, outil utilisé, erreur).
export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          await requireFounder(request);
          const body = (await request.json()) as { messages?: unknown };
          const messages: Array<ChatTurn> = Array.isArray(body.messages)
            ? body.messages
                .filter((item): item is ChatTurn => {
                  const turn = item as Partial<ChatTurn> | null;
                  return !!turn && (turn.role === "user" || turn.role === "assistant") && typeof turn.content === "string";
                })
                .map((turn) => ({ role: turn.role, content: turn.content }))
            : [];
          const encoder = new TextEncoder();
          const stream = new ReadableStream<Uint8Array>({
            async start(controller) {
              const send = (event: object) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
              try {
                await runAssistant(messages, send);
              } catch (error) {
                send({ type: "error", message: error instanceof Error ? error.message : "L’assistant n’a pas pu répondre." });
              }
              controller.close();
            },
          });
          return new Response(stream, {
            headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
          });
        } catch (error) {
          return errorResponse(error);
        }
      },
    },
  },
});
