import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/shop-orders")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { shopResponse } = await import("@/lib/firebase-admin.server");
        const { handleOrderAction } = await import("@/lib/shop-orders.server");
        return shopResponse(
          async () =>
            Response.json(await handleOrderAction(request), {
              headers: { "Cache-Control": "no-store" },
            }),
          "Action indisponible pour le moment.",
        );
      },
    },
  },
});
