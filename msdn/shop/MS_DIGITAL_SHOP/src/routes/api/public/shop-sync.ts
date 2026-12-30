import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { ADMIN_UID, canManageShop, effectivePrice, normalizeProductType } from "@/lib/shop-logic";
import {
  entitlementsSchema,
  jsonValueSchema,
  memberSchema,
  productSchema,
  tolerantText,
  validEntry,
} from "@/lib/shop-state";

const requestSchema = z.object({ productId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u) });
// ownerUid est indispensable : sans lui, le propriétaire réel de la boutique n'était jamais reconnu.
const storeSchema = z.object({ sellerName: tolerantText, ownerUid: tolerantText });
const listingSchema = z.object({ sellerUid: tolerantText, ownerUid: tolerantText });

export const Route = createFileRoute("/api/public/shop-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          const raw = await request.text();
          if (raw.length > 1000) {
            throw new ShopError("Demande trop volumineuse.");
          }
          let input: unknown;
          try {
            input = JSON.parse(raw);
          } catch {
            throw new ShopError("Demande invalide.");
          }
          const body = requestSchema.safeParse(input);
          if (!body.success) {
            throw new ShopError("Produit invalide.");
          }
          const admin = await firebaseAdmin();
          const stored = await admin.read(
            `msdn/v3/shop/products/${body.data.productId}`,
            jsonValueSchema,
          );
          const product = validEntry(stored ?? undefined, productSchema);
          if (product === undefined || (product.sellerUid !== user.uid && user.uid !== ADMIN_UID)) {
            throw new ShopError("Produit non autorisé.", 403);
          }
          const productType = normalizeProductType(product.type, product.category, product.title, product.description);
          const [member, rights, store] = await Promise.all([
            admin.read(`msdn/v3/users/${user.uid}`, memberSchema),
            admin.read(`msdn/v3/shop/entitlements/${user.uid}`, entitlementsSchema),
            admin.read(`msdn/v3/shop/stores/${product.storeId ?? product.sellerUid}`, storeSchema),
          ]);
          if (user.uid !== ADMIN_UID && !canManageShop(member, rights, store?.ownerUid === user.uid)) {
            throw new ShopError("Vos droits vendeur ne permettent pas cette publication.", 403);
          }
          if (store === null) {
            throw new ShopError("Boutique introuvable.", 404);
          }
          const errors: Array<string> = [];
          const now = Date.now();
          const marketplacePath = `msdn/v3/publicMarketplace/${product.id}`;
          const existing = await admin.read(marketplacePath, listingSchema);
          if (
            existing !== null &&
            (existing.sellerUid ?? existing.ownerUid) !== product.sellerUid
          ) {
            throw new ShopError("Un autre produit utilise déjà cet identifiant MSDN.", 409);
          }
          // An e-book is listed in the MSDN E-books library, never duplicated in Marketplace.
          // An older Marketplace copy is explicitly retired when the product is an e-book.
          if (product.destinations.marketplace || existing !== null) {
            const listed =
              productType !== "ebook" &&
              product.active &&
              product.moderationStatus !== "blocked" &&
              product.destinations.marketplace;
            await admin.patch(marketplacePath, {
              id: product.id,
              productId: product.id,
              sellerUid: product.sellerUid,
              ownerUid: product.sellerUid,
              sellerName: store.sellerName,
              title: product.title,
              description: product.description,
              category: product.category,
              type: productType,
              productType,
              price: effectivePrice(product),
              affiliateEnabled: product.affiliateEnabled === true,
              affiliateRate: product.affiliateEnabled === true ? product.affiliateRate ?? 0 : 0,
              image: product.image ?? "",
              source: "ms-digital-shop",
              sourceProductPath: `msdn/v3/shop/products/${product.id}`,
              updatedAt: now,
              createdAt: product.createdAt,
              active: listed,
              published: listed,
              status: listed ? "published" : "removed",
            });
          }
          // Publish catalog metadata only. The paid PDF remains private in Shop and is never copied
          // to the public MSDN database; checkout and delivery happen through the Shop order flow.
          const ebookPath = `msdn/v3/publicConfig/ebooks/${product.id}`;
          const previousEbook = await admin.read(ebookPath, jsonValueSchema);
          const ebookSelected = productType === "ebook" && product.destinations.ebooks;
          const ebookListed = ebookSelected && product.active && product.moderationStatus !== "blocked";
          if (ebookListed) {
            await admin.patch(ebookPath, {
              id: product.id,
              title: product.title,
              description: product.description,
              category: product.category,
              type: productType,
              productType,
              price: effectivePrice(product),
              affiliateEnabled: product.affiliateEnabled === true,
              affiliateRate: product.affiliateEnabled === true ? product.affiliateRate ?? 0 : 0,
              image: product.image ?? "",
              paymentProvider: "ms-chop",
              contentSource: "ms-digital-shop",
              shopProductId: product.id,
              ownerUid: product.sellerUid,
              sellerUid: product.sellerUid,
              sellerName: store.sellerName,
              audience: "users",
              active: true,
              published: true,
              status: "published",
              isFree: effectivePrice(product) <= 0,
              createdAt: product.createdAt,
              updatedAt: now,
              source: "ms-digital-shop",
            });
          } else if (previousEbook !== null) {
            await admin.patch(ebookPath, {
              active: false,
              published: false,
              status: "removed",
              updatedAt: now,
            });
          }
          await admin.patch(`msdn/v3/shop/products/${product.id}`, {
            type: productType,
            syncErrors: errors.length > 0 ? errors.join(" ") : null,
            syncUpdatedAt: now,
          });
          await admin.patch(`msdn/v3/shop/audit/${crypto.randomUUID()}`, {
            actorUid: user.uid,
            action: "synchronize_product",
            productId: product.id,
            createdAt: now,
            destinations: product.destinations,
            errors,
          });
          return Response.json({
            message:
              errors.length > 0
                ? "Certaines destinations n’ont pas pu être synchronisées."
                : "Marketplace et bibliothèque E-books MSDN synchronisés.",
            errors,
          });
        });
      },
    },
  },
});
