import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const inputSchema = z.object({
  ticketId: z.string().regex(/^ticket_[A-Za-z0-9_-]{1,300}$/u),
  token: z.string().min(20).max(512),
});

export const Route = createFileRoute("/api/public/shop-ticket-checkin")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { requireFirebaseUser, ShopError, shopResponse } = await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          const input: unknown = await request.json();
          const parsed = inputSchema.safeParse(input);
          if (!parsed.success) throw new ShopError("Billet invalide.", 400);
          const { checkInTicket } = await import("@/lib/shop-tickets.server");
          try {
            const result = await checkInTicket(user.uid, parsed.data.ticketId, parsed.data.token);
            return Response.json(result, { headers: { "Cache-Control": "no-store" } });
          } catch (error) {
            const message = error instanceof Error ? error.message : "Validation du billet refusée.";
            throw new ShopError(message, 403);
          }
        }, "Validation du billet indisponible pour le moment.");
      },
    },
  },
});
