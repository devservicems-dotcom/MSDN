import { createFileRoute } from "@tanstack/react-router";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export const Route = createFileRoute("/api/public/shop-payments")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { paymentAvailability } = await import("@/lib/shop-payments.server");
        const url = new URL(request.url);
        const storeIds = url.searchParams
          .getAll("storeId")
          .filter((id) => id !== "")
          .slice(0, 30);
        return Response.json(await paymentAvailability(storeIds), NO_STORE);
      },
      POST: async ({ request }) => {
        const { shopResponse } = await import("@/lib/firebase-admin.server");
        const { handlePayment } = await import("@/lib/shop-payments.server");
        return shopResponse(async () => Response.json(await handlePayment(request), NO_STORE));
      },
    },
  },
});
