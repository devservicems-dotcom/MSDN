// Actions côté navigateur. Toutes passent par le client de l'utilisateur : la base applique les règles d'accès.
import { unzipSync, zipSync, strToU8 } from "fflate";
import { db } from "@/integrations/cloudflare/client";
import {
  guessMime,
  isIgnoredPath,
  isProbablyText,
  isSecretPath,
  sanitizePath,
  stripCommonRoot,
  ZIP_LIMITS,
} from "./core/zip";
import type { AgentEvent } from "./core/engine";
import { ASSISTANT_INSTRUCTIONS, ASSISTANT_NAME } from "./core/agent-templates";
import type { Row, Json } from "./db-types";

export async function audit(action: string, target?: string, meta?: Json): Promise<void> {
  await db
    .from("audit_logs")
    .insert({ action, ...(target ? { target } : {}), ...(meta === undefined ? {} : { meta }) });
}

export async function startConversation(
  agent: Pick<Row<"agents">, "id" | "name" | "project_id">,
): Promise<string> {
  let projectId = agent.project_id;
  if (!projectId) {
    const { data: p, error } = await db
      .from("projects")
      .insert({
        name: `Espace · ${agent.name}`.slice(0, 80),
        description: "Créé automatiquement pour les conversations de cet agent.",
      })
      .select("id")
      .single();
    if (error) throw error;
    projectId = p.id;
    await db.from("agents").update({ project_id: projectId }).eq("id", agent.id);
  }
  const { data, error } = await db
    .from("conversations")
    .insert({ agent_id: agent.id, project_id: projectId })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/** Ouvre (ou crée) l'Assistant MS et renvoie l'identifiant de sa conversation ; fresh=true démarre une nouvelle discussion. */
export async function openAssistant(fresh = false): Promise<string> {
  const { data: found } = await db
    .from("agents")
    .select("id,name,project_id")
    .contains("tools", ["studio"])
    .eq("archived", false)
    .order("created_at")
    .limit(1);
  let agent = found?.[0];
  if (!agent) {
    const { data, error } = await db
      .from("agents")
      .insert({
        name: ASSISTANT_NAME,
        avatar: "IA",
        role: "Guide du studio : crée et configure vos agents",
        description:
          "Discutez avec lui pour créer des agents, choisir leurs modèles, Skills et outils.",
        instructions: ASSISTANT_INSTRUCTIONS,
        tools: ["studio", "web_fetch"],
        routing_strategy: "auto",
        memory_enabled: true,
      })
      .select("id,name,project_id")
      .single();
    if (error) throw error;
    agent = data;
  }
  if (!fresh) {
    const { data: last } = await db
      .from("conversations")
      .select("id")
      .eq("agent_id", agent.id)
      .order("updated_at", { ascending: false })
      .limit(1);
    if (last?.[0]) return last[0].id;
  }
  const { data, error } = await db
    .from("conversations")
    .insert({ agent_id: agent.id, project_id: agent.project_id ?? null })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

export function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Durée d'un fichier audio ou vidéo, lue par le navigateur. */
export function mediaDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (!/^(audio|video)\//.test(file.type)) return resolve(null);
    const el = document.createElement(file.type.startsWith("video") ? "video" : "audio");
    const url = URL.createObjectURL(file);
    const done = (v: number | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () =>
      done(Number.isFinite(el.duration) ? Math.round(el.duration * 100) / 100 : null);
    el.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    el.src = url;
  });
}

export interface UploadedFile {
  path: string;
  mime: string;
  size: number;
  storagePath: string | null;
}

async function storeBytes(
  projectId: string,
  userId: string,
  path: string,
  bytes: Uint8Array,
  mimeHint: string,
  meta: Json = {},
): Promise<UploadedFile> {
  const now = new Date().toISOString();
  if (isProbablyText(path, bytes) && bytes.length <= ZIP_LIMITS.maxTextFileBytes) {
    const content = new TextDecoder().decode(bytes);
    const mime = guessMime(path, "text/plain");
    const { error } = await db.from("project_files").upsert(
      {
        project_id: projectId,
        path,
        content,
        storage_path: null,
        size: bytes.length,
        mime,
        meta,
        updated_by: "user",
        updated_at: now,
      },
      { onConflict: "project_id,path" },
    );
    if (error) throw error;
    return { path, mime, size: bytes.length, storagePath: null };
  }
  if (bytes.length > ZIP_LIMITS.maxBinaryFileBytes)
    throw new Error(`${path} : fichier trop volumineux (50 Mo maximum).`);
  const mime = mimeHint || guessMime(path);
  const storagePath = `${userId}/${projectId}/${path}`;
  const up = await db.storage
    .from("project-files")
    .upload(storagePath, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }), {
      contentType: mime,
      upsert: true,
    });
  if (up.error) throw new Error(`${path} : ${up.error.message}`);
  const { error } = await db.from("project_files").upsert(
    {
      project_id: projectId,
      path,
      content: null,
      storage_path: storagePath,
      size: bytes.length,
      mime,
      meta,
      updated_by: "user",
      updated_at: now,
    },
    { onConflict: "project_id,path" },
  );
  if (error) throw error;
  return { path, mime, size: bytes.length, storagePath };
}

export async function uploadToProject(
  projectId: string,
  userId: string,
  file: File,
  folder = "",
): Promise<UploadedFile> {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
  const path = sanitizePath(`${folder ? `${folder.replace(/\/+$/, "")}/` : ""}${rel}`);
  if (!path) throw new Error(`Nom de fichier refusé : ${file.name}`);
  if (file.size > ZIP_LIMITS.maxBinaryFileBytes)
    throw new Error(`${file.name} : fichier trop volumineux (50 Mo maximum).`);
  const duration = await mediaDuration(file);
  const bytes = new Uint8Array(await file.arrayBuffer());
  return storeBytes(
    projectId,
    userId,
    path,
    bytes,
    file.type,
    duration === null ? {} : { duration_seconds: duration },
  );
}

export interface ZipImportReport {
  imported: number;
  skipped: { path: string; reason: string }[];
}

/** Import d'une archive : taille, nombre d'entrées, chemins et taille décompressée sont contrôlés avant toute écriture. */
export async function importZip(
  file: File,
  projectId: string,
  userId: string,
  onProgress?: (done: number, total: number) => void,
): Promise<ZipImportReport> {
  if (file.size > ZIP_LIMITS.maxArchiveBytes)
    throw new Error("Archive trop volumineuse (50 Mo maximum).");
  const data = new Uint8Array(await file.arrayBuffer());
  if (data[0] !== 0x50 || data[1] !== 0x4b)
    throw new Error("Ce fichier n'est pas une archive ZIP valide.");
  const skipped: { path: string; reason: string }[] = [];
  let total = 0;
  let count = 0;
  const entries = unzipSync(data, {
    filter: (f) => {
      if (f.name.endsWith("/")) return false;
      const safe = sanitizePath(f.name);
      if (!safe) return (skipped.push({ path: f.name, reason: "chemin dangereux" }), false);
      if (isIgnoredPath(safe)) return false;
      if (f.originalSize > ZIP_LIMITS.maxBinaryFileBytes)
        return (skipped.push({ path: safe, reason: "fichier trop volumineux" }), false);
      count++;
      total += f.originalSize;
      if (count > ZIP_LIMITS.maxFiles)
        throw new Error(`Archive refusée : plus de ${ZIP_LIMITS.maxFiles} fichiers.`);
      if (total > ZIP_LIMITS.maxTotalBytes)
        throw new Error("Archive refusée : contenu décompressé trop volumineux (200 Mo maximum).");
      return true;
    },
  });
  const names = Object.keys(entries);
  const strip = stripCommonRoot(names.map((n) => sanitizePath(n) ?? n));
  let imported = 0;
  for (const name of names) {
    const safe = sanitizePath(strip(sanitizePath(name) ?? ""));
    const bytes = entries[name];
    if (!safe || !bytes) continue;
    try {
      await storeBytes(projectId, userId, safe, bytes, "");
      imported++;
    } catch (e) {
      skipped.push({ path: safe, reason: e instanceof Error ? e.message : "erreur" });
    }
    onProgress?.(imported + skipped.length, names.length);
  }
  await audit("zip_import", projectId, { imported, skipped: skipped.length });
  return { imported, skipped };
}

/** Export ZIP d'un projet. Les fichiers de secrets sont exclus sauf demande explicite. */
export async function exportProjectZip(
  project: { id: string; name: string },
  includeSecrets = false,
): Promise<{ files: number; excluded: string[] }> {
  const { data, error } = await db
    .from("project_files")
    .select("path,content,storage_path,size")
    .eq("project_id", project.id)
    .order("path")
    .limit(ZIP_LIMITS.maxFiles);
  if (error) throw error;
  const out: Record<string, Uint8Array> = {};
  const excluded: string[] = [];
  for (const f of data) {
    if (!includeSecrets && isSecretPath(f.path)) {
      excluded.push(f.path);
      continue;
    }
    if (f.content !== null) out[f.path] = strToU8(f.content);
    else if (f.storage_path) {
      const dl = await db.storage.from("project-files").download(f.storage_path);
      if (dl.error) {
        excluded.push(`${f.path} (illisible)`);
        continue;
      }
      out[f.path] = new Uint8Array(await dl.data.arrayBuffer());
    }
  }
  const zipped = zipSync(out, { level: 6 });
  downloadBlob(
    `${project.name.replace(/[^\w.-]+/g, "-") || "projet"}.zip`,
    new Blob([zipped as Uint8Array<ArrayBuffer>], { type: "application/zip" }),
  );
  await audit("zip_export", project.id, {
    files: Object.keys(out).length,
    excluded: excluded.length,
  });
  return { files: Object.keys(out).length, excluded };
}

export async function signedUrl(storagePath: string): Promise<string | null> {
  const { data } = await db.storage.from("project-files").createSignedUrl(storagePath, 3600);
  return data?.signedUrl ?? null;
}

/** Lit le flux d'événements d'une mission. */
export async function streamChat(
  body: unknown,
  onEvent: (ev: AgentEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const { data } = await db.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Session expirée. Reconnectez-vous.");
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(j.error ?? `Erreur ${res.status}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      for (const line of chunk.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        try {
          onEvent(JSON.parse(line.slice(6)) as AgentEvent);
        } catch {
          /* fragment ignoré */
        }
      }
    }
  }
}
