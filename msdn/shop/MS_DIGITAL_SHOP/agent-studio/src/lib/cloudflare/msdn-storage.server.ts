import { getCloudflareEnv } from "./env.server";

const DEFAULT_API = "https://storage.msdigitalnetwork.site";
export interface MsdnStorageRef {
  id: string;
  bucket: string;
  key: string;
  sha256: string;
  sizeBytes: number;
  syncStatus: string;
  primaryStatus: string;
  mode: "fallback" | "mirror";
}

function apiBase(): string {
  const env = getCloudflareEnv();
  return String(env.MSDN_STORAGE_API_URL || DEFAULT_API).replace(/\/+$/, "");
}

function token(): string {
  const value = String(getCloudflareEnv().MSDN_STORAGE_API_TOKEN || "").trim();
  if (value.length < 32) throw new Error("MSDN_STORAGE_API_TOKEN n'est pas configuré.");
  return value;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function uploadToMsdnR2(
  ownerUid: string,
  logicalPath: string,
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
  idempotencyKey: string,
  mode: "fallback" | "mirror",
  primaryProvider: string,
  primaryRef?: string,
  primaryError?: string,
): Promise<MsdnStorageRef> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${token()}`,
    "content-type": mimeType || "application/octet-stream",
    "x-storage-owner": ownerUid,
    "x-storage-path": logicalPath,
    "idempotency-key": idempotencyKey,
    "x-storage-filename": fileName,
    "x-storage-mode": mode,
    "x-storage-primary-provider": primaryProvider,
  };
  if (primaryRef) headers["x-storage-primary-ref"] = primaryRef;
  if (primaryError) headers["x-storage-primary-error"] = primaryError.slice(0, 1000);
  const response = await fetch(`${apiBase()}/v1/fallback/upload`, {
    method: "POST",
    headers,
    body: new Uint8Array(bytes),
  });
  const body = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    detail?: string;
    storageRef?: MsdnStorageRef;
  };
  if (!response.ok || body.ok !== true || !body.storageRef) {
    throw new Error(body.error || body.detail || `MSDN Storage API (${response.status})`);
  }
  return body.storageRef;
}

export async function mirrorToMsdnR2(
  ownerUid: string,
  logicalPath: string,
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
  idempotencyKey: string,
  primaryProvider: string,
  primaryRef: string,
): Promise<MsdnStorageRef> {
  return uploadToMsdnR2(ownerUid, logicalPath, bytes, mimeType, fileName, idempotencyKey, "mirror", primaryProvider, primaryRef);
}

export async function fallbackToMsdnR2(
  ownerUid: string,
  logicalPath: string,
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
  idempotencyKey: string,
  primaryProvider: string,
  primaryError: string,
): Promise<MsdnStorageRef> {
  return uploadToMsdnR2(ownerUid, logicalPath, bytes, mimeType, fileName, idempotencyKey, "fallback", primaryProvider, undefined, primaryError);
}

export async function downloadFromMsdnR2(objectId: string, ownerUid: string): Promise<Response> {
  const response = await fetch(`${apiBase()}/v1/objects/${encodeURIComponent(objectId)}?ownerUid=${encodeURIComponent(ownerUid)}`, {
    headers: { authorization: `Bearer ${token()}` },
  });
  if (!response.ok) throw new Error(`Téléchargement R2 MSDN impossible (${response.status}).`);
  return response;
}

export async function deleteFromMsdnR2(objectId: string, ownerUid: string): Promise<void> {
  const response = await fetch(`${apiBase()}/v1/objects/${encodeURIComponent(objectId)}?ownerUid=${encodeURIComponent(ownerUid)}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token()}` },
  });
  if (!response.ok) throw new Error(`Suppression du secours MSDN impossible (${response.status}).`);
}

export async function stableStorageKey(ownerUid: string, bucket: string, path: string, bytes: Uint8Array): Promise<string> {
  const digest = await sha256(bytes);
  const input = new TextEncoder().encode(`${ownerUid}\n${bucket}\n${path}\n${digest}`);
  return sha256(input);
}
