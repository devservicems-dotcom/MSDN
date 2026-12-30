import { z } from "zod";

import { postShop } from "./shop-api-client";

const replySchema = z.object({
  message: z.string().optional(),
  errors: z.array(z.string()).optional(),
});
export type SyncResult = z.infer<typeof replySchema>;

export async function synchronizeProduct(productId: string): Promise<SyncResult> {
  const reply = await postShop("/api/public/shop-sync", JSON.stringify({ productId }), replySchema);
  if (!reply.sent) {
    throw new Error(
      reply.reason === "signed_out" ? "Connexion requise." : "Synchronisation indisponible.",
    );
  }
  if (!reply.ok || reply.data === null) {
    throw new Error(reply.data?.message ?? "Synchronisation indisponible.");
  }
  return reply.data;
}
