import { z } from "zod";

import { postShop } from "./shop-api-client";
import type { ClaimReason, SellerStep } from "./order-tracking";

const replySchema = z.object({ message: z.string().optional() });

export type OrderAction =
  | {
      action: "ship";
      orderId: string;
      carrier: string;
      trackingNumber: string;
      trackingUrl?: string | undefined;
      note?: string | undefined;
    }
  | { action: "confirm"; orderId: string }
  | { action: "download_confirm"; orderId: string; productId: string }
  | { action: "progress"; orderId: string; step: SellerStep; note?: string }
  | { action: "claim"; orderId: string; reason: ClaimReason; details: string }
  | { action: "claim_reply"; orderId: string; reply: string }
  | {
      action: "claim_resolve";
      buyerUid: string;
      orderId: string;
      decision: "resolved" | "rejected";
      note?: string;
    }
  | { action: "badge"; uid: string }
  | { action: "email_change"; newEmail: string }
  | { action: "delete_user"; uid: string };

export async function orderAction(body: OrderAction): Promise<{ ok: boolean; message: string }> {
  const reply = await postShop("/api/public/shop-orders", JSON.stringify(body), replySchema);
  if (!reply.sent) {
    return {
      ok: false,
      message:
        reply.reason === "signed_out"
          ? "Connectez-vous avant de continuer."
          : "Connexion impossible. Réessayez.",
    };
  }
  return {
    ok: reply.ok,
    message: reply.data?.message ?? (reply.ok ? "Enregistré" : "Action refusée"),
  };
}
