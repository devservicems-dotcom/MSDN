import { createFileRoute } from "@tanstack/react-router";

const ID = /^[A-Za-z0-9_-]{1,128}$/u;

export const Route = createFileRoute("/api/public/shop-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { webhookSignature, constantTimeEqual, shopResponse } =
          await import("@/lib/firebase-admin.server");
        const { verifyPayment } = await import("@/lib/shop-payments.server");
        const url = new URL(request.url);
        const uid = url.searchParams.get("uid") ?? "";
        const id = url.searchParams.get("payment") ?? "";
        const signature = url.searchParams.get("signature") ?? "";
        if (!ID.test(uid) || !ID.test(id) || signature === "") {
          return new Response("Unauthorized", { status: 401 });
        }
        return shopResponse(async () => {
          if (!constantTimeEqual(signature, await webhookSignature(uid, id))) {
            return new Response("Unauthorized", { status: 401 });
          }
          // The callback body is never a payment proof. Query the provider using the saved transaction token.
          await verifyPayment(uid, id);
          return Response.json({ received: true }, { headers: { "Cache-Control": "no-store" } });
        });
      },
    },
  },
});
