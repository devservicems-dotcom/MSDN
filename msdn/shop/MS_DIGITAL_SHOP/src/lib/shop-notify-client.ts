import { z } from "zod";

import { postShop } from "./shop-api-client";

export type ShopNotifyEvent =
  "welcome" | "store_published" | "product_published" | "security_reset" | "report_resolved";

// Envoi silencieux : une notification manquée ne doit jamais bloquer une action utilisateur.
export async function notifyEvent(event: ShopNotifyEvent, targetUid?: string): Promise<void> {
  await postShop("/api/public/shop-notify", JSON.stringify({ event, targetUid }), z.object({}));
}

// Notify only members who previously favourited this product.
export async function notifyPromotion(productId: string): Promise<void> {
  await postShop("/api/public/shop-notify", JSON.stringify({ event: "promotion_published", productId }), z.object({ notified: z.number().optional() }));
}
