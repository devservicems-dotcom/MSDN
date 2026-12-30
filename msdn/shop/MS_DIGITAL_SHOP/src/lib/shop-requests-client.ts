import { z } from "zod";

import { postShop } from "./shop-api-client";

const replySchema = z.object({ message: z.string().optional() });

export type ShopRequestBody =
  | { type: "refund"; orderId: string; reason?: string }
  | { type: "withdrawal"; amount: number; methodId: string; recipient: string };

// Renvoie { ok, message } : le serveur fait toutes les vérifications.
export async function sendShopRequest(
  body: ShopRequestBody,
): Promise<{ ok: boolean; message: string }> {
  const reply = await postShop("/api/public/shop-requests", JSON.stringify(body), replySchema);
  if (!reply.sent) {
    return {
      ok: false,
      message:
        reply.reason === "signed_out"
          ? "Connectez-vous pour continuer."
          : "Connexion impossible. Réessayez.",
    };
  }
  return reply.ok
    ? { ok: true, message: reply.data?.message ?? "Demande envoyée. Elle est examinée par l’équipe." }
    : { ok: false, message: reply.data?.message ?? "Demande refusée." };
}
