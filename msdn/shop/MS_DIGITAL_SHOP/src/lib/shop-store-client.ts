import { z } from "zod";
import { postShop } from "./shop-api-client";
import type { JsonObject } from "./shop-state";

const responseSchema = z.object({ ok: z.literal(true) });

export async function saveShopStore(record: JsonObject): Promise<void> {
  const reply = await postShop("/api/public/shop-store", JSON.stringify(record), responseSchema);
  if (!reply.sent) {
    throw new Error("Connectez-vous avant d’enregistrer votre boutique.");
  }
  if (!reply.ok || reply.data === null) {
    throw new Error("Votre compte n’a pas encore le droit d’ouvrir une boutique.");
  }
}

const statusReplySchema = z.object({ ok: z.boolean().optional(), message: z.string().optional(), error: z.string().optional() });

export async function setShopStoreStatus(
  storeId: string,
  status: "published" | "paused",
): Promise<void> {
  const reply = await postShop(
    "/api/public/shop-store",
    JSON.stringify({ action: "status", storeId, status }),
    statusReplySchema,
  );
  if (!reply.sent) {
    throw new Error("Connectez-vous avant de modifier votre boutique.");
  }
  if (!reply.ok || reply.data === null) {
    throw new Error(
      reply.data?.message ??
        reply.data?.error ??
        "La modification de la boutique a été refusée. Vérifiez que vous êtes son propriétaire.",
    );
  }
}
