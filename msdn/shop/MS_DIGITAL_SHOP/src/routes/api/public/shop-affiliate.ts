import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { isReleased, releaseDate } from "@/lib/escrow-logic";
import { affiliateCommissionSchema, escrowOrderSchema, jsonValueSchema, validEntries } from "@/lib/shop-state";
import type { FirebaseAdmin } from "@/lib/firebase-admin.server";

const SHOP = "msdn/v3/shop";
const profileSchema = z.object({ uid: z.string(), code: z.string(), createdAt: z.number() }).passthrough();
const clickStatsSchema = z.object({ count: z.number().int().nonnegative().default(0), lastClickAt: z.number().optional() }).passthrough();
const requestRecordSchema = z.object({ amount: z.number(), status: z.string(), createdAt: z.number().optional() }).passthrough();
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("dashboard") }),
  z.object({ action: z.literal("click"), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,20}$/u) }),
  z.object({
    action: z.literal("payout"),
    amount: z.number().int().min(1000).max(100000000),
    methodId: z.string().trim().min(1).max(128),
    recipient: z.string().trim().min(6).max(50),
  }),
]);

function makeCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `MS${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`;
}

async function getOrCreateProfile(admin: FirebaseAdmin, uid: string) {
  const path = `${SHOP}/affiliates/${uid}`;
  const existing = await admin.read(path, profileSchema);
  if (existing) return existing;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = makeCode();
    const occupied = await admin.read(`${SHOP}/affiliateCodes/${code}`, jsonValueSchema);
    if (occupied !== null) continue;
    const created = { uid, code, createdAt: Date.now() };
    await admin.patch(SHOP, {
      [`affiliates/${uid}`]: created,
      [`affiliateCodes/${code}`]: { uid },
    });
    return created;
  }
  throw new Error("Code affilié indisponible. Réessayez.");
}

async function loadDashboard(admin: FirebaseAdmin, uid: string, profile: z.infer<typeof profileSchema>) {
  const now = Date.now();
  const rawCommissions = await admin.read(`${SHOP}/affiliateCommissions/${uid}`, jsonValueSchema);
  const commissions = validEntries(rawCommissions, affiliateCommissionSchema);
  const rawClickStats = await admin.read(`${SHOP}/affiliateClickStats/${uid}`, jsonValueSchema);
  const clickStats = validEntries(rawClickStats, clickStatsSchema);
  const clicks = Object.values(clickStats).reduce((sum, item) => sum + item.count, 0);
  const newestFirst = Object.values(commissions).sort((a, b) => b.createdAt - a.createdAt);
  const rows = await Promise.all(newestFirst.slice(0, 250).map(async (commission) => {
    const rawOrder = await admin.read(`${SHOP}/buyerOrders/${commission.buyerUid}/${commission.orderId}`, jsonValueSchema);
    const order = rawOrder === null ? null : escrowOrderSchema.safeParse(rawOrder);
    const validOrder = order !== null && order.success ? order.data : null;
    const releasableAt = validOrder ? releaseDate(validOrder) : null;
    const available = validOrder !== null && isReleased(validOrder, now);
    return {
      id: commission.id,
      orderId: commission.orderId,
      sellerUid: commission.sellerUid,
      amount: commission.amount,
      subtotal: commission.subtotal,
      rate: commission.rate,
      productTitles: commission.productTitles,
      createdAt: commission.createdAt,
      releaseAt: releasableAt,
      status: available ? "available" : "pending",
    };
  }));
  const rawMethods = await admin.read("msdn/v3/publicConfig/withdrawMethods", jsonValueSchema);
  const payoutMethods = rawMethods !== null && typeof rawMethods === "object" && !Array.isArray(rawMethods)
    ? Object.entries(rawMethods as Record<string, unknown>).flatMap(([id, raw]) => {
        const method = z.object({ name: z.string().trim().min(1).max(40), image: z.string().optional(), active: z.boolean().optional() }).passthrough().safeParse(raw);
        return method.success && method.data.active !== false ? [{ id, name: method.data.name, image: method.data.image ?? "" }] : [];
      }).sort((a, b) => a.name.localeCompare(b.name, "fr"))
    : [];
  const requestsRaw = await admin.read(`${SHOP}/affiliateWithdrawalRequests/${uid}`, jsonValueSchema);
  const requests = validEntries(requestsRaw, requestRecordSchema);
  const requested = Object.values(requests).reduce((sum, row) => row.status === "rejected" ? sum : sum + row.amount, 0);
  const earned = rows.reduce((sum, row) => sum + row.amount, 0);
  const pending = rows.filter((row) => row.status === "pending").reduce((sum, row) => sum + row.amount, 0);
  const released = rows.filter((row) => row.status === "available").reduce((sum, row) => sum + row.amount, 0);
  return {
    code: profile.code,
    referralUrl: `https://msdigitalnetwork.site/shop/?ref=${encodeURIComponent(profile.code)}`,
    totals: { earned, pending, released, requested, available: Math.max(0, released - requested), clicks },
    commissions: rows.sort((a, b) => b.createdAt - a.createdAt),
    withdrawals: Object.entries(requests).map(([id, row]) => ({ id, ...row })).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
    payoutMethods,
    policy: { attributionDays: 30, minimumPayout: 1000, feeRate: 10, statusRule: "La commission devient retirable lorsque la commande est libérée selon les règles normales de la boutique." },
  };
}

export const Route = createFileRoute("/api/public/shop-affiliate")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } = await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const raw = await request.text();
          if (raw.length > 3000) throw new ShopError("Demande trop volumineuse.", 413);
          let input: unknown;
          try { input = JSON.parse(raw); } catch { throw new ShopError("Demande invalide."); }
          const parsed = bodySchema.safeParse(input);
          if (!parsed.success) throw new ShopError("Informations d’affiliation invalides.");
          const admin = await firebaseAdmin();
          if (parsed.data.action === "click") {
            const referral = await admin.read(`${SHOP}/affiliateCodes/${parsed.data.code}`, z.object({ uid: z.string().min(1) }));
            if (referral !== null) {
              const day = new Date().toISOString().slice(0, 10);
              await admin.transaction(
                `${SHOP}/affiliateClickStats/${referral.uid}/${day}`,
                (rawStats) => {
                  const parsedStats = clickStatsSchema.safeParse(rawStats);
                  const initial = parsedStats.success ? parsedStats.data : { count: 0 };
                  return { state: initial, encode: () => initial };
                },
                (stats) => {
                  stats.count += 1;
                  stats.lastClickAt = Date.now();
                },
              );
            }
            return Response.json({ ok: true });
          }
          const user = await requireFirebaseUser(request);
          const member = await admin.read(`msdn/v3/users/${user.uid}`, z.object({ banned: z.boolean().optional() }).passthrough());
          if (member?.banned === true) throw new ShopError("Compte bloqué. Contactez l’assistance.", 403);
          const profile = await getOrCreateProfile(admin, user.uid);
          if (parsed.data.action === "dashboard") {
            return Response.json(await loadDashboard(admin, user.uid, profile), { headers: { "Cache-Control": "no-store" } });
          }
          const payout = parsed.data;
          if (payout.action !== "payout") throw new ShopError("Informations d’affiliation invalides.");
          const dashboard = await loadDashboard(admin, user.uid, profile);
          const payoutMethod = dashboard.payoutMethods.find((method) => method.id === payout.methodId);
          if (!payoutMethod) throw new ShopError("Ce moyen de retrait n’est pas disponible. Choisissez un moyen actif dans la liste.", 409);
          if (payout.amount > dashboard.totals.available) {
            throw new ShopError(`Solde affilié disponible insuffisant (${dashboard.totals.available.toLocaleString("fr-FR")} FCFA).`, 409);
          }
          const id = crypto.randomUUID();
          const feeRate = 10;
          const fee = Math.floor((payout.amount * feeRate + 99) / 100);
          const net = payout.amount - fee;
          const ledgerPath = `${SHOP}/affiliateWithdrawalRequests/${user.uid}`;
          await admin.transaction(
            ledgerPath,
            (raw) => {
              const parsedLedger = z.record(z.string(), jsonValueSchema).safeParse(raw);
              const initial = parsedLedger.success ? parsedLedger.data : {};
              return { state: initial, encode: () => initial };
            },
            (ledger) => {
              const alreadyReserved = Object.values(ledger).reduce<number>((sum, item) => {
                const row = requestRecordSchema.safeParse(item);
                return row.success && row.data.status !== "rejected" ? sum + row.data.amount : sum;
              }, 0);
              if (alreadyReserved + payout.amount > dashboard.totals.released) {
                throw new ShopError("Ce solde a déjà été réservé dans une autre demande. Actualisez votre portefeuille.", 409);
              }
              ledger[id] = {
                id, uid: user.uid, kind: "affiliate", amount: payout.amount, feeRate, fee, net,
                destinationMethodId: payoutMethod.id,
                destinationProvider: payoutMethod.name,
                destinationMethodImage: payoutMethod.image,
                destinationPhone: payout.recipient.trim(),
                status: "pending", createdAt: Date.now(),
              };
            },
          );
          return Response.json({ ok: true, message: `Retrait affilié demandé : brut ${payout.amount.toLocaleString("fr-FR")} FCFA, frais plateforme (10 %) ${fee.toLocaleString("fr-FR")} FCFA, net à recevoir ${net.toLocaleString("fr-FR")} FCFA. Versement après validation de l’équipe.` });
        }, "Service d’affiliation temporairement indisponible.");
      },
    },
  },
});
