import { z } from "zod";

import type { UploadedProductFile } from "./cloudinary-client";
import { auth } from "./firebase";
import { postShop, shopPath } from "./shop-api-client";
import type { Product } from "./shop-logic";

const replySchema = z.object({ ok: z.boolean().optional(), message: z.string().optional() });

export async function saveShopProduct(
  product: Product,
  uploadedFile?: UploadedProductFile & { name: string },
): Promise<void> {
  const reply = await postShop(
    "/api/public/shop-product",
    JSON.stringify({ product, file: uploadedFile }),
    replySchema,
  );
  if (!reply.sent) {
    throw new Error(
      reply.reason === "signed_out"
        ? "Connectez-vous avant d’enregistrer le produit."
        : "Connexion interrompue pendant l’enregistrement du produit.",
    );
  }
  if (!reply.ok) {
    throw new Error(reply.data?.message ?? "Le produit n’a pas pu être enregistré.");
  }
}

// Deletes a product through the server, which checks that the caller owns it.
export async function deleteShopProduct(productId: string): Promise<void> {
  const user = auth().currentUser;
  if (user === null) {
    throw new Error("Connectez-vous avant de supprimer le produit.");
  }
  let response: Response;
  try {
    response = await fetch(
      `${shopPath("/api/public/shop-product")}?id=${encodeURIComponent(productId)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${await user.getIdToken()}` } },
    );
  } catch {
    throw new Error("Connexion interrompue pendant la suppression.");
  }
  if (!response.ok) {
    const reply = replySchema.safeParse(await response.json().catch(() => null));
    throw new Error(
      (reply.success ? reply.data.message : undefined) ?? "Le produit n’a pas pu être supprimé.",
    );
  }
}
