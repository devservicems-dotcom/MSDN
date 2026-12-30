import { env as workerEnv } from "cloudflare:workers";

export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(sql: string): Promise<unknown>;
}
export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream | string,
    options?: any,
  ): Promise<any>;
  get(key: string): Promise<any>;
  delete(key: string | string[]): Promise<void>;
}
export interface CloudflareEnv {
  DB: D1DatabaseLike;
  FILES: R2BucketLike;
  APP_ORIGIN?: string;
  MSDN_STORAGE_API_URL?: string;
  MSDN_STORAGE_API_TOKEN?: string;
  SECRETS_ENCRYPTION_KEY?: string;
  MSDN_FIREBASE_PROJECT_ID?: string;
  MSDN_FIREBASE_WEB_API_KEY?: string;
  MSDN_WORKER_INTERNAL_TOKEN?: string;
  MEMBER?: { fetch(request: Request): Promise<Response> };
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  [key: string]: unknown;
}
export function getCloudflareEnv(): CloudflareEnv {
  return workerEnv as unknown as CloudflareEnv;
}
