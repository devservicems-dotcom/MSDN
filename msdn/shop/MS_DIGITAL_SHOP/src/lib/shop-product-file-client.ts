import { z } from "zod";

import type { UploadedProductFile } from "./cloudinary-client";
import { postShop } from "./shop-api-client";

const replySchema = z.object({ ok: z.boolean().optional(), message: z.string().optional() });

export async function saveShopProductFile(
  productId: string,
  file: UploadedProductFile,
  name: string,
): Promise<void> {
  const reply = await postShop(
    "/api/public/shop-file",
    JSON.stringify({ productId, publicId: file.publicId, format: file.format, name }),
    replySchema,
  );
  if (!reply.sent) {
    throw new Error(
      reply.reason === "signed_out"
        ? "Connectez-vous avant d’enregistrer le fichier."
        : "Connexion interrompue pendant l’enregistrement du fichier.",
    );
  }
  if (!reply.ok) {
    throw new Error(reply.data?.message ?? "Le fichier n’a pas pu être enregistré.");
  }
}
