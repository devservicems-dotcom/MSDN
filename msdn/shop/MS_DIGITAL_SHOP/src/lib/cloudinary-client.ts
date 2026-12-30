import { z } from "zod";

import { auth } from "./firebase";
import { shopPath } from "./shop-api-client";

export type CloudUploadPurpose =
  | "store_logo"
  | "store_banner"
  | "store_video"
  | "product_image"
  | "product_video"
  | "profile_avatar"
  | "product_file";

const signSchema = z.object({
  cloudName: z.string(),
  apiKey: z.string(),
  timestamp: z.number(),
  signature: z.string(),
  folder: z.string(),
  allowedFormats: z.string(),
  resourceType: z.enum(["image", "video", "raw"]),
  deliveryType: z.enum(["upload", "private", "authenticated"]),
  publicId: z.string().optional(),
});
type SignResponse = z.infer<typeof signSchema>;
const uploadedSchema = z.object({
  secure_url: z.string().min(1),
  public_id: z.string().min(1),
  format: z.string().optional(),
  error: z.object({ message: z.string().optional() }).optional(),
});

interface CloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
  format: string;
}

function uploadToCloudinary(
  file: File,
  signed: SignResponse,
  onProgress?: (pct: number) => void,
): Promise<CloudinaryUploadResult> {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("api_key", signed.apiKey);
    fd.append("timestamp", String(signed.timestamp));
    fd.append("signature", signed.signature);
    fd.append("allowed_formats", signed.allowedFormats);
    if (signed.publicId === undefined) {
      fd.append("folder", signed.folder);
    } else {
      fd.append("public_id", signed.publicId);
      fd.append("type", signed.deliveryType);
    }

    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `https://api.cloudinary.com/v1_1/${signed.cloudName}/${signed.resourceType}/upload`,
    );
    xhr.timeout = 180_000;
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    });
    xhr.addEventListener("load", () => {
      let body: unknown;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        reject(new Error("Réponse invalide pendant l’envoi du fichier."));
        return;
      }
      const data = uploadedSchema.safeParse(body);
      if (xhr.status >= 200 && xhr.status < 300 && data.success) {
        onProgress?.(100);
        resolve({
          secureUrl: data.data.secure_url,
          publicId: data.data.public_id,
          format: data.data.format ?? "",
        });
        return;
      }
      const error = z
        .object({ error: z.object({ message: z.string().optional() }).optional() })
        .safeParse(body);
      reject(
        new Error(
          error.success
            ? (error.data.error?.message ?? "Cloudinary a refusé le fichier.")
            : "Cloudinary a refusé le fichier.",
        ),
      );
    });
    xhr.addEventListener("error", () => {
      reject(new Error("Connexion interrompue pendant l’envoi du fichier."));
    });
    xhr.addEventListener("timeout", () => {
      reject(new Error("L’envoi du fichier a expiré. Réessayez avec une connexion plus stable."));
    });
    xhr.send(fd);
  });
}

async function requestSignature(
  token: string,
  purpose: CloudUploadPurpose,
  extra: { productId?: string; extension?: string } = {},
): Promise<SignResponse> {
  const response = await fetch(shopPath("/api/public/shop-cloud-sign"), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ purpose, ...extra }),
  });
  if (!response.ok) {
    const failure = z
      .object({ message: z.string().optional() })
      .safeParse(await response.json().catch(() => null));
    throw new Error(
      failure.success
        ? (failure.data.message ?? "Impossible de préparer l’envoi.")
        : "Impossible de préparer l’envoi.",
    );
  }
  const signed = signSchema.safeParse(await response.json());
  if (!signed.success) {
    throw new Error("La signature Cloudinary est invalide. Réessayez.");
  }
  return signed.data;
}

// Images et vidéos de boutique : envoi Cloudinary signé uniquement. Aucun repli vers Firebase Storage :
// si Cloudinary n’est pas configuré, le vendeur voit un message clair au lieu d’un envoi silencieux ailleurs.
export async function uploadShopMedia(
  file: File,
  purpose: Exclude<CloudUploadPurpose, "product_file">,
  onProgress?: (pct: number) => void,
  productId?: string,
): Promise<string> {
  const user = auth().currentUser;
  if (user === null) {
    throw new Error("Connectez-vous avant d’envoyer un fichier.");
  }
  const isVideo = purpose === "store_video" || purpose === "product_video";
  const maxBytes = isVideo ? 60 * 1024 * 1024 : 8 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(
      isVideo ? "La vidéo dépasse la limite de 60 Mo." : "L’image dépasse la limite de 8 Mo.",
    );
  }
  if (purpose === "product_video" && !productId) {
    throw new Error("Identifiant du produit requis pour enregistrer sa vidéo.");
  }
  const signed = await requestSignature(await user.getIdToken(), purpose, productId ? { productId } : {});
  if (signed.deliveryType !== "upload" || signed.resourceType === "raw") {
    throw new Error("Configuration d’envoi média invalide.");
  }
  return (await uploadToCloudinary(file, signed, onProgress)).secureUrl;
}

export interface UploadedProductFile {
  publicId: string;
  format: string;
}

// PDFs use image/authenticated for server-side page watermarking; other paid files use raw/private.
export async function uploadShopProductFile(
  file: File,
  productId: string,
  onProgress?: (pct: number) => void,
): Promise<UploadedProductFile> {
  const user = auth().currentUser;
  if (user === null) {
    throw new Error("Connectez-vous avant d’envoyer un fichier.");
  }
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const allowed = new Set([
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
  if (!allowed.has(extension)) {
    throw new Error(
      "Format non pris en charge. Utilisez PDF, EPUB, ZIP, DOC/DOCX, PPT/PPTX, XLS/XLSX, TXT ou CSV.",
    );
  }
  if (file.size === 0 || file.size > 50 * 1024 * 1024) {
    throw new Error("Le fichier doit peser entre 1 octet et 50 Mo.");
  }
  const signed = await requestSignature(await user.getIdToken(), "product_file", {
    productId,
    extension,
  });
  const pdf = extension === "pdf";
  if (
    signed.publicId === undefined ||
    (pdf && (signed.resourceType !== "image" || signed.deliveryType !== "authenticated")) ||
    (!pdf && (signed.resourceType !== "raw" || signed.deliveryType !== "private"))
  ) {
    throw new Error("Configuration du fichier Cloudinary invalide.");
  }
  const upload = await uploadToCloudinary(file, signed, onProgress);
  return { publicId: upload.publicId, format: upload.format || extension };
}
