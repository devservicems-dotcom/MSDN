import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { isVip } from "@/lib/shop-logic";
import type { JsonObject, JsonValue } from "@/lib/shop-state";
import { memberSchema } from "@/lib/shop-state";

const key = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const statusSchema = z.object({
  action: z.literal("status"),
  storeId: key,
  status: z.enum(["published", "paused"]),
});
const storeSchema = z.object({
  storeId: key,
  sellerName: z.string().trim().min(1).max(120),
  country: z.string().trim().min(1).max(80),
  support: z.string().trim().min(1).max(160),
  name: z.string().trim().min(2).max(80),
  description: z.string().max(2000),
  categories: z.array(z.string()).min(1).max(20),
  delivery: z.string().min(1).max(1000),
  policies: z.string().min(1).max(2000),
  paymentMethods: z.array(z.string()).max(20),
  whatsapp: z.string().max(40),
  phone: z.string().max(40),
  contactEmail: z.string().trim().min(1).max(160),
  location: z.string().trim().min(1).max(240),
  hours: z.string().max(160),
  deliveryMode: z.string().max(40),
  paymentRelease: z.string().max(1000),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).min(1).max(40),
  metaPixelId: z.string().max(32).regex(/^\d*$/u).default(""),
  tiktokPixelId: z.string().max(32).regex(/^\d*$/u).default(""),
  logo: z.url().max(2000),
  banner: z.string().max(2000),
  presentationVideo: z.url().max(2000),
  status: z.enum(["draft", "published", "paused"]),
  createdAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
});

export const Route = createFileRoute("/api/public/shop-store")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { firebaseAdmin, ShopError, shopResponse } = await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const url = new URL(request.url);
          const parsedId = key.safeParse(url.searchParams.get("storeId"));
          if (!parsedId.success) throw new ShopError("Boutique introuvable.", 404);
          const storeId = parsedId.data;
          const admin = await firebaseAdmin();
          const store = await admin.read(`msdn/v3/shop/stores/${storeId}`, z.unknown());
          if (!store || typeof store !== "object" || Array.isArray(store) || !(["published", "active"].includes(String((store as Record<string, unknown>).status || "")))) throw new ShopError("Boutique introuvable.", 404);
          const ownerUid = String((store as Record<string, unknown>).ownerUid || storeId);
          const [rawOrders, rawProducts, rawReviews] = await Promise.all([
            admin.read(`msdn/v3/shop/sellerOrders/${ownerUid}`, z.unknown()),
            admin.read("msdn/v3/shop/products", z.unknown()),
            admin.read("msdn/v3/shop/reviews", z.unknown()),
          ]);
          const orders = rawOrders && typeof rawOrders === "object" && !Array.isArray(rawOrders) ? Object.values(rawOrders as Record<string, unknown>) : [];
          const completed = orders.filter((value) => value && typeof value === "object" && (value as Record<string, unknown>).status === "delivered");
          const shippingDurations = completed.flatMap((value) => {
            const row = value as Record<string, unknown>;
            const shipping = row.shipping && typeof row.shipping === "object" ? row.shipping as Record<string, unknown> : {};
            const shippedAt = Number(shipping.shippedAt || 0);
            const receivedAt = Number(row.buyerConfirmedAt || 0);
            return shippedAt > 0 && receivedAt >= shippedAt ? [receivedAt - shippedAt] : [];
          });
          const productRows = rawProducts && typeof rawProducts === "object" && !Array.isArray(rawProducts) ? Object.entries(rawProducts as Record<string, unknown>) : [];
          const productIds = productRows.filter(([, value]) => value && typeof value === "object" && String((value as Record<string, unknown>).sellerUid || (value as Record<string, unknown>).ownerUid || "") === ownerUid).map(([id]) => id);
          const reviewRoot = rawReviews && typeof rawReviews === "object" && !Array.isArray(rawReviews) ? rawReviews as Record<string, unknown> : {};
          const ratings = productIds.flatMap((id) => {
            const group = reviewRoot[id];
            if (!group || typeof group !== "object" || Array.isArray(group)) return [];
            return Object.values(group as Record<string, unknown>).flatMap((value) => {
              if (!value || typeof value !== "object") return [];
              const rating = Number((value as Record<string, unknown>).rating);
              return Number.isInteger(rating) && rating >= 1 && rating <= 5 ? [rating] : [];
            });
          });
          return Response.json({ ok: true, reputation: {
            successfulSales: completed.length,
            ratingAverage: ratings.length ? Math.round(ratings.reduce((sum, n) => sum + n, 0) / ratings.length * 100) / 100 : null,
            ratingCount: ratings.length,
            averageShippingHours: shippingDurations.length ? Math.round(shippingDurations.reduce((sum, n) => sum + n, 0) / shippingDurations.length / 3600000 * 10) / 10 : null,
            measuredShippingCount: shippingDurations.length,
          } });
        }, "La réputation de la boutique n’a pas pu être chargée.");
      },
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          const input: unknown = await request.json();
          const statusChange = statusSchema.safeParse(input);
          const admin = await firebaseAdmin();
          if (statusChange.success) {
            const [store, member] = await Promise.all([
              admin.read(`msdn/v3/shop/stores/${statusChange.data.storeId}`, z.object({ ownerUid: z.string().optional(), status: z.string().optional() }).loose()),
              admin.read(`msdn/v3/users/${user.uid}`, memberSchema),
            ]);
            if (member?.banned === true) throw new ShopError("Ce compte est suspendu.", 403);
            if (store === null) {
              throw new ShopError("Boutique introuvable. Enregistrez-la d’abord.", 404);
            }
            // Stores are keyed by owner UID; a legacy record without ownerUid belongs to its key.
            const owner = store.ownerUid ?? statusChange.data.storeId;
            if (owner !== user.uid) {
              throw new ShopError("Cette boutique ne vous appartient pas.", 403);
            }
            if (store.status !== "published" && store.status !== "paused" && store.status !== "draft") {
              throw new ShopError("Enregistrez d’abord la boutique avant de l’activer.", 409);
            }
            await admin.patch(`msdn/v3/shop/stores/${statusChange.data.storeId}`, {
              status: statusChange.data.status,
              ownerUid: user.uid,
              updatedAt: Date.now(),
            });
            return Response.json({ ok: true, message: "Statut de boutique mis à jour." });
          }
          const body = storeSchema.safeParse(input);
          if (!body.success) {
            throw new ShopError("Informations de boutique invalides.");
          }
          const member = await admin.read(`msdn/v3/users/${user.uid}`, memberSchema);
          if (member?.banned === true) {
            throw new ShopError("Ce compte est suspendu.", 403);
          }
          const now = Date.now();
          const storeId = body.data.storeId;
          const record: JsonObject = { ...body.data, ownerUid: user.uid, updatedAt: now };
          const result = await admin.transaction<JsonObject, { storeCount: number; created: boolean }>(
            "msdn/v3/shop",
            (raw: JsonValue) => {
              const root = raw && typeof raw === "object" && !Array.isArray(raw)
                ? { ...(raw as JsonObject) }
                : {};
              return { state: root, encode: () => root };
            },
            (root) => {
              const rawStores = root.stores;
              const stores: JsonObject = rawStores && typeof rawStores === "object" && !Array.isArray(rawStores)
                ? { ...(rawStores as JsonObject) }
                : {};
              const own = Object.entries(stores).filter(([id, value]) => {
                if (!value || typeof value !== "object" || Array.isArray(value)) return id === user.uid;
                const owner = (value as JsonObject).ownerUid;
                return (typeof owner === "string" ? owner : id) === user.uid;
              });
              const current = stores[storeId];
              const currentOwner = current && typeof current === "object" && !Array.isArray(current)
                ? ((current as JsonObject).ownerUid ?? storeId)
                : null;
              if (current !== undefined && currentOwner !== user.uid) {
                throw new ShopError("Cet identifiant de boutique est déjà utilisé.", 409);
              }
              const isEdit = current !== undefined && currentOwner === user.uid;
              if (!isEdit) {
                if (own.length === 0) {
                  if (storeId !== user.uid) {
                    throw new ShopError("La première boutique doit conserver l’identifiant du compte.", 409);
                  }
                } else {
                  if (storeId === user.uid) {
                    throw new ShopError("La première boutique existe déjà. Choisissez un autre identifiant.", 409);
                  }
                  const rawRights = root.entitlements;
                  const entitlements = rawRights && typeof rawRights === "object" && !Array.isArray(rawRights)
                    ? (rawRights as JsonObject)[user.uid]
                    : undefined;
                  const shopCreation = entitlements && typeof entitlements === "object" && !Array.isArray(entitlements)
                    ? (entitlements as JsonObject).shopCreation
                    : undefined;
                  const hasPaidRight = shopCreation && typeof shopCreation === "object" && !Array.isArray(shopCreation)
                    && (shopCreation as JsonObject).status === "paid";
                  const requiresPaidRight = own.length === 1 || !isVip(member);
                  if (requiresPaidRight && !hasPaidRight) {
                    throw new ShopError("La deuxième boutique coûte 2 000 FCFA. Confirmez le paiement avant de continuer.", 403);
                  }
                  if (requiresPaidRight && hasPaidRight && entitlements && typeof entitlements === "object" && !Array.isArray(entitlements)) {
                    const updatedEntitlements = { ...(entitlements as JsonObject) };
                    updatedEntitlements.shopCreation = {
                      ...(shopCreation as JsonObject),
                      status: "used",
                      usedByStoreId: storeId,
                      consumedAt: now,
                    };
                    const allEntitlements = rawRights && typeof rawRights === "object" && !Array.isArray(rawRights)
                      ? { ...(rawRights as JsonObject) }
                      : {};
                    allEntitlements[user.uid] = updatedEntitlements;
                    root.entitlements = allEntitlements;
                  }
                }
              }
              const slugOwner = Object.entries(stores).find(([id, value]) => {
                if (id === storeId || !value || typeof value !== "object" || Array.isArray(value)) return false;
                return String((value as JsonObject).slug ?? "").toLowerCase() === record.slug;
              });
              if (slugOwner) {
                throw new ShopError("Ce nom de lien public est déjà utilisé. Choisissez un autre nom de boutique.", 409);
              }
              stores[storeId] = record;
              root.stores = stores;
              return { storeCount: own.length + (isEdit ? 0 : 1), created: !isEdit };
            },
          );
          return Response.json({ ok: true, storeId, storeCount: result.storeCount, created: result.created });
        }, "La boutique n’a pas pu être enregistrée.");
      },
    },
  },
});
