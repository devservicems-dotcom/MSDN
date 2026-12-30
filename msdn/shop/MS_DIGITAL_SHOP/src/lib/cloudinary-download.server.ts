import { z } from "zod";

import { cloudinaryAccount } from "./cloudinary-accounts.server";
import { ShopError } from "./firebase-admin.server";

async function sha1Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-1", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function signingString(parameters: Record<string, string>): string {
  return Object.keys(parameters)
    .toSorted()
    .map((key) => `${key}=${parameters[key] ?? ""}`)
    .join("&");
}

export async function privateCloudinaryDownload(
  publicId: string,
  format: string,
  timeoutMs = 30_000,
): Promise<Response> {
  const safeId = z
    .string()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9_./-]+$/u)
    .safeParse(publicId);
  const normalizedFormat = format.toLowerCase();
  const safeFormat = z
    .string()
    .regex(/^[a-z0-9]{2,8}$/u)
    .safeParse(normalizedFormat);
  if (
    !safeId.success ||
    !safeFormat.success ||
    publicId.startsWith("/") ||
    publicId.includes("..")
  ) {
    throw new ShopError("Identifiant de fichier Cloudinary invalide.", 400);
  }
  const cfg = await cloudinaryAccount();
  if (cfg === null) {
    throw new ShopError("Stockage Cloudinary non configuré.", 503);
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const expiresAt = timestamp + 15 * 60;
  const parameters = {
    attachment: "true",
    expires_at: String(expiresAt),
    format: normalizedFormat,
    public_id: publicId,
    timestamp: String(timestamp),
  } satisfies Record<string, string>;
  const signature = await sha1Hex(`${signingString(parameters)}${cfg.apiSecret}`);
  const url = new URL(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/raw/download`,
  );
  for (const [key, value] of Object.entries(parameters)) {
    url.searchParams.set(key, value);
  }
  url.searchParams.set("api_key", cfg.apiKey);
  url.searchParams.set("signature", signature);

  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    if (location === null) {
      throw new ShopError("Redirection Cloudinary non autorisée.", 502);
    }
    let destination: URL;
    try {
      destination = new URL(location, url);
    } catch {
      throw new ShopError("Redirection Cloudinary invalide.", 502);
    }
    if (
      destination.protocol !== "https:" ||
      !["api.cloudinary.com", "res.cloudinary.com"].includes(destination.hostname)
    ) {
      throw new ShopError("Redirection Cloudinary non autorisée.", 502);
    }
    const redirected = await fetch(destination, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (redirected.status >= 300 && redirected.status < 400) {
      throw new ShopError("Redirection Cloudinary excessive.", 502);
    }
    return redirected;
  }
  return response;
}

function base64Url(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function sha1Base64Url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(input));
  return base64Url(new Uint8Array(digest));
}

function cleanOverlayText(value: string, max = 90): string {
  return Array.from(value.normalize("NFKC"))
    .filter((character) => character >= " " && character !== "\u007F")
    .join("")
    .replaceAll(/[\\/]/gu, "-")
    .slice(0, max);
}

/**
 * Delivers a PDF uploaded as image/authenticated with a server-signed transformation.
 * fl_rasterize plus fl_layer_apply is Cloudinary's documented pattern for applying
 * an overlay to each PDF page. The signature covers the exact transformation + public ID.
 */
async function transformedCloudinaryPdfDownload(
  publicId: string,
  buyerName: string,
  buyerEmail: string,
  orderId: string,
  timeoutMs = 45_000,
): Promise<Response> {
  const safeId = z
    .string()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9_./-]+$/u)
    .safeParse(publicId);
  if (!safeId.success || publicId.startsWith("/") || publicId.includes("..")) {
    throw new ShopError("Identifiant PDF Cloudinary invalide.", 400);
  }
  const cfg = await cloudinaryAccount();
  if (cfg === null) throw new ShopError("Stockage Cloudinary non configuré.", 503);

  const label = `Achete par ${cleanOverlayText(buyerName, 54)} | ${cleanOverlayText(buyerEmail, 72)} | Commande #${cleanOverlayText(orderId, 36)}`;
  const encoded = encodeURIComponent(label.replaceAll(/[,%?#]/gu, " "));
  const transformation = `fl_rasterize,w_1800/l_text:Arial_14_bold:${encoded},co_rgb:555555,o_52/fl_layer_apply,g_south,y_22`;
  const digest = await sha1Base64Url(`${transformation}/${publicId}.pdf${cfg.apiSecret}`);
  const signature = digest.slice(0, 8);
  const url = new URL(
    `https://res.cloudinary.com/${encodeURIComponent(cfg.cloudName)}/image/authenticated/s--${signature}--/${transformation}/${publicId}.pdf`,
  );
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    if (!location) throw new ShopError("Redirection Cloudinary non autorisée.", 502);
    let destination: URL;
    try { destination = new URL(location, url); }
    catch { throw new ShopError("Redirection Cloudinary invalide.", 502); }
    if (
      destination.protocol !== "https:" ||
      !["res.cloudinary.com", "api.cloudinary.com"].includes(destination.hostname)
    ) throw new ShopError("Redirection Cloudinary non autorisée.", 502);
    const redirected = await fetch(destination, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (redirected.status >= 300 && redirected.status < 400) {
      throw new ShopError("Redirection Cloudinary excessive.", 502);
    }
    if (!redirected.ok || redirected.body === null) {
      throw new ShopError("Le PDF filigrané n’a pas pu être généré. Réessayez ou contactez l’assistance.", 502);
    }
    return redirected;
  }
  if (!response.ok || response.body === null) {
    throw new ShopError("Le PDF filigrané n’a pas pu être généré. Le vendeur doit vérifier que Cloudinary autorise la livraison PDF.", 502);
  }
  return response;
}

/** Fetches the untouched original through Cloudinary's signed API (never exposed to the buyer). */
async function originalCloudinaryPdf(publicId: string, timeoutMs: number): Promise<Uint8Array> {
  const cfg = await cloudinaryAccount();
  if (cfg === null) throw new ShopError("Stockage Cloudinary non configuré.", 503);
  const parameters: Record<string, string> = {
    format: "pdf",
    public_id: publicId,
    timestamp: String(Math.floor(Date.now() / 1000)),
    type: "authenticated",
  };
  const signature = await sha1Hex(`${signingString(parameters)}${cfg.apiSecret}`);
  const url = new URL(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/download`);
  for (const [key, value] of Object.entries({ ...parameters, api_key: cfg.apiKey, signature })) {
    url.searchParams.set(key, value);
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`Cloudinary ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * Buyer-stamped PDF. First the Cloudinary transformation; if the account refuses it,
 * the Worker stamps every page itself. An unstamped file is never returned.
 */
export async function watermarkedCloudinaryPdfDownload(
  publicId: string,
  buyerName: string,
  buyerEmail: string,
  orderId: string,
  timeoutMs = 45_000,
): Promise<Response> {
  try {
    return await transformedCloudinaryPdfDownload(publicId, buyerName, buyerEmail, orderId, timeoutMs);
  } catch (error) {
    if (error instanceof ShopError && error.message.includes("invalide")) throw error;
    try {
      const { stampPdf } = await import("./pdf-stamp.server");
      const label = `Achete par ${cleanOverlayText(buyerName, 54)} | ${cleanOverlayText(buyerEmail, 72)} | Commande #${cleanOverlayText(orderId, 36)}`;
      const bytes = await stampPdf(await originalCloudinaryPdf(publicId, timeoutMs), label);
      return new Response(bytes as BodyInit, {
        headers: { "content-type": "application/pdf", "content-length": String(bytes.byteLength) },
      });
    } catch (fallbackError) {
      console.error("PDF watermark fallback failed", fallbackError);
      throw error;
    }
  }
}
