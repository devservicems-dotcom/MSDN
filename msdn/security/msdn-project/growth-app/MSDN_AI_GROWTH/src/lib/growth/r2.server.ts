export interface R2UploadedPart {
  partNumber: number;
  etag: string;
}
export interface R2MultipartUploadLike {
  uploadId: string;
  uploadPart(partNumber: number, value: ArrayBuffer | Uint8Array | ReadableStream): Promise<{ etag: string }>;
  complete(parts: Array<R2UploadedPart>): Promise<unknown>;
  abort(): Promise<void>;
}
export interface R2ObjectLike {
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}
export interface R2BucketLike {
  createMultipartUpload(key: string, options?: { httpMetadata?: { contentType?: string } }): Promise<R2MultipartUploadLike>;
  resumeMultipartUpload(key: string, uploadId: string): R2MultipartUploadLike;
  head(key: string): Promise<R2ObjectLike | null>;
  get(key: string): Promise<R2ObjectLike | null>;
  delete(key: string): Promise<void>;
}

type RuntimeEnv = { GROWTH_ASSETS_BUCKET?: R2BucketLike };

export function growthAssetsBucket(): R2BucketLike {
  const env = (globalThis as typeof globalThis & { __MSDN_CF_ENV__?: RuntimeEnv }).__MSDN_CF_ENV__ ?? {};
  if (!env.GROWTH_ASSETS_BUCKET) {
    throw new Error('Le stockage R2 Growth n’est pas configuré. Crée le bucket msdn-growth-assets et ajoute le binding GROWTH_ASSETS_BUCKET.');
  }
  return env.GROWTH_ASSETS_BUCKET;
}

export async function deleteGrowthR2Object(key: string): Promise<void> {
  if (!key || key.length > 1024) return;
  const env = (globalThis as typeof globalThis & { __MSDN_CF_ENV__?: RuntimeEnv }).__MSDN_CF_ENV__ ?? {};
  if (!env.GROWTH_ASSETS_BUCKET) return;
  await env.GROWTH_ASSETS_BUCKET.delete(key);
}
