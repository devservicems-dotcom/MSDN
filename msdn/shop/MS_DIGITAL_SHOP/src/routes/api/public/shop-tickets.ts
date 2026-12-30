import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/api/public/shop-tickets")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { requireFirebaseUser, ShopError, shopResponse } = await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          const { listBuyerTickets } = await import("@/lib/shop-tickets.server");
          const tickets = await listBuyerTickets(user.uid);
          return Response.json({ tickets }, { headers: { "Cache-Control": "private, no-store" } });
        }, "Les billets ne peuvent pas être chargés pour le moment.");
      },
    },
  },
});
