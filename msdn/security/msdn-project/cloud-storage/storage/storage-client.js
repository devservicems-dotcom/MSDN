/**
 * Server-side MSDN Storage API client for Cloudflare Workers.
 * Keep this module on the server. Never expose MSDN_STORAGE_API_TOKEN to a browser.
 */
const DEFAULT_API = "https://storage.msdigitalnetwork.site";

function apiUrl(env) {
  return String(env.MSDN_STORAGE_API_URL || DEFAULT_API).replace(/\/+$/, "");
}

function toBytes(file) {
  if (file instanceof Uint8Array) return file;
  if (file instanceof ArrayBuffer) return new Uint8Array(file);
  if (file && typeof file.arrayBuffer === "function") return file.arrayBuffer().then((b) => new Uint8Array(b));
  throw new TypeError("file_must_be_a_File_Blob_or_byte_array");
}

function baseHeaders(env, ownerUid, logicalPath, idempotencyKey, filename, contentType) {
  if (!env.MSDN_STORAGE_API_TOKEN) throw new Error("MSDN_STORAGE_API_TOKEN_missing");
  if (!ownerUid || !logicalPath || !idempotencyKey) throw new Error("owner_path_and_idempotency_required");
  return {
    authorization: `Bearer ${env.MSDN_STORAGE_API_TOKEN}`,
    "x-storage-owner": String(ownerUid),
    "x-storage-path": String(logicalPath),
    "idempotency-key": String(idempotencyKey),
    "x-storage-filename": String(filename || "file.bin"),
    "content-type": String(contentType || "application/octet-stream")
  };
}

async function postR2(env, file, meta) {
  const bytes = await toBytes(file);
  const response = await fetch(apiUrl(env) + "/v1/fallback/upload", {
    method: "POST",
    headers: {
      ...baseHeaders(env, meta.ownerUid, meta.logicalPath, meta.idempotencyKey, meta.filename, meta.contentType),
      "x-storage-mode": meta.mode,
      "x-storage-primary-provider": meta.primaryProvider || "unknown",
      ...(meta.primaryRef ? { "x-storage-primary-ref": meta.primaryRef } : {}),
      ...(meta.primaryError ? { "x-storage-primary-error": meta.primaryError } : {})
    },
    body: bytes
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.ok !== true) {
    const error = new Error(payload.error || `storage_api_http_${response.status}`);
    error.status = response.status;
    error.details = payload;
    throw error;
  }
  return payload.storageRef;
}

/** Call only after the primary provider has failed. */
export async function saveFallbackToR2(env, file, meta) {
  if (!meta?.primaryError) throw new Error("primary_failure_reason_required");
  return postR2(env, file, { ...meta, mode: "fallback" });
}

/** Optional dual-write after a successful primary upload. */
export async function mirrorToR2(env, file, meta) {
  if (!meta?.primaryRef) throw new Error("primary_reference_required");
  return postR2(env, file, { ...meta, mode: "mirror" });
}

/** Primary-first strategy. The caller supplies its existing provider upload callback. */
export async function savePrimaryWithR2Fallback(env, file, meta, primaryUpload) {
  if (typeof primaryUpload !== "function") throw new TypeError("primaryUpload_callback_required");
  let primary;
  try {
    primary = await primaryUpload(file);
  } catch (primaryError) {
    const storageRef = await saveFallbackToR2(env, file, {
      ...meta,
      primaryProvider: meta.primaryProvider || "primary",
      primaryError: String(primaryError?.message || primaryError || "primary_provider_failed")
    });
    return { provider: "r2_fallback", primary: null, storageRef, primaryError: String(primaryError?.message || primaryError || "primary_provider_failed") };
  }
  let secondary = null;
  let secondaryError = null;
  try {
    secondary = await mirrorToR2(env, file, { ...meta, primaryRef: primary?.ref || primary?.url || String(primary) });
  } catch (error) {
    secondaryError = String(error?.message || error);
  }
  return { provider: "primary", primary, secondary, secondaryError };
}

/** Download through the authenticated Worker API; ownerUid must come from verified auth. */
export async function downloadFromR2(env, objectId, ownerUid) {
  if (!env.MSDN_STORAGE_API_TOKEN) throw new Error("MSDN_STORAGE_API_TOKEN_missing");
  const url = apiUrl(env) + "/v1/objects/" + encodeURIComponent(objectId) + "?ownerUid=" + encodeURIComponent(ownerUid);
  const response = await fetch(url, { headers: { authorization: `Bearer ${env.MSDN_STORAGE_API_TOKEN}` } });
  if (!response.ok) throw new Error(`storage_download_http_${response.status}`);
  return response;
}

/** Claim primary-retry jobs for this app. Requires a provider-specific retry adapter. */
export async function claimRetryJobs(env) {
  const response = await fetch(apiUrl(env) + "/v1/jobs/claim", {
    method: "POST",
    headers: { authorization: `Bearer ${env.MSDN_STORAGE_API_TOKEN}`, "content-type": "application/json" },
    body: "{}"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `storage_jobs_http_${response.status}`);
  return data.jobs || [];
}

export async function completeRetryJob(env, jobId, result) {
  const response = await fetch(apiUrl(env) + "/v1/jobs/" + encodeURIComponent(jobId) + "/complete", {
    method: "POST",
    headers: { authorization: `Bearer ${env.MSDN_STORAGE_API_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(result || {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `storage_job_complete_http_${response.status}`);
  return data;
}

/** Explicitly delete this application's secondary object after its primary deletion is confirmed. */
export async function deleteFromR2(env, objectId, ownerUid) {
  if (!env.MSDN_STORAGE_API_TOKEN) throw new Error("MSDN_STORAGE_API_TOKEN_missing");
  const url = apiUrl(env) + "/v1/objects/" + encodeURIComponent(objectId) + "?ownerUid=" + encodeURIComponent(ownerUid);
  const response = await fetch(url, { method: "DELETE", headers: { authorization: `Bearer ${env.MSDN_STORAGE_API_TOKEN}` } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.deleted !== true) throw new Error(data.error || `storage_delete_http_${response.status}`);
  return data;
}
