import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

// Assistant IA (Groq). Réservé aux comptes connectés : l'appelant Firebase est vérifié ici.
const messages = z
  .array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string().trim().min(1).max(1200),
    }),
  )
  .min(1)
  .max(12);
const schema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("assistant"), messages }),
  z.object({ mode: z.literal("member"), messages }),
  z.object({
    mode: z.literal("store"),
    storeId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/u),
    messages,
  }),
  z.object({
    mode: z.literal("product_chat"),
    productId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u),
    messages,
  }),
  z.object({
    mode: z.literal("photo"),
    image: z.string().regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/u).max(700_000),
  }),
  z.object({ mode: z.literal("draft"), explanation: z.string().trim().min(10).max(1500) }),
  z.object({
    mode: z.literal("product"),
    title: z.string().trim().min(2).max(120),
    type: z.string().trim().min(1).max(40),
    notes: z.string().trim().max(1500),
  }),
]);

export const Route = createFileRoute("/api/public/shop-ai")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { requireFirebaseUser, ShopError } = await import("@/lib/firebase-admin.server");
        try {
          await requireFirebaseUser(request);
          const raw = await request.text();
          if (raw.length > 720_000 || (raw.length > 20_000 && !raw.startsWith('{"mode":"photo"'))) {
            throw new ShopError("Message trop long.");
          }
          const parsed = schema.safeParse(JSON.parse(raw));
          if (!parsed.success) {
            throw new ShopError("Message invalide. Écrivez une question plus courte.");
          }
          const body = parsed.data;
          if (body.mode === "photo") {
            const gateway = await import("@/lib/lovable-ai.server");
            const providers = await import("@/lib/ai-providers.server");
            const unavailable = new ShopError("La recherche par photo est indisponible pour le moment.", 503);
            if (!gateway.gatewayConfigured() && !providers.photoFallbackReady()) {
              throw unavailable;
            }
            // The gateway answers first; when it is absent or refuses, the Google key takes over.
            let text = "";
            let answered = false;
            if (gateway.gatewayConfigured()) {
              try {
                text = await gateway.gatewayPhotoKeywords(body.image);
                answered = true;
              } catch {
                answered = false;
              }
            }
            if (!answered) {
              if (!providers.photoFallbackReady()) {
                throw unavailable;
              }
              try {
                text = await providers.geminiPhotoKeywords(body.image);
              } catch (error) {
                throw error instanceof ShopError ? error : unavailable;
              }
            }
            if (text === "") {
              throw new ShopError("Nous n’avons pas reconnu de produit sur cette photo.", 422);
            }
            return Response.json({ text }, { headers: { "Cache-Control": "no-store" } });
          }
          const ai = await import("@/lib/shop-ai.server");
          if (body.mode === "draft") {
            const draft = await ai.productDraft(body.explanation);
            return Response.json({ draft }, { headers: { "Cache-Control": "no-store" } });
          }
          let text = "";
          if (body.mode === "assistant") {
            text = await ai.assistantReply(body.messages);
          } else if (body.mode === "member") {
            text = await ai.memberReply(body.messages);
          } else if (body.mode === "store") {
            text = await ai.storeReply(body.storeId, body.messages);
          } else if (body.mode === "product_chat") {
            text = await ai.productReply(body.productId, body.messages);
          } else {
            text = await ai.productDescription(body);
          }
          return Response.json({ text }, { headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          const status = error instanceof ShopError ? error.status : 500;
          return Response.json(
            {
              message:
                error instanceof ShopError
                  ? error.message
                  : "L’assistant IA est indisponible pour le moment.",
            },
            { status, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
