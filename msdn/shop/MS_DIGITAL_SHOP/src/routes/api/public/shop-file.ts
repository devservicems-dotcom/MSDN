import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { ADMIN_UID, canManageShop } from "@/lib/shop-logic";
import { isExpectedProductFilePublicId } from "@/lib/shop-download-security";
import { entitlementsSchema, memberSchema, productSchema } from "@/lib/shop-state";

const productIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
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
const requestSchema = z.object({
  productId: productIdSchema,
  publicId: z.string().min(1).max(320),
  format: fileFormatSchema,
  name: z.string().trim().min(1).max(255),
});
const existingFileSchema = z.object({ sellerUid: z.string() }).loose();

export const Route = createFileRoute("/api/public/shop-file")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          const raw = await request.text();
          if (raw.length > 2000) {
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
            throw new ShopError("Métadonnées du fichier invalides.");
          }

          const { productId, publicId, format, name } = body.data;
          const admin = await firebaseAdmin();
          const product = await admin.read(
            `msdn/v3/shop/products/${productId}`,
            productSchema,
          );
          if (
            product === null ||
            product.id !== productId ||
            !["ebook", "fichier", "formation"].includes(product.type) ||
            (product.sellerUid !== user.uid && user.uid !== ADMIN_UID)
          ) {
            throw new ShopError("Produit non autorisé.", 403);
          }

          if (user.uid !== ADMIN_UID) {
            const [member, rights, store] = await Promise.all([
              admin.read(`msdn/v3/users/${user.uid}`, memberSchema),
              admin.read(`msdn/v3/shop/entitlements/${user.uid}`, entitlementsSchema),
              admin.read(`msdn/v3/shop/stores/${product.storeId ?? user.uid}`, z.object({ ownerUid: z.string().optional() }).loose()),
            ]);
            if (!canManageShop(member, rights, store !== null && (store.ownerUid ?? product.storeId ?? user.uid) === user.uid)) {
              throw new ShopError("Vos droits vendeur ne permettent pas cet envoi.", 403);
            }
          }

          const pdfAsset = format === "pdf";
          if (!isExpectedProductFilePublicId(publicId, user.uid, productId, format)) {
            throw new ShopError("Le fichier Cloudinary ne correspond pas à ce produit.", 403);
          }

          const path = `msdn/v3/shop/productFiles/${productId}`;
          const current = await admin.read(path, existingFileSchema);
          if (current !== null && current.sellerUid !== user.uid && user.uid !== ADMIN_UID) {
            throw new ShopError("Ce fichier appartient à un autre vendeur.", 403);
          }

          const cleanName = Array.from(name)
            .filter((character) => character >= " " && character !== "\u007F")
            .join("")
            .slice(0, 180);
          if (cleanName === "") {
            throw new ShopError("Nom de fichier invalide.");
          }
          await admin.patch(path, {
            sellerUid: user.uid,
            storagePath: `shop/${user.uid}/products/${productId}/file-cloudinary.${format}`,
            name: cleanName,
            cloudinaryPublicId: publicId,
            cloudinaryFormat: format,
            cloudinaryResourceType: pdfAsset ? "image" : "raw",
            cloudinaryDeliveryType: pdfAsset ? "authenticated" : "private",
          });
          return Response.json({ ok: true });
        }, "Le fichier du produit n’a pas pu être enregistré.");
      },
    },
  },
});
