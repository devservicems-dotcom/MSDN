import { z } from "zod";
import { postShop } from "./shop-api-client";

const commissionSchema = z.object({
  id: z.string(), orderId: z.string(), sellerUid: z.string(), amount: z.number(), subtotal: z.number(), rate: z.number(),
  productTitles: z.array(z.string()).default([]), createdAt: z.number(), releaseAt: z.number().nullable(), status: z.enum(["pending", "available"]),
});
const dashboardSchema = z.object({
  code: z.string(), referralUrl: z.string(),
  totals: z.object({ earned: z.number(), pending: z.number(), released: z.number(), requested: z.number(), available: z.number(), clicks: z.number().default(0) }),
  commissions: z.array(commissionSchema),
  withdrawals: z.array(z.object({ id: z.string(), amount: z.number(), feeRate: z.number().optional(), fee: z.number().optional(), net: z.number().optional(), status: z.string(), createdAt: z.number().optional() }).passthrough()),
  payoutMethods: z.array(z.object({ id: z.string(), name: z.string(), image: z.string() })),
  policy: z.object({ attributionDays: z.number(), minimumPayout: z.number(), feeRate: z.number().optional(), statusRule: z.string() }),
});
export type AffiliateDashboard = z.infer<typeof dashboardSchema>;
const actionReplySchema = z.object({ ok: z.boolean().optional(), message: z.string().optional() });

export async function loadAffiliateDashboard(): Promise<AffiliateDashboard> {
  const reply = await postShop("/api/public/shop-affiliate", JSON.stringify({ action: "dashboard" }), dashboardSchema);
  if (!reply.sent) throw new Error(reply.reason === "signed_out" ? "Connectez-vous." : "Connexion indisponible.");
  if (!reply.ok || !reply.data) throw new Error("L’espace affiliation ne peut pas être chargé.");
  return reply.data;
}

export async function requestAffiliatePayout(input: { amount: number; methodId: string; recipient: string }): Promise<string> {
  const reply = await postShop("/api/public/shop-affiliate", JSON.stringify({ action: "payout", ...input }), actionReplySchema);
  if (!reply.sent) throw new Error(reply.reason === "signed_out" ? "Connectez-vous." : "Connexion indisponible.");
  if (!reply.ok) throw new Error(reply.data?.message ?? "Demande refusée.");
  return reply.data?.message ?? "Demande envoyée.";
}
