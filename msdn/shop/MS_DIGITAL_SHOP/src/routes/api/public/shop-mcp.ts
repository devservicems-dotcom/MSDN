import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  canCreateShop,
  canManageShop,
  isVip,
  shopMcpKeyPath,
  shopMcpOwnsProduct,
  shopMcpUidFromKey,
} from "@/lib/shop-logic";
import {
  entitlementsSchema,
  escrowOrderSchema,
  jsonValueSchema,
  memberSchema,
  productSchema,
  storeSchema,
} from "@/lib/shop-state";
import type { JsonObject, JsonValue } from "@/lib/shop-state";
import type { FirebaseAdmin } from "@/lib/firebase-admin.server";
import { constantTimeEqual } from "@/lib/firebase-admin.server";
import { escrowTotals } from "@/lib/escrow-logic";
import { cloudinaryAccount } from "@/lib/cloudinary-accounts.server";
import { buildCoverSvg, buildSimplePdf } from "@/lib/simple-pdf";

const MCP_PERMISSIONS = [
  "store.read", "store.create", "store.update", "store.archive", "store.delete",
  "products.read", "products.create", "products.update", "products.delete",
  "media.upload", "customers.read", "analytics.read", "withdrawals.request",
] as const;
const mcpPermissionSchema = z.enum(MCP_PERMISSIONS);
type McpPermission = (typeof MCP_PERMISSIONS)[number];
const keyRecordSchema = z.object({
  hash: z.string().regex(/^[a-f0-9]{64}$/u),
  permissions: z.array(mcpPermissionSchema).max(MCP_PERMISSIONS.length),
  updatedAt: z.number(),
  revoked: z.boolean(),
});
const TOOL_PERMISSION: Record<string, McpPermission> = {
  create_store: "store.create", get_store: "store.read", update_store: "store.update", archive_store: "store.archive", delete_store: "store.delete",
  list_products: "products.read", create_product: "products.create", update_product: "products.update",
  deactivate_product: "products.delete", delete_product: "products.delete", purge_product: "products.delete", publish_ebook: "products.create", get_market_insights: "analytics.read", preview_ebook: "products.read",
  upload_media_from_url: "media.upload", upload_media: "media.upload", list_customers: "customers.read", get_shop_analytics: "analytics.read",
  get_store_recommendations: "analytics.read", request_withdrawal: "withdrawals.request",
  create_motion_design: "media.upload",
};
function hasToolPermission(permissions: readonly McpPermission[], toolName: string): boolean {
  const required = TOOL_PERMISSION[toolName];
  return required !== undefined && permissions.includes(required);
}
function visibleTools(permissions: readonly McpPermission[]) {
  return tools.filter((tool) => hasToolPermission(permissions, tool.name));
}
async function writeMcpAudit(admin: FirebaseAdmin, uid: string, tool: string): Promise<void> {
  const id = `${Date.now()}-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  await admin.patch(`msdn/v3/shop/mcpAudit/${uid}/${id}`, {
    tool, actorUid: uid, createdAt: Date.now(), source: "claude-mcp",
  });
}
const secureUrlOrEmpty = z.string().trim().max(2048).refine(
  (value) => value === "" || /^https:\/\//i.test(value),
  "Une adresse HTTPS valide est requise.",
);
// Image envoyée directement par Claude (sans lien) : soit un SVG écrit par Claude, soit un PNG/JPEG/WebP en base64.
const inlineImageShape = {
  imageSvg: z.string().max(60_000).optional(),
  imageBase64: z.string().max(800_000).optional(),
  imageMime: z.enum(["image/png", "image/jpeg", "image/webp"]).optional(),
};
const productArgs = z
  .object({
    title: z.string().trim().min(1).max(120),
    description: z.string().max(2000).default(""),
    type: z.enum(["ebook", "fichier", "formation", "service", "physique"]).default("service"),
    category: z.string().trim().min(1).max(120).default("Général"),
    price: z.number().min(0),
    promoPrice: z.number().min(0).nullable().optional(),
    stock: z.number().min(0).nullable().optional(),
    shippingFee: z.number().min(0).nullable().optional(),
    image: secureUrlOrEmpty.default(""),
    videoUrl: secureUrlOrEmpty.optional(),
    ...inlineImageShape,
    affiliateEnabled: z.boolean().default(false),
    affiliateRate: z.number().min(10).max(50).optional(),
    destinations: z
      .object({
        shop: z.boolean().default(true),
        marketplace: z.boolean().default(false),
        ebooks: z.boolean().default(false),
      })
      .default({ shop: true, marketplace: false, ebooks: false }),
  })
  .strict();
// Modification : AUCUNE valeur par défaut. Avec Zod 4, partial() sur le schéma de création réappliquait les défauts
// (description vide, type « service », catégorie « Général », image vide, destinations) et effaçait la fiche
// à chaque modification, même pour un simple changement de prix ou de photo.
const productUpdateArgs = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(2000).optional(),
    type: z.enum(["ebook", "fichier", "formation", "service", "physique"]).optional(),
    category: z.string().trim().min(1).max(120).optional(),
    price: z.number().min(0).optional(),
    promoPrice: z.number().min(0).nullable().optional(),
    stock: z.number().min(0).nullable().optional(),
    shippingFee: z.number().min(0).nullable().optional(),
    image: secureUrlOrEmpty.optional(),
    videoUrl: secureUrlOrEmpty.optional(),
    ...inlineImageShape,
    affiliateEnabled: z.boolean().optional(),
    affiliateRate: z.number().min(10).max(50).optional(),
    destinations: z
      .object({ shop: z.boolean().optional(), marketplace: z.boolean().optional(), ebooks: z.boolean().optional() })
      .strict()
      .optional(),
  })
  .strict();
const UNSAFE_SVG = /<script|<foreignObject|\son\w+\s*=|javascript:|(?:href|src)\s*=\s*["']?\s*(?:https?:|\/\/|data:)/iu;
function isSafeSvg(svg: string): boolean {
  return /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/iu.test(svg) && !UNSAFE_SVG.test(svg);
}
interface InlineImageInput {
  imageSvg?: string | undefined;
  imageBase64?: string | undefined;
  imageMime?: "image/png" | "image/jpeg" | "image/webp" | undefined;
}
function hasInlineImage(input: InlineImageInput): boolean {
  return (input.imageSvg ?? "") !== "" || (input.imageBase64 ?? "") !== "";
}
function decodeBase64Image(raw: string, mime: "image/png" | "image/jpeg" | "image/webp"): { bytes: Uint8Array<ArrayBuffer>; ext: string } | null {
  try {
    const binary = atob(raw.replace(/^data:[^,]*,/u, "").replaceAll(/\s+/gu, ""));
    if (binary.length < 32 || binary.length > 4_000_000) return null;
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.codePointAt(index) ?? 0;
    const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const webp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    if (mime === "image/png" && png) return { bytes, ext: "png" };
    if (mime === "image/jpeg" && jpeg) return { bytes, ext: "jpg" };
    if (mime === "image/webp" && webp) return { bytes, ext: "webp" };
    return null;
  } catch {
    return null;
  }
}
const storeArgs = z
  .object({
    storeId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional(),
    name: z.string().trim().min(2).max(80),
    description: z.string().max(2000),
    country: z.string().trim().min(1).max(80),
    locality: z.string().trim().min(1).max(240),
    contact: z.string().trim().min(1).max(160),
    categories: z.array(z.string().trim().min(1).max(120)).min(1).max(20),
    logo: secureUrlOrEmpty.optional(),
    banner: secureUrlOrEmpty.optional(),
    presentationVideo: secureUrlOrEmpty.optional(),
    paymentMethods: z.array(z.enum(["komipay", "moneyfusion"])).max(2).optional(),
    whatsapp: z.string().trim().max(40).optional(),
    phone: z.string().trim().max(40).optional(),
    contactEmail: z.string().trim().max(160).optional(),
    hours: z.string().max(160).optional(),
    delivery: z.string().max(1000).optional(),
    policies: z.string().max(2000).optional(),
    deliveryMode: z.enum(["delivery", "pickup", "both", "none"]).optional(),
    paymentRelease: z.string().max(1000).optional(),
  })
  .strict();
const storeUpdateArgs = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().max(2000).optional(),
  country: z.string().trim().min(1).max(80).optional(),
  location: z.string().trim().max(240).optional(),
  categories: z.array(z.string().trim().min(1).max(120)).min(1).max(20).optional(),
  logo: secureUrlOrEmpty.optional(),
  banner: secureUrlOrEmpty.optional(),
  presentationVideo: secureUrlOrEmpty.optional(),
  paymentMethods: z.array(z.enum(["komipay", "moneyfusion"])).max(2).optional(),
  whatsapp: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(40).optional(),
  contactEmail: z.string().trim().max(160).optional(),
  hours: z.string().max(160).optional(),
  delivery: z.string().max(1000).optional(),
  policies: z.string().max(2000).optional(),
  deliveryMode: z.enum(["delivery", "pickup", "both", "none"]).optional(),
  paymentRelease: z.string().max(1000).optional(),
  status: z.enum(["draft", "published"]).optional(),
}).strict();
// Claude ne peut pas envoyer un fichier local : on accepte donc les liens de partage courants
// (Google Drive, Dropbox) et on les convertit en lien de téléchargement direct avant l'import.
function normalizeMediaUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (host === "drive.google.com" || host === "docs.google.com") {
      const fromPath = /\/file\/d\/([A-Za-z0-9_-]{10,})/u.exec(url.pathname)?.[1];
      const id = fromPath ?? url.searchParams.get("id") ?? "";
      if (/^[A-Za-z0-9_-]{10,}$/u.test(id)) {
        return `https://drive.usercontent.google.com/download?id=${id}&export=download`;
      }
    }
    if (host === "www.dropbox.com" || host === "dropbox.com") {
      url.hostname = "dl.dropboxusercontent.com";
      url.searchParams.delete("dl");
      return url.toString();
    }
    return raw;
  } catch {
    return raw;
  }
}
function errorResult(text: string): JsonObject {
  return { content: [{ type: "text", text }], isError: true };
}
async function cloudinarySignedUpload(
  account: { cloudName: string; apiKey: string; apiSecret: string },
  resource: "image" | "raw",
  parameters: Record<string, string>,
  file: Blob,
  fileName: string,
): Promise<{ secureUrl: string; publicId: string }> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signed: Record<string, string> = { ...parameters, timestamp };
  const base = Object.entries(signed).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, value]) => `${key}=${value}`).join("&");
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(`${base}${account.apiSecret}`));
  const signature = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const form = new FormData();
  form.set("file", file, fileName);
  form.set("api_key", account.apiKey);
  form.set("signature", signature);
  for (const [key, value] of Object.entries(signed)) form.set(key, value);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(account.cloudName)}/${resource}/upload`, {
    method: "POST", body: form, redirect: "manual", signal: AbortSignal.timeout(40000),
  });
  const body: unknown = await response.json().catch(() => null);
  const parsed = z.object({
    secure_url: z.string().url(),
    public_id: z.string(),
    resource_type: z.string().optional(),
    type: z.string().optional(),
    format: z.string().optional(),
  }).safeParse(body);
  if (!response.ok || !parsed.success) throw new Error("Cloudinary a refusé le fichier.");
  // Pour les imports protégés, ne pas enregistrer le produit tant que Cloudinary
  // n'a pas confirmé le bon type de ressource et le bon mode de livraison.
  if (parameters.type !== undefined &&
      (parsed.data.resource_type !== resource || parsed.data.type !== parameters.type)) {
    throw new Error("Cloudinary n’a pas confirmé le stockage protégé demandé.");
  }
  if (parameters.allowed_formats === "pdf" && parsed.data.format?.toLowerCase() !== "pdf") {
    throw new Error("Cloudinary n’a pas confirmé le format PDF.");
  }
  if (parameters.public_id !== undefined && parsed.data.public_id !== parameters.public_id) {
    throw new Error("Cloudinary a retourné un identifiant de fichier inattendu.");
  }
  return { secureUrl: parsed.data.secure_url, publicId: parsed.data.public_id };
}
// Envoie une image fournie directement par Claude (SVG ou base64) vers Cloudinary et renvoie son URL HTTPS.
// Un SVG est converti en PNG par Cloudinary pour que toutes les vitrines l'affichent.
async function uploadInlineImage(
  account: { cloudName: string; apiKey: string; apiSecret: string },
  folder: string,
  input: InlineImageInput,
): Promise<{ url: string } | { error: string }> {
  const svg = input.imageSvg ?? "";
  if (svg !== "") {
    if (!isSafeSvg(svg)) return { error: "Image SVG refusée : elle doit être un SVG simple, sans script ni lien externe." };
    try {
      const uploaded = await cloudinarySignedUpload(account, "image", { allowed_formats: "svg", folder }, new Blob([svg], { type: "image/svg+xml" }), "image.svg");
      return { url: uploaded.secureUrl.replace("/image/upload/", "/image/upload/f_png,w_1200,q_auto/").replace(/\.svg$/iu, ".png") };
    } catch {
      return { error: "Cloudinary a refusé l’image SVG. Réessayez ou envoyez-la en PNG (imageBase64)." };
    }
  }
  const decoded = input.imageBase64 === undefined || input.imageMime === undefined ? null : decodeBase64Image(input.imageBase64, input.imageMime);
  if (decoded === null) return { error: "Image invalide : fournissez imageBase64 avec imageMime (image/png, image/jpeg ou image/webp) correspondant au contenu, 4 Mo maximum." };
  try {
    const uploaded = await cloudinarySignedUpload(account, "image", { allowed_formats: "jpg,jpeg,png,webp", folder }, new Blob([decoded.bytes], { type: input.imageMime ?? "image/png" }), `image.${decoded.ext}`);
    return { url: uploaded.secureUrl };
  } catch {
    return { error: "Cloudinary a refusé l’image. Vérifiez son format et sa taille." };
  }
}
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/u);
const ebookShape = {
  title: z.string().trim().min(1).max(120),
  subtitle: z.string().trim().max(200).optional(),
  description: z.string().max(2000).default(""),
  author: z.string().trim().max(80).optional(),
  category: z.string().trim().min(1).max(120).default("E‑book"),
  price: z.number().min(0),
  promoPrice: z.number().min(0).nullable().optional(),
  accent: hexColor.optional(),
  background: hexColor.optional(),
  coverTagline: z.string().trim().max(60).optional(),
  coverSvg: z.string().max(30000).optional(),
  chapters: z.array(z.object({ title: z.string().trim().min(1).max(120), body: z.string().max(20000) }).strict()).min(1).max(40),
  destinations: z.object({ shop: z.boolean().default(true), marketplace: z.boolean().default(true), ebooks: z.boolean().default(true) }).default({ shop: true, marketplace: true, ebooks: true }),
};
const ebookPreviewArgs = z.object(ebookShape).strict();
const ebookArgs = z.object({ ...ebookShape, confirmation: z.literal("PUBLIER CET E-BOOK") }).strict();
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}
const marketProductSchema = z.object({
  title: z.string().optional(), type: z.string().optional(), category: z.string().optional(),
  price: z.number().optional(), promoPrice: z.number().nullable().optional(),
  active: z.boolean().optional(), status: z.string().optional(), sellerUid: z.string().optional(),
}).passthrough();
const jsonHeaders = { "Content-Type": "application/json", "Cache-Control": "no-store" };
async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function rpc(id: JsonValue | undefined, result: JsonObject): Response {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, ...result }, { headers: jsonHeaders });
}
function textResult(text: string): JsonObject {
  return { content: [{ type: "text", text }] };
}
const tools = [
  {
    name: "create_store",
    description:
      "Créer une boutique pour le vendeur authentifié. La première boutique est gratuite pour tout compte non suspendu. La deuxième coûte 2 000 FCFA pour tous les membres, VIP compris (paiement confirmé requis). À partir de la troisième, les boutiques supplémentaires sont gratuites pour un membre VIP actif ; les autres membres paient 2 000 FCFA par boutique supplémentaire. La boutique est créée en brouillon et n’est pas publiée automatiquement. Pour une boutique supplémentaire, fournir un storeId inédit.",
    inputSchema: {
      type: "object",
      properties: {
        storeId: { type: "string", description: "Identifiant unique facultatif. À fournir pour créer une boutique supplémentaire; doit être inédit." },
        name: { type: "string" },
        description: { type: "string" },
        country: { type: "string" },
        locality: { type: "string" },
        contact: { type: "string" },
        categories: { type: "array", items: { type: "string" } },
        logo: { type: "string", description: "URL HTTPS du logo déjà hébergé" },
        banner: { type: "string", description: "URL HTTPS de la bannière déjà hébergée" },
        presentationVideo: { type: "string", description: "URL HTTPS d'une vidéo de présentation déjà hébergée" },
        paymentMethods: { type: "array", items: { type: "string", enum: ["komipay", "moneyfusion"] } },
        whatsapp: { type: "string" }, phone: { type: "string" }, contactEmail: { type: "string" },
        hours: { type: "string" }, delivery: { type: "string" }, policies: { type: "string" },
        deliveryMode: { type: "string", enum: ["delivery", "pickup", "both", "none"] }, paymentRelease: { type: "string" },
      },
      required: ["name", "description", "country", "locality", "contact", "categories"],
      additionalProperties: false,
    },
  },
  {
    name: "get_store",
    description: "Lire les informations complètes de la boutique appartenant au vendeur connecté.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "update_store",
    description: "Modifier les informations de la boutique du vendeur connecté : texte, logo, bannière, URL de vidéo déjà hébergée, moyens de paiement réellement activés, livraison, politique, contacts et statut. Les URLs de médias doivent être HTTPS. Ne génère pas de fichier média lui-même.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" }, description: { type: "string" }, country: { type: "string" },
        location: { type: "string" }, categories: { type: "array", items: { type: "string" } },
        logo: { type: "string" }, banner: { type: "string" }, presentationVideo: { type: "string" },
        paymentMethods: { type: "array", items: { type: "string", enum: ["komipay", "moneyfusion"] } },
        whatsapp: { type: "string" }, phone: { type: "string" }, contactEmail: { type: "string" },
        hours: { type: "string" }, delivery: { type: "string" }, policies: { type: "string" },
        deliveryMode: { type: "string", enum: ["delivery", "pickup", "both", "none"] },
        paymentRelease: { type: "string" }, status: { type: "string", enum: ["draft", "published"] },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_products",
    description: "Lister les produits de la boutique du vendeur authentifié.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "create_product",
    description: "Créer un produit dans la boutique du vendeur authentifié.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        type: { type: "string", enum: ["ebook", "fichier", "formation", "service", "physique"] },
        category: { type: "string" },
        price: { type: "number" },
        promoPrice: { type: ["number", "null"] },
        stock: { type: ["number", "null"] },
        shippingFee: { type: ["number", "null"] },
        image: { type: "string", description: "URL HTTPS d'une image déjà hébergée; nécessite aussi la permission media.upload. Sans lien : utiliser imageSvg ou imageBase64." },
        imageSvg: { type: "string", description: "Image du produit dessinée par Claude en SVG simple (sans script ni lien externe), 60 000 caractères max. Envoyée et hébergée par le serveur; nécessite media.upload." },
        imageBase64: { type: "string", description: "Image PNG/JPEG/WebP encodée en base64 (4 Mo max, avec imageMime). Envoyée et hébergée par le serveur; nécessite media.upload." },
        imageMime: { type: "string", enum: ["image/png", "image/jpeg", "image/webp"] },
        videoUrl: { type: "string", description: "URL HTTPS; nécessite aussi la permission media.upload" },
        affiliateEnabled: { type: "boolean" },
        affiliateRate: { type: "number", minimum: 10, maximum: 50 },
        destinations: { type: "object" },
      },
      required: ["title", "price"],
      additionalProperties: false,
    },
  },
  {
    name: "update_product",
    description: "Modifier un produit du vendeur authentifié.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        type: { type: "string", enum: ["ebook", "fichier", "formation", "service", "physique"] },
        category: { type: "string" },
        price: { type: "number" },
        promoPrice: { type: ["number", "null"] },
        stock: { type: ["number", "null"] },
        shippingFee: { type: ["number", "null"] },
        image: { type: "string", description: "URL HTTPS d'une image déjà hébergée; nécessite aussi la permission media.upload. Sans lien : utiliser imageSvg ou imageBase64." },
        imageSvg: { type: "string", description: "Image du produit dessinée par Claude en SVG simple (sans script ni lien externe), 60 000 caractères max. Envoyée et hébergée par le serveur; nécessite media.upload." },
        imageBase64: { type: "string", description: "Image PNG/JPEG/WebP encodée en base64 (4 Mo max, avec imageMime). Envoyée et hébergée par le serveur; nécessite media.upload." },
        imageMime: { type: "string", enum: ["image/png", "image/jpeg", "image/webp"] },
        videoUrl: { type: "string", description: "URL HTTPS; nécessite aussi la permission media.upload" },
        affiliateEnabled: { type: "boolean" },
        affiliateRate: { type: "number", minimum: 10, maximum: 50 },
        destinations: { type: "object" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "deactivate_product",
    description: "Désactiver sans supprimer l'historique.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_product",
    description: "Retirer un produit de la boutique en l'archivant (active=false, status=deleted). Action protégée par le titre exact et la phrase RETIRER CE PRODUIT. Les commandes et traces historiques sont préservées.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, confirmTitle: { type: "string" }, confirmation: { type: "string", enum: ["RETIRER CE PRODUIT"] } }, required: ["id", "confirmTitle", "confirmation"], additionalProperties: false },
  },
  {
    name: "get_market_insights",
    description: "LECTURE SEULE. Donne à Claude de quoi conseiller le vendeur AVANT de créer un produit : catalogue de la boutique (prix, catégories, vues), vue d'ensemble de la marketplace (nombre de produits actifs par type et par catégorie, prix médian, minimum et maximum), catégories peu concurrencées et signaux de trafic. Les données portent sur l'offre et sur le trafic de cette boutique, pas sur la demande réelle des acheteurs : Claude doit le dire et proposer des idées à valider avec le vendeur.",
    inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 30 } }, additionalProperties: false },
  },
  {
    name: "preview_ebook",
    description: "LECTURE SEULE, ne crée rien. Montre un aperçu d'un e-book avant publication : plan des chapitres, taille et nombre de pages du PDF, comparaison du prix avec le prix médian des e-books de la marketplace, et points à corriger. À utiliser pour valider l'idée avec le vendeur avant publish_ebook. Mêmes champs que publish_ebook, sans confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" }, subtitle: { type: "string" }, description: { type: "string" }, author: { type: "string" },
        category: { type: "string" }, price: { type: "number" }, promoPrice: { type: ["number", "null"] },
        chapters: { type: "array", minItems: 1, maxItems: 40, items: { type: "object", properties: { title: { type: "string" }, body: { type: "string" } }, required: ["title", "body"], additionalProperties: false } },
      },
      required: ["title", "price", "chapters"],
      additionalProperties: true,
    },
  },
  {
    name: "publish_ebook",
    description: "Créer et publier un e-book COMPLET en un seul appel, sans lien ni fichier à fournir : le serveur fabrique lui-même le PDF (couverture, sommaire, chapitres, numéros de page) à partir du texte fourni, l'envoie en fichier privé livré après achat, génère l'image de couverture, puis crée la fiche produit. Claude rédige le titre, la description et le contenu des chapitres (texte brut; '## ' pour un sous-titre, '- ' pour une liste). Seule l'autorisation « Ajouter des produits » est requise (le serveur fabrique lui-même le PDF et la couverture). NE PAS appeler avant d'avoir discuté avec le vendeur (get_market_insights, get_store_recommendations), proposé des idées, montré preview_ebook et obtenu son accord explicite sur l'idée, le prix et le contenu; le paramètre confirmation doit alors valoir PUBLIER CET E-BOOK.",
    inputSchema: {
      type: "object",
      properties: {
        confirmation: { type: "string", enum: ["PUBLIER CET E-BOOK"] },
        title: { type: "string" }, subtitle: { type: "string" }, description: { type: "string" }, author: { type: "string" },
        category: { type: "string" }, price: { type: "number" }, promoPrice: { type: ["number", "null"] },
        accent: { type: "string", description: "Couleur d'accent #RRGGBB" }, background: { type: "string", description: "Couleur de fond de couverture #RRGGBB" },
        coverTagline: { type: "string" },
        coverSvg: { type: "string", description: "Optionnel : couverture SVG 1200x1600 écrite par Claude (sans script ni lien externe). Sinon un modèle est utilisé." },
        chapters: { type: "array", minItems: 1, maxItems: 40, items: { type: "object", properties: { title: { type: "string" }, body: { type: "string" } }, required: ["title", "body"], additionalProperties: false } },
        destinations: { type: "object" },
      },
      required: ["title", "price", "chapters", "confirmation"],
      additionalProperties: false,
    },
  },
  {
    name: "purge_product",
    description: "SUPPRIMER DÉFINITIVEMENT un produit de la base (irréversible). Protégé par le titre exact et la phrase SUPPRIMER DEFINITIVEMENT. Les commandes déjà passées gardent leur historique; seule la fiche produit disparaît. Pour un simple retrait réversible, utiliser delete_product.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, confirmTitle: { type: "string" }, confirmation: { type: "string", enum: ["SUPPRIMER DEFINITIVEMENT"] } }, required: ["id", "confirmTitle", "confirmation"], additionalProperties: false },
  },
  {
    name: "archive_store",
    description: "Mettre la boutique en pause/archives après une confirmation exacte. Action réversible par le vendeur; ne supprime jamais les commandes, remboursements ou preuves de paiement.",
    inputSchema: { type: "object", properties: { confirmStoreName: { type: "string" }, confirmation: { type: "string", enum: ["ARCHIVER MA BOUTIQUE"] } }, required: ["confirmStoreName", "confirmation"], additionalProperties: false },
  },
  {
    name: "delete_store",
    description: "SUPPRESSION DÉFINITIVE de la boutique du vendeur connecté et de ses fiches produits. N'affiche cet outil que si l'autorisation store.delete est cochée. Ne jamais appeler sans demande explicite du propriétaire. Exige confirmStoreName égal exactement au nom actuel et confirmation = SUPPRIMER MA BOUTIQUE. Les commandes déjà payées, remboursements, preuves et historiques financiers ne sont jamais supprimés. Les annonces marketplace associées sont retirées. Pour une simple pause, utiliser archive_store.",
    inputSchema: { type: "object", properties: { confirmStoreName: { type: "string", minLength: 2, maxLength: 80 }, confirmation: { type: "string", enum: ["SUPPRIMER MA BOUTIQUE"] } }, required: ["confirmStoreName", "confirmation"], additionalProperties: false },
  },
  {
    name: "create_motion_design",
    description: "Créer un projet de motion design animé à partir d’un scénario structuré, sans API vidéo payante. Claude fournit les scènes, les textes, les mouvements visuels, la voix off en texte et les références. Le studio MS CHOP rendra automatiquement une vidéo dans le navigateur vendeur, puis l’ajoutera à la boutique ou à la fiche produit. Formats de sortie : MP4 si MediaRecorder le prend en charge, sinon WebM. Le texte voix off et les références sont téléchargeables en fichiers TXT, et le code-scène JSON est exportable.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 3, maxLength: 120 },
        targetType: { type: "string", enum: ["store", "product"] },
        productId: { type: "string" },
        aspectRatio: { type: "string", enum: ["9:16", "16:9", "1:1"] },
        durationSeconds: { type: "integer", minimum: 6, maximum: 30 },
        accentColor: { type: "string", description: "Couleur hexadécimale #RRGGBB." },
        backgroundColor: { type: "string", description: "Couleur hexadécimale #RRGGBB." },
        voiceoverText: { type: "string", minLength: 20, maxLength: 12000 },
        scenes: { type: "array", minItems: 2, maxItems: 8, items: { type: "object", properties: { durationSeconds: { type: "integer", minimum: 2, maximum: 15 }, headline: { type: "string", minLength: 2, maxLength: 100 }, body: { type: "string", maxLength: 220 }, visual: { type: "string", enum: ["particles", "orbit", "grid", "wave", "bars", "glow"] }, kicker: { type: "string", maxLength: 48 } }, required: ["durationSeconds", "headline", "visual"], additionalProperties: false } },
        references: { type: "array", maxItems: 8, items: { type: "object", properties: { label: { type: "string", maxLength: 120 }, url: { type: "string", description: "URL HTTPS d’une source consultée et vérifiée" , maxLength: 2048 } }, required: ["label"], additionalProperties: false } },
        callToAction: { type: "string", maxLength: 120 },
        autoRender: { type: "boolean", description: "True par défaut : au prochain affichage du Studio Motion Design par le vendeur, le rendu démarre automatiquement." },
      },
      required: ["title", "targetType", "aspectRatio", "durationSeconds", "voiceoverText", "scenes"],
      additionalProperties: false,
    },
  },
  {
    name: "upload_media_from_url",
    description: "Importer une image ou vidéo depuis un lien public HTTPS (les liens de partage Google Drive et Dropbox sont acceptés et convertis automatiquement) vers le compte Cloudinary MSDN, puis l'appliquer au profil vendeur, à la boutique ou à un produit appartenant au vendeur. Réutiliser cet outil pour remplacer un média. Les formats et dossiers sont limités côté serveur.",
    inputSchema: { type: "object", properties: { purpose: { type: "string", enum: ["profile_avatar", "store_logo", "store_banner", "store_video", "product_image", "product_video"] }, sourceUrl: { type: "string" }, productId: { type: "string" } }, required: ["purpose", "sourceUrl"], additionalProperties: false },
  },
  {
    name: "upload_media",
    description: "Envoyer directement une IMAGE créée par Claude (sans lien à fournir) et l'appliquer au profil vendeur, au logo, à la bannière ou à un produit appartenant au vendeur. Fournir soit imageSvg (SVG simple écrit par Claude, converti en PNG par le serveur), soit imageBase64 + imageMime (PNG, JPEG ou WebP, 4 Mo max). Réutiliser cet outil pour remplacer une image. Pour une vidéo, utiliser upload_media_from_url.",
    inputSchema: {
      type: "object",
      properties: {
        purpose: { type: "string", enum: ["profile_avatar", "store_logo", "store_banner", "product_image"] },
        productId: { type: "string", description: "Obligatoire pour product_image" },
        imageSvg: { type: "string" },
        imageBase64: { type: "string" },
        imageMime: { type: "string", enum: ["image/png", "image/jpeg", "image/webp"] },
      },
      required: ["purpose"],
      additionalProperties: false,
    },
  },
  {
    name: "list_customers",
    description: "Consulter les statistiques clients agrégées des commandes de cette boutique : nombre de commandes, montant, date de dernière activité et références pseudonymisées. N'expose pas les adresses, numéros de téléphone ni messages privés.",
    inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100 } }, additionalProperties: false },
  },
  {
    name: "get_shop_analytics",
    description: "Lire les analyses de la boutique : vues de pages et produits, commandes, ventes, produits les plus consultés et activité des 30 derniers jours. Les vues sont indicatives et dédupliquées par session/jour.",
    inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 30 } }, additionalProperties: false },
  },
  {
    name: "get_store_recommendations",
    description: "Analyser les données disponibles de la boutique et préparer des conseils actionnables : qualité des fiches, photos manquantes, stocks faibles, trafic et produits consultés. Les conseils sont indicatifs; Claude doit expliquer les limites des données et demander l'accord avant toute modification.",
    inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 30 } }, additionalProperties: false },
  },
  {
    name: "request_withdrawal",
    description: "Créer une demande de retrait vendeur en attente de validation. Le moyen doit être actif dans la configuration Fondateur et le montant doit être disponible après séquestre, remboursements et demandes déjà réservées. Exige la phrase DEMANDER LE RETRAIT. Cet outil ne paie jamais automatiquement.",
    inputSchema: { type: "object", properties: { amount: { type: "integer", minimum: 1000, maximum: 100000000 }, methodId: { type: "string" }, recipient: { type: "string", minLength: 6, maxLength: 50 }, confirmation: { type: "string", enum: ["DEMANDER LE RETRAIT"] } }, required: ["amount", "methodId", "recipient", "confirmation"], additionalProperties: false },
  },
];
const keyIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const uidSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);

async function requireShopManager(
  admin: FirebaseAdmin,
  uid: string,
) {
  const [member, rights, rawStores] = await Promise.all([
    admin.read(`msdn/v3/users/${uid}`, memberSchema),
    admin.read(`msdn/v3/shop/entitlements/${uid}`, entitlementsSchema),
    admin.read(`msdn/v3/shop/stores`, jsonValueSchema),
  ]);
  const ownsStore = rawStores !== null && typeof rawStores === "object" && !Array.isArray(rawStores)
    ? Object.entries(rawStores).some(([id, value]) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return false;
        const owner = (value as JsonObject).ownerUid;
        return (typeof owner === "string" ? owner : id) === uid;
      })
    : false;
  if (!canManageShop(member, rights, ownsStore)) {
    return { member, rights, allowed: false };
  }
  return { member, rights, allowed: true };
}

export const Route = createFileRoute("/api/public/shop-mcp")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          if (new URL(request.url).searchParams.get("action") === "key") {
            const user = await requireFirebaseUser(request);
            const admin = await firebaseAdmin();
            if (!(await requireShopManager(admin, user.uid)).allowed) {
              throw new ShopError("Droits vendeur inactifs ou compte banni.", 403);
            }
            const body = z
              .object({
                operation: z.enum(["generate", "revoke"]),
                permissions: z.array(mcpPermissionSchema).min(1).max(MCP_PERMISSIONS.length).optional(),
                preset: z.literal("full").optional(),
              })
              .strict()
              .safeParse(await request.json());
            if (!body.success) {
              throw new ShopError("Action invalide.");
            }
            if (body.data.operation === "revoke") {
              await admin.patch(shopMcpKeyPath(user.uid), {
                revoked: true,
                updatedAt: Date.now(),
              });
              return Response.json({ ok: true }, { headers: jsonHeaders });
            }
            const random = new Uint8Array(32);
            crypto.getRandomValues(random);
            const secret = `msdn_${user.uid}_${Array.from(random, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
            const permissions = (body.data.preset === "full" ? [...MCP_PERMISSIONS] : [...new Set(body.data.permissions ?? ["store.read", "products.read"])]) as McpPermission[];
            await admin.patch(shopMcpKeyPath(user.uid), {
              hash: await sha256(secret),
              permissions,
              updatedAt: Date.now(),
              revoked: false,
            });
            return Response.json({ ok: true, key: secret }, { headers: jsonHeaders });
          }
          const supplied = request.headers.get("x-api-key") ?? "";
          const uid = shopMcpUidFromKey(supplied);
          if (uid === null || !uidSchema.safeParse(uid).success) {
            throw new ShopError("Clé API manquante ou invalide.", 401);
          }
          const admin = await firebaseAdmin();
          const saved = await admin.read(shopMcpKeyPath(uid), keyRecordSchema);
          if (
            saved === null ||
            saved.revoked ||
            !constantTimeEqual(await sha256(supplied), saved.hash)
          ) {
            throw new ShopError("Clé API manquante ou invalide.", 401);
          }
          const authorization = await requireShopManager(admin, uid);
          if (!authorization.allowed) {
            throw new ShopError("Droits vendeur inactifs ou compte banni.", 403);
          }
          // Per-seller rolling window. The transaction is atomic, so parallel calls share the same limit.
          let rateAllowed = false;
          await admin.transaction(
            `msdn/v3/shop/mcpRateLimits/${uid}`,
            (value) => {
              const current = z.object({ windowStart: z.number(), count: z.number() }).passthrough().safeParse(value);
              const state: JsonObject = current.success ? { windowStart: current.data.windowStart, count: current.data.count } : { windowStart: Date.now(), count: 0 };
              return { state, encode: () => state };
            },
            (state) => {
              const now = Date.now();
              const windowStart = Number(state.windowStart ?? 0);
              let count = Number(state.count ?? 0);
              if (!Number.isFinite(windowStart) || now - windowStart >= 60_000 || now < windowStart) {
                state.windowStart = now;
                count = 0;
              }
              if (count >= 90) {
                rateAllowed = false;
                return false;
              }
              state.count = count + 1;
              rateAllowed = true;
              return true;
            },
          );
          if (!rateAllowed) throw new ShopError("Trop de requêtes Claude en peu de temps. Réessayez dans une minute.", 429);
          if (request.headers.get("content-type")?.includes("application/json") !== true) {
            throw new ShopError("Content-Type application/json requis.", 415);
          }
          const raw = await request.text();
          if (raw.length > 1_000_000) {
            throw new ShopError("Requête trop volumineuse.", 413);
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch {
            throw new ShopError("JSON invalide.");
          }
          const envelope = z
            .looseObject({
              jsonrpc: z.literal("2.0"),
              id: jsonValueSchema.optional(),
              method: z.string(),
              params: z
                .object({
                  name: z.string().optional(),
                  arguments: z.record(z.string(), jsonValueSchema).optional(),
                })
                .optional(),
            })
            .safeParse(parsed);
          if (!envelope.success) {
            throw new ShopError("Requête JSON-RPC invalide.");
          }
          const { id, method, params } = envelope.data;
          if (method === "tools/list" || method === "tools/call") {
            // Re-read authorization for every operation; the key alone is not an entitlement.
            const currentAuthorization = await requireShopManager(admin, uid);
            if (!currentAuthorization.allowed) {
              throw new ShopError("Droits vendeur inactifs ou compte banni.", 403);
            }
          }
          if (method === "initialize") {
            return rpc(id, {
              result: {
                protocolVersion: "2025-03-26",
                capabilities: { tools: {} },
                serverInfo: { name: "ms-digital-shop", version: "1.2.0" },
                instructions: "Tu es l’assistant opérationnel et créatif de MS CHOP. Après création d’une boutique, appelle create_motion_design pour préparer une vidéo de présentation de 10 à 15 secondes. Après création d’un produit, appelle create_motion_design pour une mini-publicité de 8 à 12 secondes. Écris le scénario de 2 à 5 scènes, les titres animés, les éléments graphiques, le texte complet de voix off en français dans voiceoverText, l’appel à l’action et les références vérifiables. Le studio vendeur rendra la vidéo avec son moteur canvas, puis l’ajoutera automatiquement à la boutique ou au produit. Le texte de voix off et les références sont téléchargeables en TXT; le code-scène est exportable en JSON. Le moteur choisit MP4 si le navigateur le prend en charge, sinon WebM. La voix off est fournie en texte et n’est pas automatiquement synthétisée en audio. Ne prétends pas qu’un fichier est créé ou enregistré avant confirmation de l’outil. Avant publication, suppression ou action sensible, attends les confirmations exactes prévues par l’outil. Pour supprimer une boutique, n’utilise delete_store que si store.delete est autorisé, si le propriétaire l’a demandé explicitement et après confirmation du nom exact et de SUPPRIMER MA BOUTIQUE; sinon propose archive_store." 
              },
            });
          }
          if (method === "notifications/initialized") {
            return new Response(null, { status: 202, headers: jsonHeaders });
          }
          if (method === "ping") {
            return rpc(id, { result: {} });
          }
          if (method === "tools/list") {
            return rpc(id, { result: { tools: visibleTools(saved.permissions) } });
          }
          if (method !== "tools/call") {
            return rpc(id, { error: { code: -32_601, message: "Méthode introuvable." } });
          }
          const name = params?.name ?? "";
          const args = params?.arguments ?? {};
          if (!hasToolPermission(saved.permissions, name)) {
            throw new ShopError("Cette autorisation n’a pas été accordée à Claude dans MS CHOP.", 403);
          }
          const stores = await admin.read(
            "msdn/v3/shop/stores",
            z.record(z.string(), jsonValueSchema),
          );
          if (name === "create_store") {
            const input = storeArgs.safeParse(args);
            if (!input.success) {
              return rpc(id, { result: errorResult("Champs boutique invalides.") });
            }
            if ([input.data.logo, input.data.banner, input.data.presentationVideo].some((value) => typeof value === "string" && value !== "") && !hasToolPermission(saved.permissions, "upload_media_from_url")) {
              throw new ShopError("La modification des photos et vidéos exige aussi l’autorisation médias.", 403);
            }
            const ownedStores = Object.entries(stores ?? {}).filter(([storeId, value]) => {
              const record = storeSchema.safeParse(value);
              return record.success && (record.data.ownerUid ?? storeId) === uid;
            });
            const existing = ownedStores.length > 0;
            const rights = await admin.read(`msdn/v3/shop/entitlements/${uid}`, entitlementsSchema);
            if (!canCreateShop(authorization.member, rights, existing)) {
              throw new ShopError(
                "Création refusée : compte suspendu ou paiement de la boutique supplémentaire non confirmé.",
                403,
              );
            }
            const storeId = input.data.storeId ?? (existing ? crypto.randomUUID().replaceAll("-", "") : uid);
            if (existing && storeId === uid) {
              throw new ShopError("Cette boutique existe déjà. Utilisez un nouvel identifiant pour la boutique supplémentaire.", 409);
            }
            if (stores?.[storeId] !== undefined) {
              throw new ShopError("Cet identifiant de boutique existe déjà.", 409);
            }
            const now = Date.now();
            const normalizedSlug = input.data.name
              .normalize("NFKD")
              .replaceAll(/[\u0300-\u036F]/gu, "")
              .toLowerCase()
              .replaceAll(/[^a-z0-9]+/gu, "-")
              .replaceAll(/^-|-$/gu, "")
              .slice(0, 40);
            const slug = normalizedSlug.length > 0 ? normalizedSlug : "boutique";
            const ownerName = authorization.member?.name?.trim() ?? "";
            const store = {
              storeId,
              ownerUid: uid,
              sellerName: ownerName.length > 0 ? ownerName : input.data.contact,
              country: input.data.country,
              support: input.data.contact,
              name: input.data.name,
              description: input.data.description,
              categories: input.data.categories,
              delivery: input.data.delivery ?? "À définir avec le client.",
              policies: input.data.policies ?? "Conditions à compléter par le propriétaire.",
              paymentMethods: input.data.paymentMethods ?? [],
              whatsapp: input.data.whatsapp ?? "",
              phone: input.data.phone ?? input.data.contact,
              contactEmail: input.data.contactEmail ?? "",
              location: input.data.locality,
              hours: input.data.hours ?? "",
              deliveryMode: input.data.deliveryMode ?? "none",
              paymentRelease: input.data.paymentRelease ?? "",
              slug,
              logo: input.data.logo || "https://msdigitalnetwork.site/favicon.ico",
              banner: input.data.banner ?? "",
              presentationVideo: input.data.presentationVideo ?? "",
              status: "draft" as const,
              createdAt: now,
              updatedAt: now,
            };
            await admin.transaction<JsonObject, { ok: boolean }>(
              "msdn/v3/shop",
              (raw: JsonValue) => {
                const state: JsonObject = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as JsonObject) } : {};
                return { state, encode: () => state };
              },
              (state) => {
                const rawStores = state.stores;
                const allStores: JsonObject = rawStores && typeof rawStores === "object" && !Array.isArray(rawStores) ? { ...(rawStores as JsonObject) } : {};
                const ownStoreCount = Object.entries(allStores).filter(([id, rawStore]) => {
                  if (!rawStore || typeof rawStore !== "object" || Array.isArray(rawStore)) return id === uid;
                  const owner = (rawStore as JsonObject).ownerUid;
                  return (typeof owner === "string" ? owner : id) === uid;
                }).length;
                const hasAny = ownStoreCount > 0;
                if ((hasAny && storeId === uid) || allStores[storeId] !== undefined) {
                  throw new ShopError("Une boutique a été créée entre-temps. Actualisez votre espace et réessayez.", 409);
                }
                const requiresPaidRight = hasAny && (ownStoreCount === 1 || !isVip(authorization.member));
                if (requiresPaidRight) {
                  const rawRights = state.entitlements;
                  const allRights: JsonObject = rawRights && typeof rawRights === "object" && !Array.isArray(rawRights) ? { ...(rawRights as JsonObject) } : {};
                  const currentRights = allRights[uid];
                  const rightsObject: JsonObject = currentRights && typeof currentRights === "object" && !Array.isArray(currentRights) ? { ...(currentRights as JsonObject) } : {};
                  const creation = rightsObject.shopCreation;
                  if (!creation || typeof creation !== "object" || Array.isArray(creation) || (creation as JsonObject).status !== "paid") {
                    throw new ShopError("La deuxième boutique coûte 2 000 FCFA. Paiement confirmé requis.", 403);
                  }
                  rightsObject.shopCreation = { ...(creation as JsonObject), status: "used", usedByStoreId: storeId, consumedAt: now };
                  allRights[uid] = rightsObject;
                  state.entitlements = allRights;
                }
                allStores[storeId] = store as unknown as JsonValue;
                state.stores = allStores;
                return { ok: true };
              },
            );
            await writeMcpAudit(admin, uid, "create_store");
            return rpc(id, { result: textResult(JSON.stringify(store)) });
          }
          const requestedStoreId = new URL(request.url).searchParams.get("store");
          if (requestedStoreId !== null && !uidSchema.safeParse(requestedStoreId).success) {
            throw new ShopError("Identifiant de boutique invalide.", 400);
          }
          const owned = Object.entries(stores ?? {}).find(([storeId, value]) => {
            const record = storeSchema.safeParse(value);
            return (
              record.success &&
              record.data.ownerUid === uid &&
              (requestedStoreId === null || requestedStoreId === storeId)
            );
          });
          if (owned === undefined) {
            throw new ShopError("Le vendeur ne possède aucune boutique.", 403);
          }
          const storeId = owned[0];
          const store = storeSchema.parse(owned[1]);
          if (name === "get_store") {
            return rpc(id, { result: textResult(JSON.stringify({ ...store, storeId })) });
          }
          if (name === "archive_store") {
            const input = z.object({ confirmStoreName: z.string().trim().min(2).max(80), confirmation: z.literal("ARCHIVER MA BOUTIQUE") }).strict().safeParse(args);
            if (!input.success || input.data.confirmStoreName !== store.name) {
              throw new ShopError("Confirmation refusée. Indiquez exactement le nom de la boutique et ARCHIVER MA BOUTIQUE.", 400);
            }
            const archivedAt = Date.now();
            await admin.patch(`msdn/v3/shop/stores/${storeId}`, { status: "paused", mcpArchived: true, mcpArchivedAt: archivedAt, updatedAt: archivedAt });
            await writeMcpAudit(admin, uid, "archive_store");
            return rpc(id, { result: textResult(JSON.stringify({ ok: true, status: "paused", message: "Boutique archivée (mise en pause). Les commandes et historiques sont conservés." })) });
          }
          if (name === "delete_store") {
            const input = z.object({ confirmStoreName: z.string().trim().min(2).max(80), confirmation: z.literal("SUPPRIMER MA BOUTIQUE") }).strict().safeParse(args);
            if (!input.success || input.data.confirmStoreName !== store.name) {
              throw new ShopError("Suppression refusée. Indiquez exactement le nom actuel de la boutique et SUPPRIMER MA BOUTIQUE.", 400);
            }
            const rawProducts = await admin.read("msdn/v3/shop/products", jsonValueSchema);
            const productMap = rawProducts !== null && typeof rawProducts === "object" && !Array.isArray(rawProducts) ? rawProducts as Record<string, JsonValue> : {};
            const ownedProducts = Object.entries(productMap).flatMap(([productId, rawProduct]) => {
              const parsedProduct = productSchema.safeParse(rawProduct);
              return parsedProduct.success && parsedProduct.data.sellerUid === uid && (parsedProduct.data.storeId ?? uid) === storeId
                ? [{ productId, product: parsedProduct.data }]
                : [];
            });
            const listingUpdates: Record<string, JsonValue> = {};
            await Promise.all(ownedProducts.map(async ({ productId, product }) => {
              if (!product.destinations.marketplace && !product.destinations.ebooks) return;
              const listing = await admin.read(`msdn/v3/publicMarketplace/${productId}`, jsonValueSchema);
              if (listing !== null && typeof listing === "object" && !Array.isArray(listing) && listing.sellerUid === uid) {
                listingUpdates[`${productId}/active`] = false;
                listingUpdates[`${productId}/published`] = false;
                listingUpdates[`${productId}/status`] = "removed";
                listingUpdates[`${productId}/updatedAt`] = Date.now();
              }
            }));
            if (Object.keys(listingUpdates).length > 0) {
              await admin.patch("msdn/v3/publicMarketplace", listingUpdates);
            }
            const removals: Record<string, JsonValue> = { [`stores/${storeId}`]: null };
            for (const item of ownedProducts) removals[`products/${item.productId}`] = null;
            // Product file records, paid orders, refunds, payment evidence and audit history are preserved.
            await admin.patch("msdn/v3/shop", removals);
            await writeMcpAudit(admin, uid, "delete_store");
            return rpc(id, { result: textResult(JSON.stringify({ ok: true, deleted: true, storeId, removedProducts: ownedProducts.length, preserved: ["commandes", "remboursements", "preuves de paiement", "historiques financiers", "fichiers nécessaires aux commandes passées"], message: "Boutique supprimée. Les commandes et historiques financiers sont conservés." })) });
          }
          if (name === "update_store") {
            const input = storeUpdateArgs.safeParse(args);
            if (!input.success || Object.keys(input.data ?? {}).length === 0) {
              return rpc(id, { result: errorResult("Aucun champ boutique valide à modifier.") });
            }
            if ([input.data.logo, input.data.banner, input.data.presentationVideo].some((value) => typeof value === "string" && value !== "") && !hasToolPermission(saved.permissions, "upload_media_from_url")) {
              throw new ShopError("La modification des photos et vidéos exige aussi l’autorisation médias.", 403);
            }
            const patch: Record<string, JsonValue> = { ...Object.fromEntries(Object.entries(input.data).filter(([, value]) => value !== undefined)), updatedAt: Date.now() } as Record<string, JsonValue>;
            if (typeof input.data.name === "string") {
              const slug = input.data.name.normalize("NFKD").replaceAll(/[\u0300-\u036F]/gu, "").toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-").replaceAll(/^-|-$/gu, "").slice(0, 40);
              patch.slug = slug || "boutique";
            }
            if (input.data.status === "published" && !authorization.allowed) {
              throw new ShopError("La publication nécessite un droit vendeur actif.", 403);
            }
            await admin.patch(`msdn/v3/shop/stores/${storeId}`, patch);
            await writeMcpAudit(admin, uid, "update_store");
            return rpc(id, { result: textResult(JSON.stringify({ ...store, ...patch, storeId })) });
          }
          if (name === "list_products") {
            const products = await admin.read(
              "msdn/v3/shop/products",
              z.record(z.string(), jsonValueSchema),
            );
            const ownedProducts = Object.entries(products ?? {}).flatMap(([productId, value]) => {
              const product = productSchema.safeParse(value);
              return product.success &&
                product.data.sellerUid === uid &&
                (product.data.storeId ?? uid) === storeId
                ? [{ ...product.data, id: productId }]
                : [];
            });
            return rpc(id, { result: textResult(JSON.stringify(ownedProducts)) });
          }
          if (name === "list_customers") {
            const input = z.object({ limit: z.number().int().min(1).max(100).default(50) }).strict().safeParse(args);
            if (!input.success) throw new ShopError("Limite clients invalide.", 400);
            const rawOrders = await admin.read(`msdn/v3/shop/sellerOrders/${uid}`, jsonValueSchema);
            const orderMap = rawOrders !== null && typeof rawOrders === "object" && !Array.isArray(rawOrders) ? rawOrders as Record<string, JsonValue> : {};
            const customers = new Map<string, { orderCount: number; totalSpent: number; lastOrderAt: number; lastStatus: string; lastItems: string[]; emailMasked: string }>();
            for (const value of Object.values(orderMap)) {
              const row = z.object({ buyerUid: z.string().min(1), buyerEmail: z.string().optional(), total: z.number().optional(), status: z.string().optional(), createdAt: z.number().optional(), items: z.array(z.object({ title: z.string().optional() }).passthrough()).optional() }).passthrough().safeParse(value);
              if (!row.success) continue;
              const buyer = row.data.buyerUid;
              const current = customers.get(buyer) ?? { orderCount: 0, totalSpent: 0, lastOrderAt: 0, lastStatus: "", lastItems: [], emailMasked: "" };
              const status = row.data.status ?? "unknown";
              if (["paid", "delivered", "completed", "released"].includes(status)) current.totalSpent += row.data.total ?? 0;
              current.orderCount += 1;
              const at = row.data.createdAt ?? 0;
              if (at >= current.lastOrderAt) {
                current.lastOrderAt = at;
                current.lastStatus = status;
                current.lastItems = (row.data.items ?? []).map((item) => item.title ?? "Article").slice(0, 8);
                const email = row.data.buyerEmail ?? "";
                const split = email.split("@");
                current.emailMasked = split.length === 2 ? `${(split[0] ?? "").slice(0, 1)}***@${split[1] ?? ""}` : "Non renseigné";
              }
              customers.set(buyer, current);
            }
            const result = await Promise.all([...customers.entries()].map(async ([buyerUid, row]) => {
              const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${uid}:${buyerUid}`));
              const ref = Array.from(new Uint8Array(digest).slice(0, 6), (byte) => byte.toString(16).padStart(2, "0")).join("");
              return { customerRef: `client-${ref}`, ...row };
            }));
            return rpc(id, { result: textResult(JSON.stringify(result.sort((a, b) => b.lastOrderAt - a.lastOrderAt).slice(0, input.data.limit))) });
          }
          if (name === "get_shop_analytics") {
            const input = z.object({ days: z.number().int().min(1).max(30).default(30) }).strict().safeParse(args);
            if (!input.success) throw new ShopError("Période invalide.", 400);
            const [trafficRaw, ordersRaw, productsRaw] = await Promise.all([
              admin.read(`msdn/v3/shop/traffic/${uid}`, jsonValueSchema),
              admin.read(`msdn/v3/shop/sellerOrders/${uid}`, jsonValueSchema),
              admin.read("msdn/v3/shop/products", jsonValueSchema),
            ]);
            const trafficMap = trafficRaw !== null && typeof trafficRaw === "object" && !Array.isArray(trafficRaw) ? trafficRaw as Record<string, JsonValue> : {};
            const cutoff = new Date(Date.now() - input.data.days * 86_400_000).toISOString().slice(0, 10);
            const daily = Object.entries(trafficMap).filter(([day]) => day >= cutoff).sort(([a], [b]) => a.localeCompare(b)).map(([day, raw]) => {
              const row = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, JsonValue> : {};
              const byProduct = row.products !== null && typeof row.products === "object" && !Array.isArray(row.products) ? row.products as Record<string, JsonValue> : {};
              return { day, storeViews: Number(row.storeViews ?? 0), productViews: Number(row.productViews ?? 0), products: byProduct };
            });
            const orderMap = ordersRaw !== null && typeof ordersRaw === "object" && !Array.isArray(ordersRaw) ? ordersRaw as Record<string, JsonValue> : {};
            const products = productsRaw !== null && typeof productsRaw === "object" && !Array.isArray(productsRaw) ? productsRaw as Record<string, JsonValue> : {};
            const productNames = new Map<string, string>();
            for (const [pid, value] of Object.entries(products)) {
              const parsed = z.object({ sellerUid: z.string(), storeId: z.string().optional(), title: z.string().optional() }).passthrough().safeParse(value);
              if (parsed.success && parsed.data.sellerUid === uid && (parsed.data.storeId ?? uid) === storeId) productNames.set(pid, parsed.data.title ?? pid);
            }
            const topProducts: Record<string, number> = {};
            let revenue = 0; let paidOrders = 0;
            for (const value of Object.values(orderMap)) {
              const row = z.object({ status: z.string().optional(), total: z.number().optional(), items: z.array(z.object({ productId: z.string().optional(), title: z.string().optional(), quantity: z.number().optional() }).passthrough()).optional() }).passthrough().safeParse(value);
              if (!row.success) continue;
              if (["paid", "delivered", "completed", "released"].includes(row.data.status ?? "")) { paidOrders += 1; revenue += row.data.total ?? 0; }
              for (const item of row.data.items ?? []) { const key = item.productId ?? item.title ?? "unknown"; topProducts[key] = (topProducts[key] ?? 0) + (item.quantity ?? 1); }
            }
            const productViews: Record<string, number> = {};
            let storeViews = 0; let totalProductViews = 0;
            for (const day of daily) {
              storeViews += day.storeViews; totalProductViews += day.productViews;
              for (const [pid, count] of Object.entries(day.products)) productViews[pid] = (productViews[pid] ?? 0) + Number(count ?? 0);
            }
            const topViewedProducts = Object.entries(productViews).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, views]) => ({ id, title: productNames.get(id) ?? "Produit", views }));
            const bestSelling = Object.entries(topProducts).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, quantity]) => ({ id, title: productNames.get(id) ?? id, quantity }));
            return rpc(id, { result: textResult(JSON.stringify({ periodDays: input.data.days, storeViews, productViews: totalProductViews, totalViews: storeViews + totalProductViews, orders: Object.keys(orderMap).length, paidOrders, revenue, topViewedProducts, bestSelling, daily })) });
          }
          if (name === "get_store_recommendations") {
            const input = z.object({ days: z.number().int().min(1).max(30).default(30) }).strict().safeParse(args);
            if (!input.success) throw new ShopError("Période d’analyse invalide.", 400);
            const [trafficRaw, ordersRaw, productsRaw] = await Promise.all([
              admin.read(`msdn/v3/shop/traffic/${uid}`, jsonValueSchema),
              admin.read(`msdn/v3/shop/sellerOrders/${uid}`, jsonValueSchema),
              admin.read("msdn/v3/shop/products", jsonValueSchema),
            ]);
            const trafficMap = trafficRaw !== null && typeof trafficRaw === "object" && !Array.isArray(trafficRaw) ? trafficRaw as Record<string, JsonValue> : {};
            const cutoff = new Date(Date.now() - input.data.days * 86_400_000).toISOString().slice(0, 10);
            let storeViews = 0;
            let productViews = 0;
            const viewsByProduct: Record<string, number> = {};
            for (const [day, raw] of Object.entries(trafficMap)) {
              if (day < cutoff || raw === null || typeof raw !== "object" || Array.isArray(raw)) continue;
              const daily = raw as Record<string, JsonValue>;
              storeViews += Number(daily.storeViews ?? 0);
              productViews += Number(daily.productViews ?? 0);
              const byProduct = daily.products !== null && typeof daily.products === "object" && !Array.isArray(daily.products) ? daily.products as Record<string, JsonValue> : {};
              for (const [productId, count] of Object.entries(byProduct)) viewsByProduct[productId] = (viewsByProduct[productId] ?? 0) + Number(count ?? 0);
            }
            const productMap = productsRaw !== null && typeof productsRaw === "object" && !Array.isArray(productsRaw) ? productsRaw as Record<string, JsonValue> : {};
            const products = Object.entries(productMap).flatMap(([id, raw]) => {
              const parsedProduct = productSchema.safeParse(raw);
              return parsedProduct.success && parsedProduct.data.sellerUid === uid && (parsedProduct.data.storeId ?? uid) === storeId ? [{ ...parsedProduct.data, id }] : [];
            });
            const orderMap = ordersRaw !== null && typeof ordersRaw === "object" && !Array.isArray(ordersRaw) ? ordersRaw as Record<string, JsonValue> : {};
            const activeProducts = products.filter((product) => product.active);
            const paidOrders = Object.values(orderMap).filter((raw) => {
              const row = z.object({ status: z.string().optional() }).passthrough().safeParse(raw);
              return row.success && ["paid", "delivered", "completed", "released"].includes(row.data.status ?? "");
            }).length;
            const suggestions: Array<{ priority: "high" | "medium" | "low"; area: string; message: string }> = [];
            if (!store.logo || store.logo.includes("favicon.ico")) suggestions.push({ priority: "medium", area: "Identité boutique", message: "Ajoutez un vrai logo pour que la boutique soit facilement reconnaissable." });
            if (!store.banner) suggestions.push({ priority: "low", area: "Présentation", message: "Ajoutez une bannière et une courte vidéo de présentation si vous en avez une." });
            if (activeProducts.length === 0) suggestions.push({ priority: "high", area: "Catalogue", message: "La boutique ne contient aucun produit actif identifiable. Créez ou réactivez une fiche complète avant de promouvoir la boutique." });
            for (const product of activeProducts) {
              if (!product.image) suggestions.push({ priority: "medium", area: "Photo produit", message: `Ajoutez une photo à « ${product.title} » pour présenter clairement l’article.` });
              if ((product.description ?? "").trim().length < 40) suggestions.push({ priority: "low", area: "Description", message: `Complétez la description de « ${product.title} » avec les caractéristiques, le contenu et les conditions de livraison.` });
              if (product.stock !== null && product.stock !== undefined && product.stock <= 3) suggestions.push({ priority: "high", area: "Stock", message: `Vérifiez le stock faible de « ${product.title} » (${product.stock}).` });
            }
            if (storeViews + productViews === 0) suggestions.push({ priority: "medium", area: "Visibilité", message: "Aucune vue n’a été enregistrée sur cette période. Partagez les liens de la boutique et de ses produits sur vos canaux habituels." });
            else suggestions.push({ priority: "low", area: "Visibilité", message: `${storeViews + productViews} vues ont été enregistrées. Comparez les produits les plus consultés et améliorez leurs photos, descriptions et informations d’achat.` });
            if (paidOrders === 0) suggestions.push({ priority: "medium", area: "Commandes", message: "Aucune commande payée ou terminée n’a été reconnue dans les données de commande disponibles pour la boutique." });
            const topViewed = Object.entries(viewsByProduct).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, views]) => ({ id, title: products.find((product) => product.id === id)?.title ?? "Produit", views }));
            return rpc(id, { result: textResult(JSON.stringify({ periodDays: input.data.days, storeViews, productViews, products: activeProducts.length, paidOrders, topViewed, suggestions, note: "Conseils indicatifs calculés à partir des données disponibles. Les vues ne prouvent pas une intention d’achat. Claude doit demander l'accord du vendeur avant de modifier une fiche, une boutique ou une demande financière." })) });
          }
          if (name === "request_withdrawal") {
            const input = z.object({ amount: z.number().int().min(1000).max(100000000), methodId: z.string().trim().min(1).max(128), recipient: z.string().trim().min(6).max(50), confirmation: z.literal("DEMANDER LE RETRAIT") }).strict().safeParse(args);
            if (!input.success) throw new ShopError("Informations du retrait invalides.", 400);
            const rawMethods = await admin.read("msdn/v3/publicConfig/withdrawMethods", jsonValueSchema);
            const methodMap = rawMethods !== null && typeof rawMethods === "object" && !Array.isArray(rawMethods) ? rawMethods as Record<string, JsonValue> : {};
            const method = z.object({ name: z.string().trim().min(1).max(40), image: z.string().optional(), active: z.boolean().optional() }).passthrough().safeParse(methodMap[input.data.methodId]);
            if (!method.success || method.data.active === false) throw new ShopError("Ce moyen de retrait n’est pas actif dans Fondateur.", 409);
            const rawOrders = await admin.read(`msdn/v3/shop/sellerOrders/${uid}`, jsonValueSchema);
            const orderMap = rawOrders !== null && typeof rawOrders === "object" && !Array.isArray(rawOrders) ? rawOrders as Record<string, JsonValue> : {};
            const orderRows = Object.values(orderMap).flatMap((value) => { const parsed = escrowOrderSchema.safeParse(value); return parsed.success ? [parsed.data] : []; });
            const released = escrowTotals(orderRows, Date.now()).released;
            const refundsRaw = await admin.read("msdn/v3/shop/refundRequests", jsonValueSchema);
            const refunds = refundsRaw !== null && typeof refundsRaw === "object" && !Array.isArray(refundsRaw) ? refundsRaw as Record<string, JsonValue> : {};
            let refunded = 0;
            for (const rows of Object.values(refunds)) if (rows !== null && typeof rows === "object" && !Array.isArray(rows)) for (const value of Object.values(rows as Record<string, JsonValue>)) {
              const r = z.object({ sellerUid: z.string(), status: z.string(), amount: z.number() }).passthrough().safeParse(value);
              if (r.success && r.data.sellerUid === uid && ["approved", "paid"].includes(r.data.status)) refunded += r.data.amount;
            }
            const grossAvailable = Math.max(0, Math.floor(released - refunded));
            const amount = input.data.amount;
            const fee = Math.floor((amount * 10 + 99) / 100);
            const net = amount - fee;
            const requestId = crypto.randomUUID();
            const now = Date.now();
            let availableAfterRequest = 0;
            await admin.transaction(
              `msdn/v3/shop/withdrawalRequests/${uid}`,
              (raw) => { const parsedLedger = z.record(z.string(), jsonValueSchema).safeParse(raw); const initial = parsedLedger.success ? parsedLedger.data : {}; return { state: initial, encode: () => initial }; },
              (ledger) => {
                const reserved = Object.values(ledger).reduce<number>((sum, value) => { const row = z.object({ amount: z.number(), status: z.string() }).passthrough().safeParse(value); return row.success && row.data.status !== "rejected" ? sum + row.data.amount : sum; }, 0);
                const available = grossAvailable - reserved;
                if (amount > available) throw new ShopError(`Solde disponible insuffisant (${Math.max(available, 0).toLocaleString("fr-FR")} FCFA).`, 409);
                ledger[requestId] = { id: requestId, uid, amount, feeRate: 10, fee, net, destinationMethodId: input.data.methodId, destinationProvider: method.data.name, destinationMethodImage: method.data.image ?? "", destinationPhone: input.data.recipient, status: "pending", createdAt: now, source: "claude-mcp" };
                availableAfterRequest = available - amount;
              },
            );
            await writeMcpAudit(admin, uid, "request_withdrawal");
            return rpc(id, { result: textResult(JSON.stringify({ ok: true, requestId, amount, feeRate: 10, fee, net, method: method.data.name, status: "pending", availableAfterRequest, message: `Demande enregistrée : brut ${amount} FCFA, frais 10 % ${fee} FCFA, net à recevoir ${net} FCFA. Versement après validation de l’équipe.` })) });
          }
          if (name === "create_motion_design") {
            const input = z.object({
              title: z.string().trim().min(3).max(120),
              targetType: z.enum(["store", "product"]),
              productId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional(),
              aspectRatio: z.enum(["9:16", "16:9", "1:1"]),
              durationSeconds: z.number().int().min(6).max(30),
              accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/u).default("#27C5D9"),
              backgroundColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/u).default("#071B3A"),
              voiceoverText: z.string().trim().min(20).max(12000),
              scenes: z.array(z.object({ durationSeconds: z.number().int().min(2).max(15), headline: z.string().trim().min(2).max(100), body: z.string().max(220).default(""), visual: z.enum(["particles", "orbit", "grid", "wave", "bars", "glow"]), kicker: z.string().max(48).default("") }).strict()).min(2).max(8),
              references: z.array(z.object({ label: z.string().trim().min(1).max(120), url: z.string().url().max(2048).refine((value) => value.startsWith("https://"), "Référence HTTPS requise.").optional() }).strict()).max(8).default([]),
              callToAction: z.string().max(120).default("Découvrir maintenant"),
              autoRender: z.boolean().default(true),
            }).strict().safeParse(args);
            if (!input.success) throw new ShopError("Scénario de motion design invalide.", 400);
            if (input.data.targetType === "product") {
              if (!input.data.productId) throw new ShopError("Identifiant du produit requis.", 400);
              const product = await admin.read(`msdn/v3/shop/products/${input.data.productId}`, productSchema);
              if (!product || !shopMcpOwnsProduct(uid, storeId, product)) throw new ShopError("Ce produit ne vous appartient pas.", 403);
            } else {
              const ownStore = await admin.read(`msdn/v3/shop/stores/${storeId}`, storeSchema);
              if (!ownStore || ownStore.ownerUid !== uid) throw new ShopError("Boutique introuvable.", 404);
            }
            const sceneTotal = input.data.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
            if (Math.abs(sceneTotal - input.data.durationSeconds) > 2) throw new ShopError(`La somme des scènes (${sceneTotal} s) doit correspondre à la durée (${input.data.durationSeconds} s), à 2 secondes près.`, 400);
            const id = crypto.randomUUID().replaceAll("-", "");
            const record = {
              id, ownerUid: uid, storeId, targetType: input.data.targetType,
              ...(input.data.productId ? { productId: input.data.productId } : {}),
              title: input.data.title, aspectRatio: input.data.aspectRatio, durationSeconds: input.data.durationSeconds,
              accentColor: input.data.accentColor, backgroundColor: input.data.backgroundColor,
              voiceoverText: input.data.voiceoverText, scenes: input.data.scenes,
              references: input.data.references, callToAction: input.data.callToAction,
              autoRender: input.data.autoRender, status: "ready_for_render", createdAt: Date.now(), updatedAt: Date.now(),
              renderer: "msdn-canvas-motion-v1",
            };
            await admin.patch(`msdn/v3/shop/motionDesigns/${uid}`, { [id]: record });
            await writeMcpAudit(admin, uid, "create_motion_design");
            return rpc(id, { result: textResult(JSON.stringify({ ok: true, motionDesignId: id, title: record.title, durationSeconds: record.durationSeconds, aspectRatio: record.aspectRatio, status: record.status, autoRender: record.autoRender, voiceoverTextReady: true, referencesCount: record.references.length, nextStep: "Le Studio Motion Design du tableau vendeur rendra la vidéo et l’ajoutera à la boutique/fiche produit dès que le vendeur ouvre l’onglet Motion Design." })) });
          }
          if (name === "upload_media_from_url") {
            const input = z.object({ purpose: z.enum(["profile_avatar", "store_logo", "store_banner", "store_video", "product_image", "product_video"]), sourceUrl: z.string().url().max(2048), productId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional() }).strict().safeParse(args);
            if (!input.success) throw new ShopError("Demande média invalide.", 400);
            const mediaSourceUrl = normalizeMediaUrl(input.data.sourceUrl);
            const source = new URL(mediaSourceUrl);
            const hostname = source.hostname.toLowerCase();
            if (source.protocol !== "https:" || source.username || source.password || hostname === "localhost" || !hostname.includes(".") || [".local", ".localhost", ".internal", ".test", ".invalid", ".home", ".lan", ".example"].some((suffix) => hostname.endsWith(suffix)) || hostname === "metadata.google.internal" || hostname.startsWith("[") || /^\d{1,3}\./u.test(hostname)) throw new ShopError("L’image ou la vidéo doit être hébergée sur une URL HTTPS publique.", 400);
            if (["product_image", "product_video"].includes(input.data.purpose) && !input.data.productId) throw new ShopError("Identifiant de produit requis pour ce média.", 400);
            let mediaProduct: z.infer<typeof productSchema> | null = null;
            if (input.data.productId) {
              mediaProduct = await admin.read(`msdn/v3/shop/products/${input.data.productId}`, productSchema);
              if (mediaProduct === null || !shopMcpOwnsProduct(uid, storeId, mediaProduct)) throw new ShopError("Ce produit ne vous appartient pas.", 403);
            }
            const account = await cloudinaryAccount();
            if (account === null) throw new ShopError("Cloudinary n’est pas configuré dans Fondateur.", 503);
            const config: Record<string, { resource: "image" | "video"; formats: string; folder: string }> = {
              profile_avatar: { resource: "image", formats: "jpg,jpeg,png,webp", folder: `msdn/shop/avatars/${uid}` },
              store_logo: { resource: "image", formats: "jpg,jpeg,png,webp", folder: `msdn/shop/logos/${uid}` },
              store_banner: { resource: "image", formats: "jpg,jpeg,png,webp", folder: `msdn/shop/banners/${uid}` },
              store_video: { resource: "video", formats: "mp4,mov,webm,m4v", folder: `msdn/shop/videos/${uid}` },
              product_image: { resource: "image", formats: "jpg,jpeg,png,webp", folder: `msdn/shop/products/${uid}/${input.data.productId}` },
              product_video: { resource: "video", formats: "mp4,mov,webm,m4v", folder: `msdn/shop/products-videos/${uid}/${input.data.productId}` },
            };
            const mediaConfig = config[input.data.purpose];
            if (!mediaConfig) throw new ShopError("Demande média invalide.", 400);
            const timestamp = Math.floor(Date.now() / 1000);
            const parameters = { allowed_formats: mediaConfig.formats, folder: mediaConfig.folder, timestamp: String(timestamp) };
            const signatureBase = Object.entries(parameters).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join("&");
            const signature = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(`${signatureBase}${account.apiSecret}`));
            const signatureHex = Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
            const form = new FormData();
            form.set("file", mediaSourceUrl);
            form.set("api_key", account.apiKey);
            form.set("timestamp", String(timestamp));
            form.set("allowed_formats", mediaConfig.formats);
            form.set("folder", mediaConfig.folder);
            form.set("signature", signatureHex);
            let cloud: Response;
            try {
              cloud = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(account.cloudName)}/${mediaConfig.resource}/upload`, { method: "POST", body: form, redirect: "manual", signal: AbortSignal.timeout(25000) });
            } catch {
              throw new ShopError("Délai dépassé pendant l’import du média. Vérifiez que le lien est public (partage « Toute personne disposant du lien ») et réessayez.", 504);
            }
            const cloudBody: unknown = await cloud.json().catch(() => null);
            const uploaded = z.object({ secure_url: z.string().url(), public_id: z.string(), format: z.string().optional(), bytes: z.number().optional() }).safeParse(cloudBody);
            if (!cloud.ok || !uploaded.success || !uploaded.data.secure_url.startsWith("https://")) throw new ShopError("Cloudinary n’a pas pu importer ce média. Vérifiez le lien public et son format.", 502);
            const mediaUrl = uploaded.data.secure_url;
            const now = Date.now();
            if (input.data.purpose === "profile_avatar") await admin.patch("msdn/v3/shop/avatars", { [uid]: mediaUrl });
            else if (["store_logo", "store_banner", "store_video"].includes(input.data.purpose)) {
              const field = input.data.purpose === "store_logo" ? "logo" : input.data.purpose === "store_banner" ? "banner" : "presentationVideo";
              await admin.patch(`msdn/v3/shop/stores/${storeId}`, { [field]: mediaUrl, updatedAt: now });
            } else if (input.data.productId) {
              const field = input.data.purpose === "product_image" ? "image" : "videoUrl";
              await admin.patch(`msdn/v3/shop/products/${input.data.productId}`, { [field]: mediaUrl, updatedAt: now });
            }
            await writeMcpAudit(admin, uid, "upload_media_from_url");
            return rpc(id, { result: textResult(JSON.stringify({ ok: true, purpose: input.data.purpose, secureUrl: mediaUrl, format: uploaded.data.format ?? "", bytes: uploaded.data.bytes ?? 0, message: "Média importé et appliqué. Réutilisez la même fonction pour le remplacer." })) });
          }
          if (name === "upload_media") {
            const input = z.object({
              purpose: z.enum(["profile_avatar", "store_logo", "store_banner", "product_image"]),
              productId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional(),
              ...inlineImageShape,
            }).strict().safeParse(args);
            if (!input.success) throw new ShopError("Demande média invalide.", 400);
            if (!hasInlineImage(input.data)) {
              return rpc(id, { result: errorResult("Fournissez imageSvg, ou imageBase64 avec imageMime.") });
            }
            const targetProductId = input.data.purpose === "product_image" ? input.data.productId : undefined;
            if (input.data.purpose === "product_image") {
              if (targetProductId === undefined) throw new ShopError("Identifiant de produit requis pour une image produit.", 400);
              const mediaProduct = await admin.read(`msdn/v3/shop/products/${targetProductId}`, productSchema);
              if (mediaProduct === null || !shopMcpOwnsProduct(uid, storeId, mediaProduct)) throw new ShopError("Ce produit ne vous appartient pas.", 403);
            }
            const account = await cloudinaryAccount();
            if (account === null) throw new ShopError("Cloudinary n’est pas configuré dans Fondateur.", 503);
            const folders = {
              profile_avatar: `msdn/shop/avatars/${uid}`,
              store_logo: `msdn/shop/logos/${uid}`,
              store_banner: `msdn/shop/banners/${uid}`,
              product_image: `msdn/shop/products/${uid}/${targetProductId ?? ""}`,
            };
            const sent = await uploadInlineImage(account, folders[input.data.purpose], input.data);
            if ("error" in sent) return rpc(id, { result: errorResult(sent.error) });
            const appliedAt = Date.now();
            if (input.data.purpose === "profile_avatar") await admin.patch("msdn/v3/shop/avatars", { [uid]: sent.url });
            else if (input.data.purpose === "product_image" && targetProductId !== undefined) await admin.patch(`msdn/v3/shop/products/${targetProductId}`, { image: sent.url, updatedAt: appliedAt });
            else await admin.patch(`msdn/v3/shop/stores/${storeId}`, { [input.data.purpose === "store_logo" ? "logo" : "banner"]: sent.url, updatedAt: appliedAt });
            await writeMcpAudit(admin, uid, "upload_media");
            return rpc(id, { result: textResult(JSON.stringify({ ok: true, purpose: input.data.purpose, secureUrl: sent.url, message: "Image envoyée et appliquée. Réutilisez upload_media pour la remplacer." })) });
          }
          if (name === "get_market_insights") {
            const input = z.object({ days: z.number().int().min(1).max(30).default(30) }).strict().safeParse(args);
            if (!input.success) throw new ShopError("Période invalide.", 400);
            const [productsRaw, trafficRaw] = await Promise.all([
              admin.read("msdn/v3/shop/products", jsonValueSchema),
              admin.read(`msdn/v3/shop/traffic/${uid}`, jsonValueSchema),
            ]);
            const productMap = productsRaw !== null && typeof productsRaw === "object" && !Array.isArray(productsRaw) ? productsRaw as Record<string, JsonValue> : {};
            const live = Object.entries(productMap).flatMap(([productId, value]) => {
              const parsed = marketProductSchema.safeParse(value);
              return parsed.success && parsed.data.active !== false && parsed.data.status !== "deleted" ? [{ id: productId, ...parsed.data }] : [];
            });
            const own = live.filter((product) => product.sellerUid === uid);
            const effective = (product: { price?: number | undefined; promoPrice?: number | null | undefined }): number => product.promoPrice ?? product.price ?? 0;
            const group = (key: "type" | "category") => {
              const buckets = new Map<string, number[]>();
              for (const product of live) {
                const label = (product[key] ?? "Autre").trim() || "Autre";
                buckets.set(label, [...(buckets.get(label) ?? []), effective(product)]);
              }
              return [...buckets.entries()].map(([label, prices]) => ({ label, products: prices.length, medianPrice: median(prices), minPrice: Math.min(...prices), maxPrice: Math.max(...prices) })).sort((a, b) => b.products - a.products).slice(0, 12);
            };
            const trafficMap = trafficRaw !== null && typeof trafficRaw === "object" && !Array.isArray(trafficRaw) ? trafficRaw as Record<string, JsonValue> : {};
            const cutoff = new Date(Date.now() - input.data.days * 86_400_000).toISOString().slice(0, 10);
            const views: Record<string, number> = {};
            let storeViews = 0;
            for (const [day, raw] of Object.entries(trafficMap)) {
              if (day < cutoff || raw === null || typeof raw !== "object" || Array.isArray(raw)) continue;
              const row = raw as Record<string, JsonValue>;
              storeViews += Number(row.storeViews ?? 0);
              const byProduct = row.products !== null && typeof row.products === "object" && !Array.isArray(row.products) ? row.products as Record<string, JsonValue> : {};
              for (const [productId, count] of Object.entries(byProduct)) views[productId] = (views[productId] ?? 0) + Number(count ?? 0);
            }
            const byCategory = group("category");
            return rpc(id, { result: textResult(JSON.stringify({
              periodDays: input.data.days,
              store: { name: store.name, status: store.status },
              ownCatalog: own.map((product) => ({ id: product.id, title: product.title, type: product.type, category: product.category, price: product.price, promoPrice: product.promoPrice ?? null, views: views[product.id] ?? 0 })),
              ownStoreViews: storeViews,
              marketplace: { activeProducts: live.length, byType: group("type"), byCategory, lessCrowdedCategories: byCategory.filter((entry) => entry.products <= 2).map((entry) => entry.label) },
              note: "Données d'offre (ce qui est vendu) et de trafic de cette boutique uniquement; elles ne mesurent pas la demande réelle des acheteurs. Proposer des idées à valider avec le vendeur, puis demander son accord avant toute création.",
            })) });
          }
          if (name === "preview_ebook") {
            const input = ebookPreviewArgs.safeParse(args);
            if (!input.success) {
              const detail = input.error.issues.slice(0, 3).map((issue) => `${issue.path.join(".") || "champ"} : ${issue.message}`).join(" | ");
              return rpc(id, { result: errorResult(`Aperçu impossible (${detail}).`) });
            }
            const data = input.data;
            const pdf = buildSimplePdf({ title: data.title, subtitle: data.subtitle, author: data.author ?? store.name ?? "", accent: data.accent, chapters: data.chapters });
            const pageCount = Number(/\/Count (\d+)/u.exec(new TextDecoder("latin1").decode(pdf))?.[1] ?? 0);
            const productsRaw = await admin.read("msdn/v3/shop/products", jsonValueSchema);
            const productMap = productsRaw !== null && typeof productsRaw === "object" && !Array.isArray(productsRaw) ? productsRaw as Record<string, JsonValue> : {};
            const ebookPrices = Object.values(productMap).flatMap((value) => {
              const parsed = marketProductSchema.safeParse(value);
              return parsed.success && parsed.data.type === "ebook" && parsed.data.active !== false && parsed.data.status !== "deleted" ? [parsed.data.promoPrice ?? parsed.data.price ?? 0] : [];
            });
            const marketMedian = median(ebookPrices);
            const warnings: string[] = [];
            if (data.promoPrice !== undefined && data.promoPrice !== null && data.promoPrice >= data.price) warnings.push("Le prix promotionnel doit être inférieur au prix normal.");
            if (data.description.trim().length < 40) warnings.push("Description trop courte : elle doit donner envie d'acheter (contenu, public, bénéfice).");
            if (marketMedian > 0 && data.price > marketMedian * 2) warnings.push(`Prix au-dessus du double du prix médian des e-books (${marketMedian}).`);
            if (data.chapters.some((chapter) => chapter.body.trim().length < 200)) warnings.push("Au moins un chapitre est très court.");
            return rpc(id, { result: textResult(JSON.stringify({
              willCreate: false,
              title: data.title, price: data.price, promoPrice: data.promoPrice ?? null, marketMedianEbookPrice: marketMedian, ebooksOnMarketplace: ebookPrices.length,
              outline: data.chapters.map((chapter, index) => ({ n: index + 1, title: chapter.title, characters: chapter.body.length })),
              pdf: { pages: pageCount, bytes: pdf.length },
              warnings,
              nextStep: "Montrer cet aperçu au vendeur et attendre son accord explicite; ensuite seulement appeler publish_ebook avec confirmation PUBLIER CET E-BOOK.",
            })) });
          }
          if (name === "publish_ebook") {
            const input = ebookArgs.safeParse(args);
            if (!input.success) {
              const detail = input.error.issues.slice(0, 3).map((issue) => `${issue.path.join(".") || "champ"} : ${issue.message}`).join(" | ");
              return rpc(id, { result: errorResult(`E-book invalide (${detail}).`) });
            }
            const data = input.data;
            if (data.promoPrice !== undefined && data.promoPrice !== null && data.promoPrice >= data.price) {
              return rpc(id, { result: errorResult("Le prix promotionnel doit être inférieur au prix normal.") });
            }
            if (data.chapters.reduce((sum, chapter) => sum + chapter.body.length, 0) > 250_000) {
              return rpc(id, { result: errorResult("Contenu trop long (250 000 caractères maximum).") });
            }
            if (data.coverSvg !== undefined && !isSafeSvg(data.coverSvg)) {
              return rpc(id, { result: errorResult("Couverture SVG refusée : elle doit être un SVG simple, sans script ni lien externe.") });
            }
            const account = await cloudinaryAccount();
            if (account === null) throw new ShopError("Cloudinary n’est pas configuré dans Fondateur.", 503);
            const productId = crypto.randomUUID().replaceAll("-", "");
            const pdfBytes = buildSimplePdf({ title: data.title, subtitle: data.subtitle, author: data.author ?? store.name ?? "", accent: data.accent, chapters: data.chapters });
            if (pdfBytes.length > 8_000_000) return rpc(id, { result: errorResult("Le PDF dépasse 8 Mo : réduisez le contenu.") });
            const filePublicId = `msdn/shop/files/${uid}/${productId}/file-${crypto.randomUUID()}`;
            try {
              await cloudinarySignedUpload(account, "image", { allowed_formats: "pdf", public_id: filePublicId, type: "authenticated" }, new Blob([new Uint8Array(pdfBytes)], { type: "application/pdf" }), "ebook.pdf");
            } catch {
              throw new ShopError("Le PDF n’a pas pu être envoyé à Cloudinary. Aucun produit n’a été créé; réessayez.", 502);
            }
            let image = "";
            let coverStatus = "ok";
            try {
              const svg = data.coverSvg ?? buildCoverSvg({ title: data.title, subtitle: data.subtitle ?? "", tagline: data.coverTagline, brand: store.name ?? "E-book", accent: data.accent, background: data.background });
              const cover = await cloudinarySignedUpload(account, "image", { allowed_formats: "svg", folder: `msdn/shop/products/${uid}/${productId}` }, new Blob([svg], { type: "image/svg+xml" }), "cover.svg");
              image = cover.secureUrl.replace("/image/upload/", "/image/upload/f_png,w_900,q_auto/").replace(/\.svg$/iu, ".png");
            } catch {
              coverStatus = "echec";
            }
            const now = Date.now();
            const product: JsonObject = {
              id: productId, sellerUid: uid, storeId, storeName: store.name ?? "Boutique",
              title: data.title, description: data.description, type: "ebook", category: data.category,
              price: data.price, promoPrice: data.promoPrice ?? null, stock: null, shippingFee: null,
              image, affiliateEnabled: false, destinations: data.destinations, active: true, createdAt: now, updatedAt: now,
            };
            await admin.patch("msdn/v3/shop", {
              [`products/${productId}`]: product,
              [`productFiles/${productId}`]: {
                sellerUid: uid, storagePath: `shop/${uid}/products/${productId}/file-cloudinary.pdf`,
                name: `${data.title.replaceAll(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60)}.pdf`,
                cloudinaryPublicId: filePublicId, cloudinaryFormat: "pdf", cloudinaryResourceType: "image", cloudinaryDeliveryType: "authenticated",
              },
            });
            await writeMcpAudit(admin, uid, "publish_ebook");
            return rpc(id, { result: textResult(JSON.stringify({ ok: true, id: productId, title: data.title, price: data.price, promoPrice: data.promoPrice ?? null, chapters: data.chapters.length, pdfBytes: pdfBytes.length, image, cover: coverStatus, message: coverStatus === "ok" ? "E-book publié : PDF privé envoyé, couverture générée, fiche produit créée." : "E-book publié avec son PDF, mais la couverture n’a pas pu être générée : ajoutez-la ensuite." })) });
          }
          if (name === "create_product") {
            const input = productArgs.safeParse(args);
            if (!input.success) {
              const detail = input.error.issues.slice(0, 3).map((issue) => `${issue.path.join(".") || "champ"} : ${issue.message}`).join(" | ");
              return rpc(id, { result: errorResult(`Champs produit invalides (${detail}).`) });
            }
            if ((hasInlineImage(input.data) || [input.data.image, input.data.videoUrl].some((value) => typeof value === "string" && value !== "")) && !hasToolPermission(saved.permissions, "upload_media_from_url")) {
              throw new ShopError("L’ajout de photos et vidéos exige aussi l’autorisation médias.", 403);
            }
            if (input.data.promoPrice !== undefined && input.data.promoPrice !== null && input.data.promoPrice >= input.data.price) {
              return rpc(id, { result: errorResult("Le prix promotionnel doit être inférieur au prix normal.") });
            }
            const productId = crypto.randomUUID().replaceAll("-", "");
            if (hasInlineImage(input.data)) {
              const account = await cloudinaryAccount();
              if (account === null) throw new ShopError("Cloudinary n’est pas configuré dans Fondateur.", 503);
              const sent = await uploadInlineImage(account, `msdn/shop/products/${uid}/${productId}`, input.data);
              if ("error" in sent) return rpc(id, { result: errorResult(`${sent.error} Aucun produit n’a été créé.`) });
              input.data.image = sent.url;
            }
            delete input.data.imageSvg;
            delete input.data.imageBase64;
            delete input.data.imageMime;
            const now = Date.now();
            if (input.data.affiliateEnabled && input.data.affiliateRate === undefined) {
              input.data.affiliateRate = 15;
            }
            if (input.data.affiliateEnabled && (input.data.affiliateRate ?? 0) < 10) {
              throw new ShopError("La commission affiliée doit être comprise entre 10 et 50 %.", 400);
            }
            const product: JsonObject = {
              ...input.data,
              id: productId,
              sellerUid: uid,
              storeId,
              storeName: store.name ?? "Boutique",
              promoPrice: input.data.promoPrice ?? null,
              stock: input.data.stock ?? null,
              shippingFee: input.data.shippingFee ?? null,
              destinations: input.data.destinations,
              active: true,
              createdAt: now,
              updatedAt: now,
            };
            await admin.patch("msdn/v3/shop", { [`products/${productId}`]: product });
            await writeMcpAudit(admin, uid, "create_product");
            return rpc(id, { result: textResult(JSON.stringify(product)) });
          }
          if (name === "update_product" || name === "deactivate_product" || name === "delete_product" || name === "purge_product") {
            const identity = z.object({ id: keyIdSchema }).safeParse(args);
            if (!identity.success) {
              return rpc(id, { result: errorResult("Identifiant invalide.") });
            }
            const productId = identity.data.id;
            const current = await admin.read(`msdn/v3/shop/products/${productId}`, productSchema);
            if (current === null || !shopMcpOwnsProduct(uid, storeId, current)) {
              throw new ShopError(
                "Produit introuvable dans la boutique du vendeur authentifié.",
                404,
              );
            }
            if (name === "purge_product") {
              const purge = z.object({
                id: keyIdSchema,
                confirmTitle: z.string().trim().min(1).max(120),
                confirmation: z.literal("SUPPRIMER DEFINITIVEMENT"),
              }).strict().safeParse(args);
              if (!purge.success || purge.data.confirmTitle !== current.title) {
                throw new ShopError("Suppression refusée. Indiquez le titre exact du produit et SUPPRIMER DEFINITIVEMENT.", 400);
              }
              await admin.patch("msdn/v3/shop", { [`products/${productId}`]: null });
              await writeMcpAudit(admin, uid, "purge_product");
              return rpc(id, { result: textResult(JSON.stringify({ id: productId, purged: true, message: "Produit supprimé définitivement. Les commandes déjà passées conservent leur historique." })) });
            }
            if (name === "deactivate_product" || name === "delete_product") {
              if (name === "delete_product") {
                const confirmation = z.object({
                  id: keyIdSchema,
                  confirmTitle: z.string().trim().min(1).max(120),
                  confirmation: z.literal("RETIRER CE PRODUIT"),
                }).strict().safeParse(args);
                if (!confirmation.success || confirmation.data.confirmTitle !== current.title) {
                  throw new ShopError("Retrait refusé. Indiquez le titre exact du produit et RETIRER CE PRODUIT.", 400);
                }
              }
              const removedAt = Date.now();
              await admin.patch(`msdn/v3/shop/products/${productId}`, {
                active: false,
                ...(name === "delete_product" ? { status: "deleted", removedAt, removedBy: uid } : {}),
                updatedAt: removedAt,
              });
              await writeMcpAudit(admin, uid, name);
              return rpc(id, {
                result: textResult(JSON.stringify({
                  id: productId,
                  active: false,
                  status: name === "delete_product" ? "deleted" : "inactive",
                  message: name === "delete_product" ? "Produit retiré de la boutique; commandes et historique conservés." : "Produit désactivé; historique conservé.",
                })),
              });
            }
            const input = productUpdateArgs.safeParse(
              Object.fromEntries(Object.entries(args).filter(([field]) => field !== "id")),
            );
            if (!input.success || Object.keys(input.data).length === 0) {
              const detail = input.success ? "" : ` (${input.error.issues.slice(0, 3).map((issue) => `${issue.path.join(".") || "champ"} : ${issue.message}`).join(" | ")})`;
              return rpc(id, { result: errorResult(`Aucun champ modifiable valide${detail}.`) });
            }
            if ((hasInlineImage(input.data) || [input.data.image, input.data.videoUrl].some((value) => typeof value === "string" && value !== "")) && !hasToolPermission(saved.permissions, "upload_media_from_url")) {
              throw new ShopError("La modification des photos et vidéos exige aussi l’autorisation médias.", 403);
            }
            if (hasInlineImage(input.data)) {
              const account = await cloudinaryAccount();
              if (account === null) throw new ShopError("Cloudinary n’est pas configuré dans Fondateur.", 503);
              const sent = await uploadInlineImage(account, `msdn/shop/products/${uid}/${productId}`, input.data);
              if ("error" in sent) return rpc(id, { result: errorResult(`${sent.error} Le produit n’a pas été modifié.`) });
              input.data.image = sent.url;
            }
            delete input.data.imageSvg;
            delete input.data.imageBase64;
            delete input.data.imageMime;
            if (input.data.destinations !== undefined) {
              const wanted = input.data.destinations;
              input.data.destinations = {
                shop: wanted.shop ?? current.destinations.shop,
                marketplace: wanted.marketplace ?? current.destinations.marketplace,
                ebooks: wanted.ebooks ?? current.destinations.ebooks,
              };
            }
            const effectivePrice = input.data.price ?? current.price;
            if (input.data.promoPrice !== undefined && input.data.promoPrice !== null && input.data.promoPrice >= effectivePrice) {
              throw new ShopError("Le prix promotionnel doit être inférieur au prix normal.", 400);
            }
            if (input.data.affiliateEnabled === true && input.data.affiliateRate === undefined && (current.affiliateRate ?? 0) === 0) {
              input.data.affiliateRate = 15;
            }
            const patch: JsonObject = { ...input.data, updatedAt: Date.now() };
            if (input.data.affiliateEnabled === false) patch.affiliateRate = 0;
            await admin.patch(`msdn/v3/shop/products/${productId}`, patch);
            await writeMcpAudit(admin, uid, "update_product");
            return rpc(id, {
              result: textResult(
                JSON.stringify({ ...current, ...input.data, updatedAt: patch.updatedAt }),
              ),
            });
          }
          return rpc(id, { error: { code: -32_602, message: "Outil inconnu." } });
        }, "Le service connecteur est indisponible.");
      },
      GET: () =>
        new Response("MCP Streamable HTTP; utilisez POST.", {
          status: 405,
          headers: { "Content-Type": "text/plain", "Cache-Control": "no-store", Allow: "POST" },
        }),
    },
  },
});
