import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

// Alertes du téléphone : clé publique pour s'abonner (GET) et enregistrement de l'appareil du compte connecté (POST).
const requestSchema = z.object({
  subscription: z.object({
    endpoint: z.string(),
    keys: z.object({ p256dh: z.string(), auth: z.string() }),
  }),
});

export const Route = createFileRoute("/api/public/shop-push")({
  server: {
    handlers: {
      GET: async () => {
        const { vapidKeys } = await import("@/lib/shop-push.server");
        const keys = vapidKeys();
        let keyFingerprint = "";
        if (keys) {
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(keys.publicKey)));
          keyFingerprint = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
        }
        return Response.json(
          { publicKey: keys === null ? "" : keys.publicKey, keyFingerprint, configured: Boolean(keys) },
          { headers: { "Cache-Control": "no-store" } },
        );
      },
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        const { pushSubscriptionSchema, savePushSubscription, vapidKeys } =
          await import("@/lib/shop-push.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          if (vapidKeys() === null) {
            throw new ShopError("Les alertes du téléphone ne sont pas encore configurées.", 503);
          }
          const raw = await request.text();
          if (raw.length > 4000) {
            throw new ShopError("Demande trop volumineuse.");
          }
          let input: unknown;
          try {
            input = JSON.parse(raw);
          } catch {
            throw new ShopError("Demande invalide.");
          }
          const body = requestSchema.safeParse(input);
          const subscription = body.success
            ? pushSubscriptionSchema.safeParse(body.data.subscription)
            : null;
          if (
            subscription === null ||
            !subscription.success ||
            !subscription.data.endpoint.startsWith("https://")
          ) {
            throw new ShopError("Abonnement de l'appareil invalide. Rechargez la page et réessayez.");
          }
          await savePushSubscription(await firebaseAdmin(), user.uid, subscription.data);
          return Response.json({ ok: true });
        }, "Alertes non activées.");
      },
    },
  },
});
