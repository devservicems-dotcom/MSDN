import { getCloudflareEnv } from "./env.server";
import { deleteFromMsdnR2, downloadFromMsdnR2, fallbackToMsdnR2, mirrorToMsdnR2, stableStorageKey } from "./msdn-storage.server";
const MAX_FILE_BYTES = 50 * 1024 * 1024;
function safePath(path: string): string {
  const clean = path.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!clean || clean.split("/").some((p) => !p || p === "." || p === "..") || clean.length > 500)
    throw new Error("Chemin de fichier invalide.");
  return clean;
}
function resourceType(mime: string): string {
  return mime.startsWith("image/")
    ? "image"
    : mime.startsWith("audio/") || mime.startsWith("video/")
      ? "video"
      : "raw";
}
async function cloudinaryUpload(
  userId: string,
  path: string,
  mime: string,
  bytes: ArrayBuffer,
): Promise<{ publicId: string; resourceType: string; url: string } | null> {
  const env = getCloudflareEnv();
  // Cloudinary est réservé aux médias explicitement destinés à être publiés.
  const marker = path.indexOf("public-media/");
  if (
    marker < 0 ||
    (!mime.startsWith("image/") && !mime.startsWith("audio/") && !mime.startsWith("video/"))
  )
    return null;
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET)
    throw new Error("Cloudinary n'est pas configuré dans les secrets Worker.");
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const folder = `ms-agent-studio/${userId}`;
  const publicId = path
    .slice(marker + "public-media/".length)
    .replace(/[^a-zA-Z0-9/_-]/g, "_")
    .replace(/\.[^.]+$/, "")
    .slice(0, 180);
  const params = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}`;
  const hash = await crypto.subtle.digest(
    "SHA-1",
    new TextEncoder().encode(params + env.CLOUDINARY_API_SECRET),
  );
  const signature = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  const form = new FormData();
  form.set("file", new Blob([bytes], { type: mime }));
  form.set("api_key", env.CLOUDINARY_API_KEY);
  form.set("timestamp", timestamp);
  form.set("folder", folder);
  form.set("public_id", publicId);
  form.set("signature", signature);
  const rt = resourceType(mime);
  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${rt}/upload`,
    { method: "POST", body: form },
  );
  const data = (await response.json().catch(() => null)) as any;
  if (!response.ok || !data?.public_id || !data?.secure_url)
    throw new Error("Cloudinary a refusé le média.");
  return { publicId: String(data.public_id), resourceType: rt, url: String(data.secure_url) };
}
export async function uploadObject(
  userId: string,
  bucket: string,
  path: string,
  file: File,
): Promise<void> {
  const env = getCloudflareEnv();
  if (bucket !== "project-files") throw new Error("Espace de stockage inconnu.");
  const objectPath = safePath(path);
  if (!objectPath.startsWith(`${userId}/`))
    throw new Error("Le fichier doit être placé dans votre dossier personnel.");
  if (file.size > MAX_FILE_BYTES) throw new Error("Fichier trop volumineux (50 Mo maximum).");
  const mime = file.type || "application/octet-stream";
  const bytes = new Uint8Array(await file.arrayBuffer());
  const existing = await env.DB.prepare(
    "SELECT msdn_storage_id FROM storage_objects WHERE user_id=? AND bucket=? AND object_path=? LIMIT 1",
  ).bind(userId, bucket, objectPath).first<any>();
  const previousMsdnStorageId = existing?.msdn_storage_id ? String(existing.msdn_storage_id) : null;
  const id = crypto.randomUUID();
  const idem = await stableStorageKey(userId, bucket, objectPath, bytes);
  const cleanupPreviousSecondary = async (nextId: string | null) => {
    if (previousMsdnStorageId && previousMsdnStorageId !== nextId) {
      try { await deleteFromMsdnR2(previousMsdnStorageId, userId); }
      catch (error) { console.error("MSDN previous secondary object cleanup failed", error instanceof Error ? error.message : error); }
    }
  };
  const cloudinaryEligible = objectPath.includes("public-media/") &&
    (mime.startsWith("image/") || mime.startsWith("audio/") || mime.startsWith("video/"));

  let cloud: { publicId: string; resourceType: string; url: string } | null = null;
  let cloudinaryError: Error | null = null;
  if (cloudinaryEligible) {
    try {
      cloud = await cloudinaryUpload(userId, objectPath, mime, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    } catch (error) {
      cloudinaryError = error instanceof Error ? error : new Error("Cloudinary indisponible.");
    }
  }

  if (cloud) {
    let msdnStorageId: string | null = null;
    try {
      const backup = await mirrorToMsdnR2(userId, objectPath, bytes, mime, file.name || "upload.bin", idem, "cloudinary", cloud.url);
      msdnStorageId = backup.id;
    } catch (error) {
      // Le stockage principal est confirmé : une panne du miroir ne doit pas faire échouer l'upload.
      console.error("MSDN secondary storage mirror failed", error instanceof Error ? error.message : error);
    }
    await env.DB.prepare(
      `INSERT INTO storage_objects(id,user_id,bucket,object_path,storage_backend,cloudinary_public_id,resource_type,cloudinary_url,mime,size,msdn_storage_id)
      VALUES(?,?,?,?,'cloudinary',?,?,?,?,?,?) ON CONFLICT(bucket,object_path) DO UPDATE SET user_id=excluded.user_id,storage_backend='cloudinary',cloudinary_public_id=excluded.cloudinary_public_id,resource_type=excluded.resource_type,cloudinary_url=excluded.cloudinary_url,mime=excluded.mime,size=excluded.size,msdn_storage_id=excluded.msdn_storage_id`,
    ).bind(id, userId, bucket, objectPath, cloud.publicId, cloud.resourceType, cloud.url, mime, file.size, msdnStorageId).run();
    // Ne supprime l'ancienne copie qu'après confirmation de la nouvelle copie secondaire.
    // Si le miroir échoue, conserver l'ancien objet orphelin est plus sûr que détruire
    // une copie de secours encore disponible.
    if (msdnStorageId) await cleanupPreviousSecondary(msdnStorageId);
    return;
  }

  if (cloudinaryEligible && cloudinaryError) {
    const backup = await fallbackToMsdnR2(userId, objectPath, bytes, mime, file.name || "upload.bin", idem, "cloudinary", cloudinaryError.message);
    await env.DB.prepare(
      `INSERT INTO storage_objects(id,user_id,bucket,object_path,storage_backend,r2_key,cloudinary_public_id,resource_type,cloudinary_url,mime,size,msdn_storage_id)
      VALUES(?,?,?,?,'msdn-r2',NULL,NULL,NULL,NULL,?,?,?) ON CONFLICT(bucket,object_path) DO UPDATE SET user_id=excluded.user_id,storage_backend='msdn-r2',r2_key=NULL,cloudinary_public_id=NULL,resource_type=NULL,cloudinary_url=NULL,mime=excluded.mime,size=excluded.size,msdn_storage_id=excluded.msdn_storage_id`,
    ).bind(id, userId, bucket, objectPath, mime, file.size, backup.id).run();
    await cleanupPreviousSecondary(backup.id);
    return;
  }

  // Les fichiers privés restent d'abord sur le bucket R2 déjà utilisé par MS AGENT STUDIO.
  const key = `u/${userId}/${objectPath}`;
  let primaryError: Error | null = null;
  try {
    await env.FILES.put(key, bytes, {
      httpMetadata: { contentType: mime, cacheControl: "private, max-age=0, no-store" },
      customMetadata: { userId, bucket, objectPath },
    });
    const saved = await env.FILES.get(key);
    if (!saved) throw new Error("R2 principal n'a pas confirmé la relecture du fichier.");
    const savedBytes = new Uint8Array(await saved.arrayBuffer());
    if (savedBytes.byteLength !== bytes.byteLength || await stableStorageKey(userId, bucket, objectPath, savedBytes) !== idem) {
      throw new Error("La vérification d'intégrité du R2 principal a échoué.");
    }
  } catch (error) {
    primaryError = error instanceof Error ? error : new Error("R2 principal indisponible.");
  }

  if (primaryError) {
    const backup = await fallbackToMsdnR2(userId, objectPath, bytes, mime, file.name || "upload.bin", idem, "r2-primary", primaryError.message);
    await env.DB.prepare(
      `INSERT INTO storage_objects(id,user_id,bucket,object_path,storage_backend,r2_key,cloudinary_public_id,resource_type,cloudinary_url,mime,size,msdn_storage_id)
      VALUES(?,?,?,?,'msdn-r2',NULL,NULL,NULL,NULL,?,?,?) ON CONFLICT(bucket,object_path) DO UPDATE SET user_id=excluded.user_id,storage_backend='msdn-r2',r2_key=NULL,cloudinary_public_id=NULL,resource_type=NULL,cloudinary_url=NULL,mime=excluded.mime,size=excluded.size,msdn_storage_id=excluded.msdn_storage_id`,
    ).bind(id, userId, bucket, objectPath, mime, file.size, backup.id).run();
    await cleanupPreviousSecondary(backup.id);
    return;
  }

  let msdnStorageId: string | null = null;
  try {
    const backup = await mirrorToMsdnR2(userId, objectPath, bytes, mime, file.name || "upload.bin", idem, "r2-primary", `r2://${key}`);
    msdnStorageId = backup.id;
  } catch (error) {
    console.error("MSDN secondary storage mirror failed", error instanceof Error ? error.message : error);
  }
  await env.DB.prepare(
    `INSERT INTO storage_objects(id,user_id,bucket,object_path,storage_backend,r2_key,cloudinary_public_id,resource_type,cloudinary_url,mime,size,msdn_storage_id)
    VALUES(?,?,?,?,'r2',?,NULL,NULL,NULL,?,?,?) ON CONFLICT(bucket,object_path) DO UPDATE SET user_id=excluded.user_id,storage_backend='r2',r2_key=excluded.r2_key,cloudinary_public_id=NULL,resource_type=NULL,cloudinary_url=NULL,mime=excluded.mime,size=excluded.size,msdn_storage_id=excluded.msdn_storage_id`,
  ).bind(id, userId, bucket, objectPath, key, mime, file.size, msdnStorageId).run();
  // Même règle pour les fichiers privés : ne remplacer la référence secondaire
  // et ne nettoyer l'ancienne copie qu'une fois la nouvelle copie vérifiée.
  if (msdnStorageId) await cleanupPreviousSecondary(msdnStorageId);
}

export async function downloadObject(
  userId: string,
  bucket: string,
  path: string,
): Promise<Response> {
  const env = getCloudflareEnv();
  const objectPath = safePath(path);
  const row = await env.DB.prepare(
    "SELECT * FROM storage_objects WHERE user_id=? AND bucket=? AND object_path=?",
  )
    .bind(userId, bucket, objectPath)
    .first<any>();
  if (!row) return new Response("Fichier introuvable.", { status: 404 });
  if (row.storage_backend === "cloudinary") {
    try {
      const cloud = await fetch(
        String(
          row.cloudinary_url ||
            `https://res.cloudinary.com/${env.CLOUDINARY_CLOUD_NAME}/${row.resource_type}/upload/${String(row.cloudinary_public_id).split("/").map(encodeURIComponent).join("/")}`,
        ),
      );
      if (cloud.ok) {
        const headers = new Headers(cloud.headers);
        headers.set("cache-control", "private, no-store");
        headers.set("x-content-type-options", "nosniff");
        return new Response(cloud.body, { headers });
      }
    } catch (error) {
      console.error("Cloudinary primary download failed", error instanceof Error ? error.message : error);
    }
    if (row.msdn_storage_id) return downloadFromMsdnR2(String(row.msdn_storage_id), userId);
    return new Response("Média indisponible et aucune copie secondaire vérifiée n'est enregistrée.", { status: 502 });
  }
  if (row.storage_backend === "msdn-r2") {
    if (!row.msdn_storage_id) return new Response("Référence de secours absente.", { status: 404 });
    return downloadFromMsdnR2(String(row.msdn_storage_id), userId);
  }
  try {
    const object = await env.FILES.get(String(row.r2_key));
    if (object) {
      const headers = new Headers();
      headers.set("content-type", String(row.mime || "application/octet-stream"));
      headers.set("content-length", String(row.size || 0));
      headers.set("cache-control", "private, no-store");
      headers.set("x-content-type-options", "nosniff");
      return new Response(object.body, { headers });
    }
  } catch (error) {
    console.error("R2 primary download failed", error instanceof Error ? error.message : error);
  }
  if (row.msdn_storage_id) return downloadFromMsdnR2(String(row.msdn_storage_id), userId);
  return new Response("Fichier absent du stockage principal et aucune copie secondaire vérifiée n'est enregistrée.", { status: 404 });
}
export async function deleteObjects(
  userId: string,
  bucket: string,
  paths: string[],
): Promise<void> {
  const env = getCloudflareEnv();
  for (const item of paths.slice(0, 100)) {
    const path = safePath(item);
    const row = await env.DB.prepare(
      "SELECT * FROM storage_objects WHERE user_id=? AND bucket=? AND object_path=?",
    )
      .bind(userId, bucket, path)
      .first<any>();
    if (!row) continue;
    if (row.storage_backend === "r2" && row.r2_key) await env.FILES.delete(String(row.r2_key));
    if (row.storage_backend === "cloudinary" && row.cloudinary_public_id) {
      if (!env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET || !env.CLOUDINARY_CLOUD_NAME)
        throw new Error("Secrets Cloudinary manquants : suppression annulée.");
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const publicId = String(row.cloudinary_public_id);
      const raw = `public_id=${publicId}&timestamp=${timestamp}`;
      const hash = await crypto.subtle.digest(
        "SHA-1",
        new TextEncoder().encode(raw + env.CLOUDINARY_API_SECRET),
      );
      const signature = Array.from(new Uint8Array(hash), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      const form = new FormData();
      form.set("public_id", publicId);
      form.set("timestamp", timestamp);
      form.set("api_key", env.CLOUDINARY_API_KEY);
      form.set("signature", signature);
      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${row.resource_type}/destroy`,
        { method: "POST", body: form },
      );
      if (!response.ok) throw new Error("Cloudinary n'a pas confirmé la suppression du média.");
    }
    // La suppression est explicite (action utilisateur). On retire la copie secondaire après
    // la suppression confirmée du primaire ; en cas d'échec, la ligne reste récupérable.
    if (row.msdn_storage_id) await deleteFromMsdnR2(String(row.msdn_storage_id), userId);
    await env.DB.prepare(
      "DELETE FROM storage_objects WHERE user_id=? AND bucket=? AND object_path=?",
    )
      .bind(userId, bucket, path)
      .run();
  }
}
async function tokenDigest(token: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function storageUrl(
  userId: string,
  bucket: string,
  path: string,
  expiresIn = 3600,
  origin?: string,
): Promise<string> {
  const env = getCloudflareEnv();
  const clean = safePath(path);
  const row = await env.DB.prepare(
    "SELECT object_path FROM storage_objects WHERE user_id=? AND bucket=? AND object_path=?",
  )
    .bind(userId, bucket, clean)
    .first<any>();
  if (!row) throw new Error("Fichier introuvable.");
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const seconds = Math.max(60, Math.min(86400, Math.floor(expiresIn) || 3600));
  const expires = new Date(Date.now() + seconds * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO storage_links(token_hash,user_id,bucket,object_path,expires_at) VALUES(?,?,?,?,?)",
  )
    .bind(await tokenDigest(token), userId, bucket, clean, expires)
    .run();
  const base = (origin || env.APP_ORIGIN || "").replace(/\/$/, "");
  return `${base}/api/storage/download?token=${encodeURIComponent(token)}`;
}
export async function downloadObjectWithToken(token: string): Promise<Response> {
  const env = getCloudflareEnv();
  if (token.length < 40 || token.length > 100)
    return new Response("Lien invalide.", { status: 404 });
  const row = await env.DB.prepare(
    "SELECT user_id,bucket,object_path FROM storage_links WHERE token_hash=? AND datetime(expires_at)>datetime('now') LIMIT 1",
  )
    .bind(await tokenDigest(token))
    .first<any>();
  if (!row) return new Response("Lien expiré ou invalide.", { status: 404 });
  return downloadObject(String(row.user_id), String(row.bucket), String(row.object_path));
}
