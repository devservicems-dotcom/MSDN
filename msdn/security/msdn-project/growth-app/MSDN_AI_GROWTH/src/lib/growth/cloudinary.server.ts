// Stockage des fichiers de la bibliothèque dans Cloudinary (API REST signée, compatible Cloudflare Workers).
// Les secrets CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY et CLOUDINARY_API_SECRET sont les mêmes que ceux
// des autres applications MSDN ; ils restent sur le serveur, jamais dans le navigateur.
import { AppError, toArrayBuffer } from "./fire.server";

export type CloudResourceType = "image" | "video" | "raw";

export interface StoredFile {
  publicId: string;
  url: string;
  resourceType: CloudResourceType;
}

export type UploadResult = { ok: true; file: StoredFile } | { ok: false; reason: string };

function read(name: string): string {
  return (process.env[name] ?? "").trim();
}

export function cloudinaryConfigured(): boolean {
  return read("CLOUDINARY_CLOUD_NAME") !== "" && read("CLOUDINARY_API_KEY") !== "" && read("CLOUDINARY_API_SECRET") !== "";
}

interface Credentials {
  cloud: string;
  key: string;
  secret: string;
}

function credentials(): Credentials {
  const cloud = read("CLOUDINARY_CLOUD_NAME");
  const key = read("CLOUDINARY_API_KEY");
  const secret = read("CLOUDINARY_API_SECRET");
  if (cloud === "" || key === "" || secret === "") {
    throw new AppError(
      "Cloudinary n’est pas encore relié : ajoute CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY et CLOUDINARY_API_SECRET.",
      503,
      "CLOUDINARY_NOT_CONFIGURED",
    );
  }
  if (!/^[a-z0-9_-]+$/i.test(cloud)) {
    throw new AppError("CLOUDINARY_CLOUD_NAME est invalide (nom du cloud, sans espace ni adresse).", 503, "CLOUDINARY_BAD_CLOUD");
  }
  if (!/^\d+$/.test(key)) {
    throw new AppError(
      "CLOUDINARY_API_KEY est invalide : mets le nombre « API Key » de Cloudinary (chiffres uniquement), pas l’API Secret.",
      503,
      "CLOUDINARY_BAD_KEY",
    );
  }
  return { cloud, key, secret };
}

async function sha1Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Signature Cloudinary : SHA-1 de « k=v&k=v… » (clés triées) suivi du secret. */
export async function signParams(params: Record<string, string>, secret: string): Promise<string> {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return sha1Hex(`${toSign}${secret}`);
}

export function resourceTypeFor(name: string, mime: string): CloudResourceType {
  if (/^image\//i.test(mime) || /\.(png|jpe?g|webp|gif)$/i.test(name)) return "image";
  if (/^video\//i.test(mime) || /\.(mp4|mov|webm)$/i.test(name)) return "video";
  return "raw";
}

function cloudinaryMessage(status: number, body: string): string {
  let message = "";
  try {
    message = (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? "";
  } catch {
    message = "";
  }
  if (/file size too large|too large/i.test(message)) {
    return "Cloudinary refuse ce fichier : il dépasse la taille permise par ton offre (10 Mo pour les documents et images sur l’offre gratuite).";
  }
  if (/invalid signature|invalid api_key|invalid cloud_name|unknown api key/i.test(message) || status === 401) {
    return "Cloudinary refuse les identifiants : vérifie CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY et CLOUDINARY_API_SECRET.";
  }
  return message !== "" ? `Cloudinary : ${message.slice(0, 160)}` : `Cloudinary est indisponible (${status}).`;
}

export async function storageUpload(path: string, bytes: Uint8Array, mime: string): Promise<UploadResult> {
  let creds: Credentials;
  try {
    creds = credentials();
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Cloudinary n’est pas configuré." };
  }
  const resourceType = resourceTypeFor(path, mime);
  // Pour les documents (« raw »), l'extension fait partie de l'identifiant ; pour les images et vidéos, non.
  const publicId = resourceType === "raw" ? path : path.replace(/\.[A-Za-z0-9]{1,5}$/, "");
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await signParams({ public_id: publicId, timestamp }, creds.secret);
  const form = new FormData();
  form.set("file", new Blob([toArrayBuffer(bytes)], { type: mime || "application/octet-stream" }), path.split("/").pop() ?? "fichier");
  form.set("public_id", publicId);
  form.set("timestamp", timestamp);
  form.set("api_key", creds.key);
  form.set("signature", signature);
  try {
    const response = await fetch(`https://api.cloudinary.com/v1_1/${creds.cloud}/${resourceType}/upload`, {
      method: "POST",
      body: form,
    });
    const text = await response.text().catch(() => "");
    if (!response.ok) {
      console.error(`Cloudinary upload [${response.status}]: ${text.slice(0, 300)}`);
      return { ok: false, reason: cloudinaryMessage(response.status, text) };
    }
    const data = JSON.parse(text) as { public_id?: string; secure_url?: string; resource_type?: string };
    if (!data.public_id || !data.secure_url) return { ok: false, reason: "Cloudinary n’a pas renvoyé l’adresse du fichier." };
    return {
      ok: true,
      file: {
        publicId: data.public_id,
        url: data.secure_url,
        resourceType: (["image", "video", "raw"] as const).find((type) => type === data.resource_type) ?? resourceType,
      },
    };
  } catch (error) {
    console.error("Cloudinary upload", error instanceof Error ? error.message : error);
    return { ok: false, reason: "Cloudinary n’a pas répondu. Réessaie dans un instant." };
  }
}

export async function storageDownload(url: string): Promise<Uint8Array | null> {
  // Seules les adresses de livraison Cloudinary sont acceptées.
  if (!/^https:\/\/res\.cloudinary\.com\//i.test(url)) return null;
  const response = await fetch(url);
  if (response.status === 404) return null;
  if (response.status === 401 || response.status === 403) {
    throw new AppError(
      "Cloudinary refuse de livrer ce fichier. Dans Cloudinary : Settings → Security → coche « PDF and ZIP files delivery », puis réessaie.",
      409,
      "CLOUDINARY_DELIVERY_BLOCKED",
    );
  }
  if (!response.ok) return null;
  return new Uint8Array(await response.arrayBuffer());
}

export async function storageDelete(file: { publicId: string; resourceType: CloudResourceType }): Promise<void> {
  try {
    const creds = credentials();
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await signParams({ public_id: file.publicId, timestamp }, creds.secret);
    await fetch(`https://api.cloudinary.com/v1_1/${creds.cloud}/${file.resourceType}/destroy`, {
      method: "POST",
      body: new URLSearchParams({ public_id: file.publicId, timestamp, api_key: creds.key, signature }),
    });
  } catch (error) {
    console.error("Cloudinary delete", error instanceof Error ? error.message : error);
  }
}
