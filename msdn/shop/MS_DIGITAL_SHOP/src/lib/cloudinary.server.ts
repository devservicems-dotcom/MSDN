import { z } from "zod";

import { cloudinaryAccount } from "./cloudinary-accounts.server";
import { firebaseAdmin, requireFirebaseUser, ShopError } from "./firebase-admin.server";
import { ADMIN_UID, canManageShop } from "./shop-logic";
import { entitlementsSchema, jsonValueSchema, memberSchema } from "./shop-state";

export const PRODUCT_FILE_FORMATS = [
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
] as const;

export type CloudUploadPurpose =
  | "store_logo"
  | "store_banner"
  | "store_video"
  | "product_image"
  | "product_video"
  | "profile_avatar"
  | "product_file";

type ResourceType = "image" | "video" | "raw";
type DeliveryType = "upload" | "private" | "authenticated";

interface PurposeSpec {
  folder: string;
  resourceType: ResourceType;
  formats: string;
  deliveryType?: DeliveryType;
}

const PURPOSE_CONFIG = {
  store_logo: { folder: "msdn/shop/logos", resourceType: "image", formats: "jpg,jpeg,png,webp" },
  store_banner: {
    folder: "msdn/shop/banners",
    resourceType: "image",
    formats: "jpg,jpeg,png,webp",
  },
  store_video: { folder: "msdn/shop/videos", resourceType: "video", formats: "mp4,mov,webm,m4v" },
  product_image: {
    folder: "msdn/shop/products",
    resourceType: "image",
    formats: "jpg,jpeg,png,webp",
  },
  product_video: {
    folder: "msdn/shop/products-videos",
    resourceType: "video",
    formats: "mp4,mov,webm,m4v",
  },
  profile_avatar: {
    folder: "msdn/shop/avatars",
    resourceType: "image",
    formats: "jpg,jpeg,png,webp",
  },
  product_file: {
    folder: "msdn/shop/files",
    resourceType: "raw",
    formats: PRODUCT_FILE_FORMATS.join(","),
    deliveryType: "private",
  },
} satisfies Record<CloudUploadPurpose, PurposeSpec>;

const requestSchema = z.object({
  purpose: z.enum([
    "store_logo",
    "store_banner",
    "store_video",
    "product_image",
    "product_video",
    "profile_avatar",
    "product_file",
  ]),
  productId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,128}$/u)
    .optional(),
  extension: z.enum(PRODUCT_FILE_FORMATS).optional(),
});

export interface CloudinaryStatus {
  configured: boolean;
}

export async function cloudinaryStatus(): Promise<CloudinaryStatus> {
  return { configured: (await cloudinaryAccount()) !== null };
}

async function sha1Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-1", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface CloudinarySignature {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  allowedFormats: string;
  resourceType: ResourceType;
  deliveryType: DeliveryType;
  publicId?: string;
}

interface UploadSignatureParameters {
  allowed_formats: string;
  timestamp: string;
  public_id?: string;
  type?: string;
  folder?: string;
}

function cloudinarySigningString(parameters: UploadSignatureParameters): string {
  return Object.entries(parameters)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")
    .toSorted(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

export async function signCloudinaryUpload(request: Request): Promise<CloudinarySignature> {
  const cfg = await cloudinaryAccount();
  if (cfg === null) {
    throw new ShopError(
      "Cloudinary n’est pas configuré pour MS CHOP. Le Fondateur doit ajouter le compte Cloudinary.",
      503,
    );
  }
  const user = await requireFirebaseUser(request);
  const raw = await request.text();
  if (raw.length > 4000) {
    throw new ShopError("Demande trop volumineuse.", 413);
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new ShopError("Demande invalide.", 400);
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    throw new ShopError("Type de média non pris en charge.", 400);
  }
  const { purpose, productId, extension } = parsed.data;
  if (purpose === "product_file" && (productId === undefined || extension === undefined)) {
    throw new ShopError("Produit ou format de fichier manquant.", 400);
  }
  if (purpose === "product_video" && productId === undefined) {
    throw new ShopError("Identifiant de produit manquant pour la vidéo.", 400);
  }
  if (purpose !== "product_file" && purpose !== "product_video" && (productId !== undefined || extension !== undefined)) {
    throw new ShopError("Demande de média invalide.", 400);
  }
  if (purpose === "product_video" && extension !== undefined) {
    throw new ShopError("Format vidéo invalide.", 400);
  }

  if (user.uid !== ADMIN_UID) {
    const admin = await firebaseAdmin();
    const member = await admin.read(`msdn/v3/users/${user.uid}`, memberSchema);
    if (member?.banned === true) {
      throw new ShopError("Compte indisponible.", 403);
    }
    const [rights, rawStores] = await Promise.all([
      admin.read(`msdn/v3/shop/entitlements/${user.uid}`, entitlementsSchema),
      admin.read(`msdn/v3/shop/stores`, jsonValueSchema),
    ]);
    const ownsStore = rawStores !== null && typeof rawStores === "object" && !Array.isArray(rawStores)
      ? Object.entries(rawStores).some(([id, value]) => {
          if (!value || typeof value !== "object" || Array.isArray(value)) return false;
          const owner = (value as Record<string, unknown>).ownerUid;
          return (typeof owner === "string" ? owner : id) === user.uid;
        })
      : false;
    const storeMedia = purpose === "store_logo" || purpose === "store_banner" || purpose === "store_video";
    // Un membre banni a déjà été refusé plus haut.
    const firstShopMedia = storeMedia && !ownsStore;
    if (!firstShopMedia && !canManageShop(member, rights, ownsStore)) {
      throw new ShopError("Les droits nécessaires pour envoyer ce média ne sont pas réunis.", 403);
    }
    if ((purpose === "product_file" || purpose === "product_video") && productId !== undefined) {
      const product = await admin.read(
        `msdn/v3/shop/products/${productId}`,
        z.object({ sellerUid: z.string(), storeId: z.string().optional() }).loose(),
      );
      if (product === null || product.sellerUid !== user.uid) {
        throw new ShopError("Ce produit ne vous appartient pas ou n’existe pas.", 403);
      }
      const store = await admin.read(`msdn/v3/shop/stores/${product.storeId ?? user.uid}`, z.object({ ownerUid: z.string().optional() }).loose());
      if (store === null || (store.ownerUid ?? product.storeId ?? user.uid) !== user.uid) {
        throw new ShopError("La boutique de ce produit ne vous appartient pas.", 403);
      }
    }
  }

  const spec: PurposeSpec = { ...PURPOSE_CONFIG[purpose] };
  // PDFs must be stored as authenticated image assets so Cloudinary can rasterize
  // and watermark every page while keeping both source and derived documents private.
  if (purpose === "product_file" && extension === "pdf") {
    spec.resourceType = "image";
    spec.deliveryType = "authenticated";
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const deliveryType = spec.deliveryType ?? "upload";
  const folder = purpose === "product_video" && productId !== undefined
    ? `${spec.folder}/${user.uid}/${productId}`
    : `${spec.folder}/${user.uid}`;
  const publicId =
    purpose === "product_file" && productId !== undefined && extension !== undefined
      ? `${folder}/${productId}/file-${crypto.randomUUID()}${extension === "pdf" ? "" : `.${extension}`}`
      : undefined;
  const parameters: UploadSignatureParameters = {
    allowed_formats: spec.formats,
    timestamp: String(timestamp),
  };
  if (publicId === undefined) {
    parameters.folder = folder;
  } else {
    parameters["public_id"] = publicId;
    parameters["type"] = deliveryType;
  }
  const signature = await sha1Hex(`${cloudinarySigningString(parameters)}${cfg.apiSecret}`);

  const result: CloudinarySignature = {
    cloudName: cfg.cloudName,
    apiKey: cfg.apiKey,
    timestamp,
    signature,
    folder,
    allowedFormats: spec.formats,
    resourceType: spec.resourceType,
    deliveryType,
  };
  if (publicId === undefined) {
    return result;
  }
  result.publicId = publicId;
  return result;
}
