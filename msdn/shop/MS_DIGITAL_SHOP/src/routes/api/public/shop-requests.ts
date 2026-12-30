import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { escrowTotals } from "@/lib/escrow-logic";
import { escrowOrderSchema, jsonValueSchema, validEntries } from "@/lib/shop-state";

// Remboursements et retraits : le serveur vérifie tout, l'équipe valide, le versement se fait ensuite.
const WITHDRAWAL_MIN = 1000;
const SHOP_WITHDRAWAL_FEE_RATE = 10;
const withdrawalFee = (amount: number) => Math.floor((amount * SHOP_WITHDRAWAL_FEE_RATE + 99) / 100);

const requestSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("refund"),
    orderId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/u, "Commande invalide."),
    reason: z.string().optional(),
  }),
  z.object({
    type: z.literal("withdrawal"),
    amount: z.number().int().min(WITHDRAWAL_MIN, `Retrait minimum : ${WITHDRAWAL_MIN} FCFA.`),
    methodId: z.string().trim().min(1).max(128),
    recipient: z.string().trim().min(6).max(50),
  }),
]);
const orderSchema = z.object({ total: z.number(), status: z.string(), sellerUid: z.string() });
// Money already promised must all be counted: one unreadable request refuses the withdrawal.
const ownRefundsSchema = z.record(
  z.string(),
  z.object({ orderId: z.string(), status: z.string() }),
);
const refundsSchema = z.record(
  z.string(),
  z.record(z.string(), z.object({ sellerUid: z.string(), status: z.string(), amount: z.number() })),
);

export const Route = createFileRoute("/api/public/shop-requests")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          const raw = await request.text();
          if (raw.length > 800) {
            throw new ShopError("Demande trop volumineuse.");
          }
          let input: unknown;
          try {
            input = JSON.parse(raw);
          } catch {
            throw new ShopError("Demande invalide.");
          }
          const parsed = requestSchema.safeParse(input);
          if (!parsed.success) {
            throw new ShopError(parsed.error.issues[0]?.message ?? "Demande inconnue.");
          }
          const body = parsed.data;
          const admin = await firebaseAdmin();
          const id = crypto.randomUUID();
          const now = Date.now();

          if (body.type === "refund") {
            const { orderId } = body;
            const order = await admin.read(
              `msdn/v3/shop/buyerOrders/${user.uid}/${orderId}`,
              orderSchema,
            );
            if (order === null) {
              throw new ShopError("Commande introuvable.", 404);
            }
            if (order.status !== "paid" && order.status !== "delivered") {
              throw new ShopError(
                "Seules les commandes payées peuvent faire l'objet d'un remboursement.",
                409,
              );
            }
            const existing =
              (await admin.read(`msdn/v3/shop/refundRequests/${user.uid}`, ownRefundsSchema)) ?? {};
            if (
              Object.values(existing).some((r) => r.orderId === orderId && r.status !== "rejected")
            ) {
              throw new ShopError("Une demande existe déjà pour cette commande.", 409);
            }
            await admin.patch(`msdn/v3/shop/refundRequests/${user.uid}/${id}`, {
              id,
              uid: user.uid,
              orderId,
              sellerUid: order.sellerUid,
              amount: order.total,
              reason: (body.reason ?? "").slice(0, 500),
              status: "pending",
              createdAt: now,
            });
            return Response.json({ ok: true });
          }

          const amount = Math.floor(body.amount);
          if (!Number.isFinite(amount) || amount < WITHDRAWAL_MIN) {
            throw new ShopError(`Retrait minimum : ${WITHDRAWAL_MIN} FCFA.`);
          }
          const rawMethods = await admin.read("msdn/v3/publicConfig/withdrawMethods", jsonValueSchema);
          const methods = rawMethods !== null && typeof rawMethods === "object" && !Array.isArray(rawMethods)
            ? rawMethods as Record<string, unknown>
            : {};
          const selectedMethod = methods[body.methodId];
          const parsedMethod = z.object({ name: z.string().trim().min(1).max(40), active: z.boolean().optional() }).passthrough().safeParse(selectedMethod);
          if (!parsedMethod.success || parsedMethod.data.active === false) {
            throw new ShopError("Ce moyen de retrait n’est pas actif. Actualise la liste et choisis un moyen disponible.", 409);
          }
          const orders = await admin.read(`msdn/v3/shop/sellerOrders/${user.uid}`, jsonValueSchema);
          // Séquestre : seules les commandes libérées (livrées/confirmées) sont retirables.
          const sales = escrowTotals(
            Object.values(validEntries(orders, escrowOrderSchema)),
            now,
          ).released;
          const refunds = (await admin.read(`msdn/v3/shop/refundRequests`, refundsSchema)) ?? {};
          const refunded = Object.values(refunds)
            .flatMap((byId) => Object.values(byId))
            .reduce(
              (sum, r) =>
                r.sellerUid === user.uid && (r.status === "approved" || r.status === "paid")
                  ? sum + r.amount
                  : sum,
              0,
            );
          const grossAvailable = Math.max(0, Math.floor(sales - refunded));
          const fee = withdrawalFee(amount);
          const net = amount - fee;
          const ledgerPath = `msdn/v3/shop/withdrawalRequests/${user.uid}`;
          let availableAfterRequest = 0;
          await admin.transaction(
            ledgerPath,
            (raw) => {
              const parsedLedger = z.record(z.string(), jsonValueSchema).safeParse(raw);
              const initial = parsedLedger.success ? parsedLedger.data : {};
              return { state: initial, encode: () => initial };
            },
            (ledger) => {
              const reserved = Object.values(ledger).reduce<number>((sum, value) => {
                const row = z.object({ amount: z.number(), status: z.string() }).passthrough().safeParse(value);
                return row.success && row.data.status !== "rejected" ? sum + row.data.amount : sum;
              }, 0);
              const available = grossAvailable - reserved;
              if (amount > available) {
                throw new ShopError(`Solde disponible insuffisant (${Math.max(available, 0)} FCFA).`, 409);
              }
              ledger[id] = {
                id, uid: user.uid, amount, feeRate: SHOP_WITHDRAWAL_FEE_RATE, fee, net,
                destinationMethodId: body.methodId,
                destinationProvider: parsedMethod.data.name,
                destinationPhone: body.recipient.trim(),
                status: "pending", createdAt: now,
              };
              availableAfterRequest = available - amount;
            },
          );
          return Response.json({
            ok: true,
            available: availableAfterRequest,
            message: `Demande enregistrée : montant ${amount.toLocaleString("fr-FR")} FCFA, frais plateforme (10 %) ${fee.toLocaleString("fr-FR")} FCFA, net à recevoir ${net.toLocaleString("fr-FR")} FCFA. Versement soumis à validation.`,
          });
        }, "Demande non enregistrée.");
      },
    },
  },
});
