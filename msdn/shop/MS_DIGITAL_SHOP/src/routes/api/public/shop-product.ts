import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { ADMIN_UID, canManageShop, normalizeProductType } from "@/lib/shop-logic";
import { isExpectedProductFilePublicId } from "@/lib/shop-download-security";
import {
  entitlementsSchema,
  memberSchema,
  productSchema,
  productTypeSchema,
  storeSchema,
} from "@/lib/shop-state";
import type { JsonObject } from "@/lib/shop-state";

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const fileFormatSchema = z.enum([
  "pdf",
  "epub",
  "zip",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
  "txt",
  "csv",
]);
const productInputSchema = z
  .object({
    id: idSchema,
    sellerUid: idSchema,
    storeId: idSchema.optional(),
    storeName: z.string().trim().min(1).max(180),
    title: z.string().trim().min(1).max(120),
    description: z.string().max(2000),
    type: productTypeSchema,
    category: z.string().trim().min(1).max(120),
    price: z.number().min(0),
    promoPrice: z.number().min(0).nullable().optional(),
    affiliateEnabled: z.boolean().default(false),
    affiliateRate: z.number().int().min(0).max(50).default(0),
    stock: z.number().min(0).nullable().optional(),
    shippingFee: z.number().min(0).nullable().optional(),
    image: z.string().max(2048).optional(),
    destinations: z
      .object({ shop: z.boolean(), marketplace: z.boolean(), ebooks: z.boolean() })
      .strict(),
    active: z.boolean(),
    ticketingEnabled: z.boolean().optional().default(false),
    eventDate: z.string().trim().max(80).optional(),
    eventLocation: z.string().trim().max(240).optional(),
    createdAt: z.number().nonnegative().optional(),
    updatedAt: z.number().nonnegative().optional(),
  })
  .strict()
  .superRefine((product, ctx) => {
    if (product.affiliateEnabled && (product.affiliateRate < 10 || product.affiliateRate > 50)) {
      ctx.addIssue({ code: "custom", path: ["affiliateRate"], message: "Le taux affilié doit être compris entre 10 et 50 %." });
    }
    if (product.ticketingEnabled && product.type !== "formation") {
      ctx.addIssue({ code: "custom", path: ["ticketingEnabled"], message: "La billetterie est réservée aux formations et événements." });
    }
    if (product.ticketingEnabled && (!product.eventDate || !product.eventLocation)) {
      ctx.addIssue({ code: "custom", path: ["eventDate"], message: "Date et lieu requis pour un billet." });
    }
  });
const fileInputSchema = z
  .object({
    publicId: z.string().min(1).max(320),
    format: fileFormatSchema,
    name: z.string().trim().min(1).max(255),
  })
  .strict();
const requestSchema = z
  .object({ product: productInputSchema, file: fileInputSchema.optional() })
  .strict();
const existingFileSchema = z.object({ sellerUid: z.string() }).loose();

export const Route = createFileRoute("/api/public/shop-product")({
  server: {
    handlers: {
      // Public catalogue of Member-published e-books. Read through Admin SDK so that paid PDF
      // URLs remain private; only the public metadata required by the Shop is returned.
      GET: async () => {
        const { firebaseAdmin } = await import("@/lib/firebase-admin.server");
        const admin = await firebaseAdmin();
        const raw = await admin.read("msdn/v3/publicEbooks", z.record(z.string(), z.unknown()));
        const items = Object.entries(raw ?? {}).flatMap(([id, value]) => {
          if (value === null || typeof value !== "object" || Array.isArray(value)) return [];
          const row = value as Record<string, unknown>;
          const status = String(row.status ?? "").toLowerCase();
          if (row.active !== true || row.published !== true || status !== "published" || String(row.accessLevel ?? "public").toLowerCase() !== "public") return [];
          const title = String(row.title ?? row.name ?? "").trim().slice(0, 120);
          const sellerUid = String(row.sellerUid ?? row.ownerUid ?? "").trim();
          const price = Number(row.price);
          if (!title || !sellerUid || !Number.isSafeInteger(price) || price < 0) return [];
          const image = String(row.image ?? "");
          return [{
            id,
            source: "member-marketplace",
            sellerUid,
            storeName: String(row.storeName ?? row.sellerName ?? "E-books MSDN").trim().slice(0, 120),
            title,
            description: String(row.description ?? "").trim().slice(0, 2000),
            type: "ebook",
            category: String(row.category ?? "E-books").trim().slice(0, 80),
            price,
            promoPrice: null,
            image: image.startsWith("https://") ? image : "",
            destinations: { shop: true, marketplace: false, ebooks: true },
            active: true,
            createdAt: Number(row.createdAt) || Number(row.publishedAt) || 0,
            updatedAt: Number(row.updatedAt) || Number(row.publishedAt) || Number(row.createdAt) || 0,
            moderationStatus: "approved",
          }];
        }).slice(0, 300);
        return Response.json({ items }, { headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" } });
      },
      // Deleting a product is decided here, by its owner only: the database rules refuse a
      // client-side deletion of a moderated product, which used to leave it hidden for good.
      DELETE: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          const productId = idSchema.safeParse(new URL(request.url).searchParams.get("id") ?? "");
          if (!productId.success) {
            throw new ShopError("Produit invalide.");
          }
          const admin = await firebaseAdmin();
          const canonicalPath = `msdn/v3/shop/products/${productId.data}`;
          const existingRaw = await admin.read(canonicalPath, z.unknown());
          const existing = existingRaw && typeof existingRaw === "object" && !Array.isArray(existingRaw)
            ? existingRaw as Record<string, unknown>
            : null;
          const now = Date.now();
          const mirrorPaths = [
            `msdn/v3/publicMarketplace/${productId.data}`,
            `msdn/v3/shop/publicMarketplace/${productId.data}`,
            `msdn/v3/publicConfig/marketplace/${productId.data}`,
            `msdn/v3/publicConfig/ebooks/${productId.data}`,
            `msdn/v3/publicEbooks/${productId.data}`,
            `publicMarketplace/${productId.data}`,
            `publicConfig/marketplace/${productId.data}`,
            `publicConfig/ebooks/${productId.data}`,
            `publicEbooks/${productId.data}`,
          ];
          const mirrors = await Promise.all(mirrorPaths.map((path) => admin.read(path, z.unknown())));
          const source = existing ?? mirrors.find((value) => value !== null && typeof value === "object" && !Array.isArray(value)) as Record<string, unknown> | undefined;
          if (!source) return Response.json({ ok: true });
          const sellerUid = String(source.sellerUid ?? source.ownerUid ?? source.uid ?? "");
          if (!sellerUid) throw new ShopError("Propriétaire du produit introuvable. Contactez l’assistance.", 409);
          if (sellerUid !== user.uid && user.uid !== ADMIN_UID) {
            throw new ShopError("Ce produit ne vous appartient pas.", 403);
          }
          const mirrorUpdates: JsonObject = {};
          for (let index = 0; index < mirrorPaths.length; index += 1) {
            const mirror = mirrors[index];
            if (mirror === null || typeof mirror !== "object" || Array.isArray(mirror)) continue;
            const record = mirror as Record<string, unknown>;
            const owner = String(record.sellerUid ?? record.ownerUid ?? record.uid ?? "");
            if (owner !== "" && owner !== sellerUid) {
              throw new ShopError("Une copie publique liée à cet identifiant appartient à un autre vendeur. Contactez l’assistance.", 409);
            }
            const mirrorPath = mirrorPaths[index] ?? "";
            const relative = mirrorPath.startsWith("msdn/v3/")
              ? mirrorPath.slice("msdn/v3/".length)
              : "";
            if (relative !== "") {
              for (const [field, value] of Object.entries({ active: false, published: false, status: "removed", removedAt: now, removedBy: user.uid, updatedAt: now })) {
                mirrorUpdates[`${relative}/${field}`] = value;
              }
            }
          }
          if (existing) {
            for (const [field, value] of Object.entries({ active: false, published: false, status: "removed", removedAt: now, removedBy: user.uid, updatedAt: now })) {
              mirrorUpdates[`shop/products/${productId.data}/${field}`] = value;
            }
            mirrorUpdates[`shop/products/${productId.data}/destinations/shop`] = false;
            mirrorUpdates[`shop/products/${productId.data}/destinations/marketplace`] = false;
            mirrorUpdates[`shop/products/${productId.data}/destinations/ebooks`] = false;
          }
          const requestPaths = [`productRequests/${sellerUid}/${productId.data}`];
          const requestSnapshots = await Promise.all(requestPaths.map((path) => admin.read(`msdn/v3/${path}`, z.unknown())));
          requestSnapshots.forEach((request, index) => {
            if (request !== null) mirrorUpdates[`${requestPaths[index]}/status`] = "removed";
          });
          if (Object.keys(mirrorUpdates).length > 0) await admin.patch("msdn/v3", mirrorUpdates);
          for (let index = 0; index < mirrorPaths.length; index += 1) {
            const mirrorPath = mirrorPaths[index] ?? "";
            if (mirrorPath !== "" && !mirrorPath.startsWith("msdn/v3/") && mirrors[index] !== null) {
              await admin.patch(mirrorPath, {
                active: false, published: false, status: "removed", removedAt: now, removedBy: user.uid, updatedAt: now,
              });
            }
          }
          const legacyRequest = await admin.read(`productRequests/${sellerUid}/${productId.data}`, z.unknown());
          if (legacyRequest !== null) await admin.patch(`productRequests/${sellerUid}/${productId.data}`, { status: "removed", removedAt: now, updatedAt: now });
          // Preserve files, paid orders and entitlements: buyers keep their previously purchased access.
          await admin.patch(`msdn/v3/shop/audit/${crypto.randomUUID()}`, {
            actorUid: user.uid, action: "delete_product", productId: productId.data, createdAt: Date.now(),
          });
          return Response.json({ ok: true });
        }, "Suppression du produit indisponible. Réessayez.");
      },
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          const raw = await request.text();
          if (raw.length > 12_000) {
            throw new ShopError("Demande trop volumineuse.", 413);
          }
          let input: unknown;
          try {
            input = JSON.parse(raw);
          } catch {
            throw new ShopError("Demande invalide.");
          }
          const body = requestSchema.safeParse(input);
          if (!body.success) {
            throw new ShopError("Informations du produit invalides.");
          }

          const { product: submittedProduct, file } = body.data;
          const product = { ...submittedProduct, type: normalizeProductType(submittedProduct.type, submittedProduct.category, submittedProduct.title, submittedProduct.description) };
          if (product.sellerUid !== user.uid) {
            throw new ShopError("Vous ne pouvez enregistrer que vos propres produits.", 403);
          }
          if (product.destinations.ebooks && product.type !== "ebook") {
            throw new ShopError("Seuls les eBooks peuvent être publiés dans MSDN E-books.");
          }
          if (file !== undefined && !["ebook", "fichier", "formation"].includes(product.type)) {
            throw new ShopError("Un fichier livré ne peut être associé qu’à un produit numérique.");
          }

          const admin = await firebaseAdmin();
          const storeId = product.storeId ?? user.uid;
          const [store, existing] = await Promise.all([
            admin.read(`msdn/v3/shop/stores/${storeId}`, storeSchema),
            admin.read(`msdn/v3/shop/products/${product.id}`, productSchema),
          ]);
          if (user.uid !== ADMIN_UID) {
            const [member, rights] = await Promise.all([
              admin.read(`msdn/v3/users/${user.uid}`, memberSchema),
              admin.read(`msdn/v3/shop/entitlements/${user.uid}`, entitlementsSchema),
            ]);
            if (!canManageShop(member, rights, store?.ownerUid === user.uid)) {
              throw new ShopError("Vos droits vendeur ne permettent pas cet enregistrement.", 403);
            }
          }
          if (store === null || store.ownerUid !== user.uid) {
            throw new ShopError("Cette boutique ne vous appartient pas.", 403);
          }
          if (
            existing !== null &&
            (existing.id !== product.id ||
              existing.sellerUid !== user.uid ||
              existing.moderationStatus === "blocked")
          ) {
            throw new ShopError("Ce produit ne peut pas être modifié par ce compte.", 403);
          }

          const now = Date.now();
          const storedStoreName = store.name?.trim();
          const productDoc: JsonObject = {
            ...existing,
            id: product.id,
            sellerUid: user.uid,
            storeId,
            storeName:
              storedStoreName === undefined || storedStoreName === ""
                ? product.storeName
                : storedStoreName,
            title: product.title.trim(),
            description: product.description.trim(),
            type: product.type,
            category: product.category.trim(),
            price: product.price,
            promoPrice: product.promoPrice ?? null,
            affiliateEnabled: product.affiliateEnabled,
            affiliateRate: product.affiliateEnabled ? product.affiliateRate : 0,
            stock: product.stock ?? null,
            shippingFee: product.shippingFee ?? null,
            image: product.image ?? "",
            destinations: product.destinations,
            active: product.active,
            ticketingEnabled: product.ticketingEnabled,
            eventDate: product.ticketingEnabled ? product.eventDate ?? "" : "",
            eventLocation: product.ticketingEnabled ? product.eventLocation ?? "" : "",
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          };
          const updates: JsonObject = { [`products/${product.id}`]: productDoc };

          if (file !== undefined) {
            if (!isExpectedProductFilePublicId(file.publicId, user.uid, product.id, file.format)) {
              throw new ShopError("Le fichier Cloudinary ne correspond pas à ce produit.", 403);
            }
            const filePath = `msdn/v3/shop/productFiles/${product.id}`;
            const currentFile = await admin.read(filePath, existingFileSchema);
            if (currentFile !== null && currentFile.sellerUid !== user.uid) {
              throw new ShopError("Ce fichier appartient à un autre vendeur.", 403);
            }
            const cleanName = Array.from(file.name)
              .filter((character) => character >= " " && character !== "\u007F")
              .join("")
              .slice(0, 180);
            if (cleanName === "") {
              throw new ShopError("Nom de fichier invalide.");
            }
            updates[`productFiles/${product.id}`] = {
              sellerUid: user.uid,
              storagePath: `shop/${user.uid}/products/${product.id}/file-cloudinary.${file.format}`,
              name: cleanName,
              cloudinaryPublicId: file.publicId,
              cloudinaryFormat: file.format,
              cloudinaryResourceType: file.format === "pdf" ? "image" : "raw",
              cloudinaryDeliveryType: file.format === "pdf" ? "authenticated" : "private",
            };
          }

          // Firebase REST PATCH supports slash-delimited update paths; this updates only these
          // records atomically and does not replace the products or productFiles collections.
          await admin.patch("msdn/v3/shop", updates);
          return Response.json({ ok: true });
        }, "Enregistrement du produit indisponible. Réessayez.");
      },
    },
  },
});
