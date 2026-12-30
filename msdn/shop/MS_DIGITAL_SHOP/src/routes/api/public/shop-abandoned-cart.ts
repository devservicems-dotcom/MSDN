import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("clear") }).strict(),
  z.object({
    action: z.literal("upsert"),
    items: z.array(z.object({ productId: id, quantity: z.number().int().min(1).max(99) }).strict()).min(1).max(30),
  }).strict(),
]);

export const Route = createFileRoute("/api/public/shop-abandoned-cart")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          const body = requestSchema.safeParse(await request.json());
          if (!body.success) throw new ShopError("Demande de rappel invalide.");
          const admin = await firebaseAdmin();
          if (body.data.action === "clear") {
            await admin.patch("msdn/v3/shop/cartReminders", { [user.uid]: null });
            return Response.json({ ok: true });
          }
          if (!user.email || !/^\S+@\S+\.\S{2,}$/u.test(user.email)) {
            throw new ShopError("Ajoutez une adresse e-mail valide à votre compte pour recevoir un rappel.", 422);
          }
          const distinct = new Map<string, number>();
          for (const item of body.data.items) distinct.set(item.productId, item.quantity);
          const items = [...distinct].map(([productId, quantity]) => ({ productId, quantity }));
          if (items.length === 0) throw new ShopError("Panier vide.");
          const now = Date.now();
          await admin.patch("msdn/v3/shop/cartReminders", {
            [user.uid]: {
              uid: user.uid,
              email: user.email,
              consent: true,
              items,
              status: "pending",
              createdAt: now,
              updatedAt: now,
              dueAt: now + 30 * 60 * 1000,
              attempts: 0,
            },
          });
          return Response.json({ ok: true, message: "Rappel enregistré avec votre accord." });
        }, "Le rappel du panier est momentanément indisponible.");
      },
    },
  },
});
