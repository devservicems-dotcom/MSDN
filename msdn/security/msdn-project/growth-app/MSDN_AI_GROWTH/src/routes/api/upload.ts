import { createFileRoute } from "@tanstack/react-router";

import { errorResponse, requireFounder } from "@/lib/growth/auth.server";
import { MAX_EXTRACT_BYTES, MAX_UPLOAD_BYTES, categoryOf, extractFile } from "@/lib/growth/extract.server";
import { AppError, logActivity, newId, setDoc } from "@/lib/growth/fire.server";
import { growthAssetsBucket } from "@/lib/growth/r2.server";
import { growthDb } from "@/lib/growth/d1.server";

const ALLOWED = /\.(pdf|zip|docx|txt|md|png|jpe?g|webp|mp4)$/i;
const PART_BYTES = 8 * 1024 * 1024;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

type SessionRow = {
  id: string;
  uid: string;
  object_key: string;
  upload_id: string;
  asset_id: string;
  file_name: string;
  mime: string;
  size_bytes: number;
  expected_parts: number;
  expires_at: number;
};

type PartRow = { part_number: number; etag: string; size_bytes: number };

async function ensureUploadSchema(): Promise<void> {
  const db = growthDb();
  await db.prepare(`CREATE TABLE IF NOT EXISTS training_upload_sessions (
    id TEXT PRIMARY KEY, uid TEXT NOT NULL, object_key TEXT NOT NULL, upload_id TEXT NOT NULL,
    asset_id TEXT NOT NULL, file_name TEXT NOT NULL, mime TEXT NOT NULL, size_bytes INTEGER NOT NULL,
    expected_parts INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS training_upload_sessions_uid_idx ON training_upload_sessions(uid, expires_at)").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS training_upload_parts (
    session_id TEXT NOT NULL, part_number INTEGER NOT NULL, etag TEXT NOT NULL, size_bytes INTEGER NOT NULL,
    created_at INTEGER NOT NULL, PRIMARY KEY(session_id, part_number)
  )`).run();
}

function safeFileName(value: string): string {
  return value.replaceAll(/[^A-Za-z0-9._-]+/g, "_").slice(-120) || "fichier";
}

function categoryFromSize(name: string, mime: string) {
  return categoryOf(name, mime);
}

async function loadSession(id: string, uid: string): Promise<SessionRow> {
  const row = await growthDb().prepare("SELECT * FROM training_upload_sessions WHERE id = ? AND uid = ? AND expires_at > ?")
    .bind(id, uid, Date.now()).first<SessionRow>();
  if (!row) throw new AppError("Session d’envoi introuvable ou expirée. Recommence l’envoi.", 404, "UPLOAD_SESSION_MISSING");
  return row;
}

async function deleteSession(id: string): Promise<void> {
  const db = growthDb();
  await db.prepare("DELETE FROM training_upload_parts WHERE session_id = ?").bind(id).run();
  await db.prepare("DELETE FROM training_upload_sessions WHERE id = ?").bind(id).run();
}

async function beginUpload(request: Request, uid: string): Promise<Response> {
  const input = await request.json().catch(() => null) as { fileName?: unknown; mime?: unknown; sizeBytes?: unknown } | null;
  const fileName = typeof input?.fileName === "string" ? input.fileName.trim() : "";
  const mime = typeof input?.mime === "string" ? input.mime.slice(0, 120) : "application/octet-stream";
  const sizeBytes = typeof input?.sizeBytes === "number" ? input.sizeBytes : NaN;
  if (!fileName || !ALLOWED.test(fileName)) throw new AppError("Format non accepté. Utilise PDF, ZIP, DOCX, TXT, PNG, JPG, WEBP ou MP4.", 415);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_UPLOAD_BYTES) {
    throw new AppError("La taille du fichier doit être comprise entre 1 octet et 200 Mo.", 413);
  }
  const bucket = growthAssetsBucket();
  await ensureUploadSchema();
  const sessionId = newId();
  const assetId = newId();
  const objectKey = `msdn-ai-growth/${uid}/${assetId}/${safeFileName(fileName)}`;
  const created = await bucket.createMultipartUpload(objectKey, { httpMetadata: { contentType: mime || "application/octet-stream" } });
  if (!created.uploadId || typeof created.uploadId !== "string") {
    await created.abort().catch(() => undefined);
    throw new AppError("Cloudflare R2 n’a pas fourni l’identifiant multipart. Vérifie le binding R2 et recommence.", 503, "R2_MULTIPART_INIT_FAILED");
  }
  const totalParts = Math.ceil(sizeBytes / PART_BYTES);
  const now = Date.now();
  try {
    await growthDb().prepare(`INSERT INTO training_upload_sessions
      (id, uid, object_key, upload_id, asset_id, file_name, mime, size_bytes, expected_parts, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(sessionId, uid, objectKey, created.uploadId, assetId,
        fileName.slice(0, 200), mime, sizeBytes, totalParts, now, now + SESSION_TTL_MS).run();
  } catch (error) {
    await created.abort().catch(() => undefined);
    throw error;
  }
  return Response.json({ ok: true, data: { sessionId, partSize: PART_BYTES, totalParts, maxBytes: MAX_UPLOAD_BYTES } }, { headers: { "Cache-Control": "no-store" } });
}

async function uploadPart(request: Request, uid: string, url: URL): Promise<Response> {
  await ensureUploadSchema();
  const sessionId = url.searchParams.get("sessionId") ?? "";
  const partNumber = Number(url.searchParams.get("partNumber"));
  const session = await loadSession(sessionId, uid);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > session.expected_parts) {
    throw new AppError("Numéro de morceau invalide.", 400);
  }
  const expectedSize = partNumber === session.expected_parts
    ? session.size_bytes - PART_BYTES * (session.expected_parts - 1)
    : PART_BYTES;
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength !== expectedSize) throw new AppError("Taille de morceau incorrecte. Relance cette partie de l’envoi.", 400);
  const upload = growthAssetsBucket().resumeMultipartUpload(session.object_key, session.upload_id);
  const result = await upload.uploadPart(partNumber, bytes);
  await growthDb().prepare(`INSERT INTO training_upload_parts (session_id, part_number, etag, size_bytes, created_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(session_id, part_number) DO UPDATE SET etag=excluded.etag, size_bytes=excluded.size_bytes, created_at=excluded.created_at`)
    .bind(sessionId, partNumber, result.etag, bytes.byteLength, Date.now()).run();
  return Response.json({ ok: true, data: { etag: result.etag, partNumber } }, { headers: { "Cache-Control": "no-store" } });
}

async function completeUpload(request: Request, uid: string): Promise<Response> {
  const input = await request.json().catch(() => null) as { sessionId?: unknown } | null;
  const sessionId = typeof input?.sessionId === "string" ? input.sessionId : "";
  await ensureUploadSchema();
  const session = await loadSession(sessionId, uid);
  const db = growthDb();
  const partsResult = await db.prepare("SELECT part_number, etag, size_bytes FROM training_upload_parts WHERE session_id = ? ORDER BY part_number ASC")
    .bind(sessionId).all<PartRow>();
  const rows = partsResult.results ?? [];
  if (rows.length !== session.expected_parts || rows.some((row, index) => row.part_number !== index + 1 || !row.etag)) {
    throw new AppError("Tous les morceaux ne sont pas reçus. L’envoi peut reprendre sans recommencer.", 409, "UPLOAD_PARTS_INCOMPLETE");
  }
  const parts = rows.map((row) => ({ partNumber: row.part_number, etag: row.etag }));
  const bucket = growthAssetsBucket();
  const upload = bucket.resumeMultipartUpload(session.object_key, session.upload_id);
  await upload.complete(parts);
  const head = await bucket.head(session.object_key);
  if (!head || head.size !== session.size_bytes) {
    await bucket.delete(session.object_key).catch(() => undefined);
    await deleteSession(sessionId);
    throw new AppError("Le fichier final ne correspond pas à la taille envoyée. Recommence l’envoi.", 502);
  }

  let extraction = { category: categoryFromSize(session.file_name, session.mime), text: "", entries: [] as Array<string>, ignored: [] as Array<string> };
  // Le stockage accepte 200 Mo. Pour protéger la mémoire et le temps CPU du Worker,
  // l’extraction automatique reste réservée aux documents de 20 Mo maximum.
  if (session.size_bytes <= MAX_EXTRACT_BYTES) {
    const object = await bucket.get(session.object_key);
    if (object?.arrayBuffer) {
      extraction = await extractFile(session.file_name, session.mime, new Uint8Array(await object.arrayBuffer()));
    }
  }

  try {
    await setDoc("training_assets", session.asset_id, {
      name: session.file_name,
      mime: session.mime,
      size: session.size_bytes,
      category: extraction.category,
      storagePath: session.object_key,
      storageUrl: "",
      storageType: "r2",
      stored: true,
      textLength: extraction.text.length,
      textPreview: extraction.text.slice(0, 400),
      entries: extraction.entries.slice(0, 100),
      ignored: extraction.ignored.slice(0, 100),
      createdAt: Date.now(),
    });
    if (extraction.text) {
      await setDoc("training_asset_texts", session.asset_id, {
        name: session.file_name,
        text: extraction.text,
        createdAt: Date.now(),
      });
    }
    await logActivity("Fichier ajouté à la bibliothèque", `${session.file_name} · ${session.size_bytes} octets · R2`, "success");
  } catch (error) {
    await bucket.delete(session.object_key).catch(() => undefined);
    throw error;
  } finally {
    await deleteSession(sessionId);
  }

  return Response.json({ ok: true, data: {
    id: session.asset_id, stored: true, storageError: "",
    textLength: extraction.text.length, entries: extraction.entries, ignored: extraction.ignored,
    extractionSkipped: session.size_bytes > MAX_EXTRACT_BYTES,
  } }, { headers: { "Cache-Control": "no-store" } });
}

async function abortUpload(uid: string, request: Request): Promise<Response> {
  const input = await request.json().catch(() => null) as { sessionId?: unknown } | null;
  const sessionId = typeof input?.sessionId === "string" ? input.sessionId : "";
  await ensureUploadSchema();
  const session = await growthDb().prepare("SELECT * FROM training_upload_sessions WHERE id = ? AND uid = ?")
    .bind(sessionId, uid).first<SessionRow>();
  if (session) {
    await growthAssetsBucket().resumeMultipartUpload(session.object_key, session.upload_id).abort().catch(() => undefined);
    await deleteSession(sessionId);
  }
  return Response.json({ ok: true, data: { aborted: Boolean(session) } }, { headers: { "Cache-Control": "no-store" } });
}

export const Route = createFileRoute("/api/upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const founder = await requireFounder(request);
          const url = new URL(request.url);
          const action = url.searchParams.get("action") ?? "";
          if (action === "begin") return await beginUpload(request, founder.uid);
          if (action === "part") return await uploadPart(request, founder.uid, url);
          if (action === "complete") return await completeUpload(request, founder.uid);
          if (action === "abort") return await abortUpload(founder.uid, request);
          throw new AppError("Action d’upload inconnue.", 400);
        } catch (error) {
          return errorResponse(error);
        }
      },
    },
  },
});
