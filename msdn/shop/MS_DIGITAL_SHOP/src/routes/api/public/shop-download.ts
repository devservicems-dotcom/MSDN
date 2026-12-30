import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import {
  isExpectedProductFilePublicId,
  isExpectedProductStoragePath,
  isPaidDigitalProductEntitlement,
  isTrustedFileFetchUrl,
  isTrustedLegacyFileUrl,
} from "@/lib/shop-download-security";
import { canGuestDownloadEbook } from "@/lib/guest-checkout";
import { textOr } from "@/lib/shop-logic";
import { memberSchema, tolerantFlag, tolerantText } from "@/lib/shop-state";

const STORAGE_URL =
  "https://storage.googleapis.com/storage/v1/b/ms-digital-network.firebasestorage.app/o";
const requestSchema = z.object({ productId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u) });
const fileSchema = z.object({
  sellerUid: tolerantText,
  storagePath: tolerantText,
  name: tolerantText,
  cloudinaryPublicId: tolerantText,
  cloudinaryFormat: tolerantText,
  cloudinaryResourceType: tolerantText,
  cloudinaryDeliveryType: tolerantText,
});
const publicItemSchema = z.object({
  sellerUid: tolerantText,
  ownerUid: tolerantText,
  fileUrl: tolerantText,
  url: tolerantText,
  title: tolerantText,
});
const accessSchema = z.object({ active: tolerantFlag, paymentId: tolerantText });
const paymentStatusSchema = z.object({
  status: tolerantText,
  email: z.string().optional(),
  items: z.array(z.object({ productId: z.string(), type: z.string() }).passthrough()).optional(),
});

/** Fetches a trusted storage URL while validating every redirect and limiting hops. */
async function fetchTrustedFile(input: string, initialHeaders?: HeadersInit): Promise<Response> {
  let current: URL;
  try { current = new URL(input); } catch { throw new Error("URL de fichier invalide."); }
  const headers = new Headers(initialHeaders);
  for (let hop = 0; hop <= 3; hop += 1) {
    if (!isTrustedFileFetchUrl(current.href)) throw new Error("Destination de fichier non autorisée.");
    const response = await fetch(current, { headers, redirect: "manual", signal: AbortSignal.timeout(30_000) });
    if (response.status < 300 || response.status >= 400) return response;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location || hop === 3) throw new Error("Redirection de fichier invalide ou excessive.");
    let next: URL;
    try { next = new URL(location, current); } catch { throw new Error("Destination de redirection invalide."); }
    if (!isTrustedFileFetchUrl(next.href)) throw new Error("Redirection vers un domaine non autorisé.");
    if (next.origin !== current.origin) headers.delete("Authorization");
    current = next;
  }
  throw new Error("Redirection de fichier excessive.");
}

export const Route = createFileRoute("/api/public/shop-download")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request, { allowAnonymous: true });
          const raw = await request.text();
          if (raw.length > 1024) throw new ShopError("Demande trop volumineuse.", 413);
          let input: unknown;
          try { input = JSON.parse(raw); } catch { throw new ShopError("Demande invalide."); }
          const body = requestSchema.safeParse(input);
          if (!body.success) {
            throw new ShopError("Produit invalide.");
          }
          const { productId } = body.data;
          const admin = await firebaseAdmin();
          const member = await admin.read(`msdn/v3/users/${user.uid}`, memberSchema);
          if (member?.banned === true) {
            throw new ShopError("Compte bloqué.", 403);
          }
          const file = await admin.read(`msdn/v3/shop/productFiles/${productId}`, fileSchema);
          const publicItem = await admin.read(
            `msdn/v3/publicMarketplace/${productId}`,
            publicItemSchema,
          );
          const listedUrl = textOr(publicItem?.fileUrl, publicItem?.url ?? "");
          const publicUrl = isTrustedLegacyFileUrl(listedUrl) ? listedUrl : "";
          let purchasePaymentId = "VENDEUR";
          let buyerEmail = user.email;
          const looksLikePdf = (file?.cloudinaryFormat ?? "").toLowerCase() === "pdf" || /\.pdf(?:$|[?#])/iu.test(file?.name ?? "") || /\.pdf(?:$|[?#])/iu.test(publicItem?.title ?? "");
          const cloudinaryPublicId = file?.cloudinaryPublicId ?? "";
          const storagePath = file?.storagePath ?? "";
          const fileSeller = file?.sellerUid ?? "";
          if (cloudinaryPublicId === "" && storagePath === "" && publicUrl === "") {
            throw new ShopError("Fichier non disponible. Contactez le vendeur.", 404);
          }
          if (
            cloudinaryPublicId !== "" &&
            (!(["raw", "image"].includes(file?.cloudinaryResourceType ?? "")) ||
              (file?.cloudinaryResourceType === "image" && file?.cloudinaryFormat !== "pdf") ||
              !isExpectedProductFilePublicId(cloudinaryPublicId, fileSeller, productId, file?.cloudinaryFormat ?? ""))
          ) {
            throw new ShopError("Fichier Cloudinary non disponible. Contactez le vendeur.", 404);
          }
          if (
            cloudinaryPublicId === "" &&
            storagePath !== "" &&
            !isExpectedProductStoragePath(storagePath, fileSeller, productId)
          ) {
            throw new ShopError("Fichier non disponible. Contactez le vendeur.", 404);
          }
          const sellerUid = textOr(
            fileSeller,
            textOr(publicItem?.sellerUid, publicItem?.ownerUid ?? ""),
          );
          if (sellerUid !== user.uid) {
            const access = await admin.read(
              `msdn/v3/shop/library/${user.uid}/${productId}`,
              accessSchema,
            );
            if (access?.active !== true || !/^[A-Za-z0-9_-]{1,200}$/u.test(access.paymentId ?? "")) {
              throw new ShopError("Vous ne disposez pas d’un accès valide à ce fichier.", 403);
            }
            const payment = await admin.read(
              `msdn/v3/shop/payments/${user.uid}/${access.paymentId}`,
              paymentStatusSchema,
            );
            if (!payment || !isPaidDigitalProductEntitlement(payment, productId)) {
              throw new ShopError("Aucun paiement confirmé ne couvre ce fichier.", 403);
            }
            if (user.isAnonymous && !canGuestDownloadEbook(payment.items ?? [], productId)) {
              throw new ShopError("Une session invitée peut télécharger uniquement un e-book payé.", 403);
            }
            buyerEmail = payment.email ?? user.email ?? "";
            purchasePaymentId = access.paymentId ?? "";
          }
          if (looksLikePdf && (file?.cloudinaryResourceType !== "image" || file?.cloudinaryDeliveryType !== "authenticated" || (file?.cloudinaryFormat ?? "").toLowerCase() !== "pdf")) {
            throw new ShopError("Ce PDF doit être réimporté dans MS CHOP avec la protection nominative activée avant tout téléchargement.", 409);
          }
          let response: Response;
          if (cloudinaryPublicId !== "") {
            const { privateCloudinaryDownload, watermarkedCloudinaryPdfDownload } = await import("@/lib/cloudinary-download.server");
            if (file?.cloudinaryResourceType === "image" && file?.cloudinaryFormat === "pdf") {
              const buyerName = textOr(member?.name, user.isAnonymous ? "Acheteur invité" : "Membre MSDN").slice(0, 80);
              response = await watermarkedCloudinaryPdfDownload(
                cloudinaryPublicId,
                buyerName,
                buyerEmail || "email-indisponible",
                purchasePaymentId,
              );
            } else if (file?.cloudinaryResourceType === "raw") {
              // Existing RAW PDFs cannot be transformed; do not silently send an unwatermarked copy.
              if ((file?.cloudinaryFormat ?? "").toLowerCase() === "pdf") {
                throw new ShopError("Ce PDF a été importé avant le filigrane nominatif. Le vendeur doit le réimporter pour activer la protection.", 409);
              }
              response = await privateCloudinaryDownload(
                cloudinaryPublicId,
                textOr(file?.cloudinaryFormat, "bin"),
              );
            } else {
              throw new ShopError("Format sécurisé non pris en charge.", 415);
            }
          } else if (publicUrl === "") {
            response = await fetchTrustedFile(
              `${STORAGE_URL}/${encodeURIComponent(storagePath)}?alt=media`,
              { Authorization: `Bearer ${admin.token}` },
            );
          } else {
            response = await fetchTrustedFile(publicUrl);
          }
          if (response.status >= 300 && response.status < 400) {
            throw new ShopError("Redirection non autorisée.", 502);
          }
          if (!response.ok || response.body === null) {
            throw new ShopError("Fichier indisponible. Contactez l’assistance.", 502);
          }
          const filename = textOr(file?.name, textOr(publicItem?.title, `produit-${productId}`))
            .replaceAll(/[\r\n"\\/]/gu, "_")
            .slice(0, 150);
          return new Response(response.body, {
            headers: {
              "Content-Type": "application/octet-stream",
              "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
              "Cache-Control": "private, no-store",
              "X-Content-Type-Options": "nosniff",
            },
          });
        });
      },
    },
  },
});
