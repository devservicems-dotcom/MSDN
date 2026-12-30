const FIREBASE_BUCKET = "ms-digital-network.firebasestorage.app";
const TRUSTED_CLOUDINARY_HOSTS = new Set(["res.cloudinary.com"]);

/**
 * Checks that a seller-uploaded product file belongs to the expected seller/product.
 * Cloudinary image assets (including protected PDFs) commonly return a public_id
 * without the file extension, so a PDF's .pdf suffix is optional here.
 */
export function isExpectedProductFilePublicId(
  publicId: string,
  sellerUid: string,
  productId: string,
  format: string,
): boolean {
  const prefix = `msdn/shop/files/${sellerUid}/${productId}/file-`;
  if (!publicId.startsWith(prefix)) return false;
  const generatedPart = publicId.slice(prefix.length);
  if (format.toLowerCase() === "pdf") {
    return /^[A-Za-z0-9_-]{8,128}(?:\.pdf)?$/iu.test(generatedPart);
  }
  const extension = `.${format.toLowerCase()}`;
  if (!generatedPart.toLowerCase().endsWith(extension)) return false;
  return /^[A-Za-z0-9_-]{8,128}$/iu.test(generatedPart.slice(0, -extension.length));
}

export function isTrustedLegacyFileUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    (url.port !== "" && url.port !== "443")
  ) {
    return false;
  }

  if (TRUSTED_CLOUDINARY_HOSTS.has(url.hostname)) {
    return true;
  }
  if (url.hostname === "firebasestorage.googleapis.com") {
    return url.pathname.startsWith(`/v0/b/${FIREBASE_BUCKET}/o/`);
  }
  if (url.hostname === "storage.googleapis.com") {
    return url.pathname.startsWith(`/${FIREBASE_BUCKET}/`);
  }
  return url.hostname === FIREBASE_BUCKET;
}

/** Restricts Firebase object names to the exact seller/product folder and a single file name. */
export function isExpectedProductStoragePath(
  storagePath: string,
  sellerUid: string,
  productId: string,
): boolean {
  const prefix = `shop/${sellerUid}/products/${productId}/file-`;
  if (!storagePath.startsWith(prefix)) return false;
  const filename = storagePath.slice(prefix.length);
  return /^(?:cloudinary|[A-Za-z0-9_-]{8,128})(?:\.[A-Za-z0-9]{1,10})?$/iu.test(filename);
}

/** A paid library record alone is insufficient: its payment must contain this exact digital product. */
export function isPaidDigitalProductEntitlement(
  payment: { status?: string | undefined; items?: Array<{ productId: string; type: string }> | undefined } | null | undefined,
  productId: string,
): boolean {
  return payment?.status === "paid" && payment.items?.some(
    (item) => item.productId === productId && ["ebook", "fichier", "formation"].includes(item.type),
  ) === true;
}

/** Accept only trusted HTTPS file endpoints for bounded server-side retrieval and redirects. */
export function isTrustedFileFetchUrl(value: string): boolean {
  if (isTrustedLegacyFileUrl(value)) return true;
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || (url.port !== "" && url.port !== "443")) return false;
  return url.hostname === "storage.googleapis.com" && (
    url.pathname.startsWith(`/storage/v1/b/${FIREBASE_BUCKET}/o/`) ||
    url.pathname.startsWith(`/download/storage/v1/b/${FIREBASE_BUCKET}/o/`)
  );
}
