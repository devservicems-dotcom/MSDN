import { z } from "zod";

import { firebaseAdmin, firebaseAdminConfigured } from "./firebase-admin.server";

// Cloudinary account used by MS CHOP. Same order as the MSDN member and founder apps:
// 1) CLOUDINARY_* variables of this Worker; 2) the accounts saved in the Founder settings,
// stored encrypted (AES-GCM, SETTINGS_ENCRYPTION_KEY) under msdn/v3/secrets/cloudinary.
export interface CloudinaryAccount {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

const storedSecretSchema = z.object({ iv: z.string().min(1), data: z.string().min(1) }).loose();
const storedAccountsSchema = z.array(
  z
    .object({
      cloudName: z.string().min(1),
      apiKey: z.string().min(1),
      apiSecret: z.string().min(1),
    })
    .loose(),
);

const CACHE_MS = 5 * 60 * 1000;
let cached: { account: CloudinaryAccount; at: number } | null = null;

function envAccount(): CloudinaryAccount | null {
  const cloudName = (process.env["CLOUDINARY_CLOUD_NAME"] ?? "").trim();
  const apiKey = (process.env["CLOUDINARY_API_KEY"] ?? "").trim();
  const apiSecret = (process.env["CLOUDINARY_API_SECRET"] ?? "").trim();
  if (cloudName === "" || apiKey === "" || apiSecret === "") {
    return null;
  }
  return { cloudName, apiKey, apiSecret };
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.codePointAt(index) ?? 0;
  }
  return bytes;
}

export async function decryptStoredSecret(
  master: string,
  iv: string,
  data: string,
): Promise<string | null> {
  if (master.trim().length < 32) {
    return null;
  }
  try {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(master.trim()));
    const key = await crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(iv) },
      key,
      fromBase64(data),
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

export function firstStoredAccount(json: string): CloudinaryAccount | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const list = z.array(z.unknown()).safeParse(raw);
  if (!list.success) {
    return null;
  }
  for (const entry of list.data) {
    const account = storedAccountsSchema.element.safeParse(entry);
    if (account.success) {
      return {
        cloudName: account.data.cloudName.trim(),
        apiKey: account.data.apiKey.trim(),
        apiSecret: account.data.apiSecret.trim(),
      };
    }
  }
  return null;
}

async function storedAccount(): Promise<CloudinaryAccount | null> {
  const master = process.env["SETTINGS_ENCRYPTION_KEY"] ?? "";
  if (master.trim().length < 32 || !firebaseAdminConfigured()) {
    return null;
  }
  try {
    const admin = await firebaseAdmin();
    const record = await admin.read("msdn/v3/secrets/cloudinary", storedSecretSchema);
    if (record === null) {
      return null;
    }
    const json = await decryptStoredSecret(master, record.iv, record.data);
    return json === null ? null : firstStoredAccount(json);
  } catch {
    return null;
  }
}

export async function cloudinaryAccount(): Promise<CloudinaryAccount | null> {
  const fromEnv = envAccount();
  if (fromEnv !== null) {
    return fromEnv;
  }
  if (cached !== null && Date.now() - cached.at < CACHE_MS) {
    return cached.account;
  }
  const account = await storedAccount();
  if (account !== null) {
    cached = { account, at: Date.now() };
  }
  return account;
}
