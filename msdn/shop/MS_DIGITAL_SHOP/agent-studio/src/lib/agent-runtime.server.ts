// Outils réellement exécutés pour un agent. Chaque opération passe par le client de l'utilisateur (règles d'accès appliquées).
import type { ToolCall, ToolDef } from "./core/llm";
import type { ToolOutcome } from "./core/engine";
import { TOOL_LABELS } from "./core/tools";
import { guessMime, isProbablyText, sanitizePath } from "./core/zip";
import { readLimitedText, safeFetch } from "./core/ssrf";
import {
  ActionError,
  buildActionRequest,
  connectorHosts,
  toolNameFor,
  type ConnectorDef,
} from "./core/connector-http";
import { getProvider } from "./core/providers";
import { classifyFailure } from "./core/failover";
import { buildStudioTools } from "./studio-tools.server";
import { mcpCallTool, mcpListTools, type McpTarget } from "./core/mcp";
import {
  riskyCommandReason,
  runnerCall,
  workspaceId,
  type RunnerCapabilities,
  type RunnerTarget,
} from "./core/runner-client";
import { redact } from "./core/crypto.server";
import { zipSync } from "fflate";
import { isSecretPath } from "./core/zip";
import { getSecret } from "./vault.server";
import type { Row, Json } from "./db-types";
import type { UserClient } from "./server-auth.server";

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => typeof v === "object" && v !== null && !Array.isArray(v);
const asObj = (v: unknown): J => (isObj(v) ? v : {});
const S = (v: unknown): string => (typeof v === "string" ? v : "");

export interface RuntimeConnector {
  row: Row<"connectors">;
  actions: Row<"connector_actions">[];
  secret: string | null;
}
export interface RuntimeCtx {
  db: UserClient;
  userId: string;
  agent: Row<"agents">;
  projectId: string | null;
  taskId: string;
  runner: { target: RunnerTarget; caps: RunnerCapabilities } | null;
  connectors: RuntimeConnector[];
  onPlan(steps: { title: string; status: string }[]): Promise<void>;
  signal?: AbortSignal;
}
export interface Toolset {
  defs: ToolDef[];
  available: string[];
  missing: string[];
  notices: string[];
  label(name: string): string;
  needsConfirmation(call: ToolCall): string | null;
  exec(call: ToolCall): Promise<ToolOutcome & { imageUrl?: string }>;
}

const fn = (
  name: string,
  description: string,
  properties: J,
  required: string[] = [],
): ToolDef => ({
  type: "function",
  function: {
    name,
    description,
    parameters: { type: "object", properties, required, additionalProperties: false },
  },
});
const ok = (output: string): ToolOutcome => ({ ok: true, output });
const fail = (output: string): ToolOutcome => ({ ok: false, output });

function parseArgs(call: ToolCall): J {
  try {
    return asObj(JSON.parse(call.function.arguments || "{}"));
  } catch {
    throw new Error("Arguments JSON invalides.");
  }
}

function connectorDef(row: Row<"connectors">): ConnectorDef {
  return {
    base_url: row.base_url,
    auth_type: row.auth_type,
    auth_config: asObj(row.auth_config),
    allowed_domains: row.allowed_domains,
  };
}

function mcpTarget(c: RuntimeConnector): McpTarget {
  const def = connectorDef(c.row);
  const headers: Record<string, string> = {};
  if (c.row.auth_type === "bearer" && c.secret) headers["authorization"] = `Bearer ${c.secret}`;
  if (c.row.auth_type === "header" && c.secret) {
    const name = S(def.auth_config["header_name"]).toLowerCase();
    if (/^[a-z0-9-]{1,64}$/.test(name)) headers[name] = c.secret;
  }
  return { url: c.row.base_url, headers, allowedHosts: connectorHosts(def) };
}

const b64ToBytes = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
async function readBytesLimited(res: Response, max: number): Promise<Uint8Array> {
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > max)
    throw new Error(`Fichier trop volumineux (${Math.round(max / 1048576)} Mo maximum).`);
  return buf;
}

export async function buildToolset(ctx: RuntimeCtx): Promise<Toolset> {
  const enabled = new Set(ctx.agent.tools);
  const perms = asObj(ctx.agent.permissions);
  const confirmSensitive = perms["confirm_sensitive"] !== false;
  const defs: ToolDef[] = [];
  const available: string[] = [];
  const missing: string[] = [];
  const notices: string[] = [];
  const labels = new Map<string, string>(Object.entries(TOOL_LABELS));
  const handlers = new Map<string, (a: J) => Promise<ToolOutcome & { imageUrl?: string }>>();
  const confirmers = new Map<string, (a: J) => string | null>();
  const { db, userId, projectId } = ctx;
  const secrets = [ctx.runner?.target.token, ...ctx.connectors.map((c) => c.secret)];

  /** Enregistre un fichier binaire dans le projet (stockage privé) et renvoie un lien signé. */
  const saveBinary = async (
    path: string,
    bytes: Uint8Array,
    mime: string,
  ): Promise<{ error?: string; url?: string }> => {
    if (!projectId) return { error: "Aucun projet associé." };
    const storagePath = `${userId}/${projectId}/${path}`;
    const up = await db.storage
      .from("project-files")
      .upload(storagePath, bytes, { contentType: mime, upsert: true });
    if (up.error) return { error: `Stockage refusé : ${up.error.message}` };
    const { error } = await db.from("project_files").upsert(
      {
        project_id: projectId,
        path,
        content: null,
        storage_path: storagePath,
        size: bytes.length,
        mime,
        updated_by: "agent",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "project_id,path" },
    );
    if (error) return { error: error.message };
    const signed = await db.storage.from("project-files").createSignedUrl(storagePath, 3600);
    return signed.data?.signedUrl ? { url: signed.data.signedUrl } : {};
  };

  defs.push(
    fn(
      "update_plan",
      "Crée ou met à jour le plan de la mission, affiché en direct à l'utilisateur. Envoie toujours la liste complète des étapes.",
      {
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              status: {
                type: "string",
                enum: ["todo", "running", "done", "failed", "blocked", "waiting"],
              },
            },
            required: ["title", "status"],
          },
        },
      },
      ["steps"],
    ),
  );
  handlers.set("update_plan", async (a) => {
    const steps = (Array.isArray(a["steps"]) ? a["steps"] : [])
      .filter(isObj)
      .slice(0, 30)
      .map((s) => ({
        title: S(s["title"]).slice(0, 200) || "Étape",
        status: ["todo", "running", "done", "failed", "blocked", "waiting"].includes(S(s["status"]))
          ? S(s["status"])
          : "todo",
      }));
    await ctx.onPlan(steps);
    return ok("Plan enregistré.");
  });

  // ---- Fichiers du projet
  if (enabled.has("files")) {
    if (!projectId) missing.push("Fichiers : aucun projet n'est associé à cette conversation.");
    else {
      available.push(
        "Fichiers du projet : list_files, read_file, search_files, write_file, delete_file (avec confirmation).",
      );
      defs.push(
        fn("list_files", "Liste les fichiers du projet (chemin, taille, type).", {
          prefix: { type: "string", description: "Filtre optionnel sur le début du chemin" },
        }),
      );
      defs.push(
        fn("read_file", "Lit un fichier texte du projet.", { path: { type: "string" } }, ["path"]),
      );
      defs.push(
        fn(
          "search_files",
          "Cherche un texte dans les fichiers texte du projet.",
          { query: { type: "string" } },
          ["query"],
        ),
      );
      defs.push(
        fn(
          "write_file",
          "Crée ou remplace un fichier texte du projet avec son contenu complet. L'ancienne version reste dans l'historique.",
          { path: { type: "string" }, content: { type: "string" } },
          ["path", "content"],
        ),
      );
      defs.push(
        fn(
          "delete_file",
          "Supprime définitivement un fichier du projet.",
          { path: { type: "string" } },
          ["path"],
        ),
      );
      handlers.set("list_files", async (a) => {
        let q = db
          .from("project_files")
          .select("path,size,mime,storage_path")
          .eq("project_id", projectId)
          .order("path")
          .limit(400);
        const prefix = S(a["prefix"]);
        if (prefix) q = q.like("path", `${prefix.replace(/[%_]/g, "")}%`);
        const { data, error } = await q;
        if (error) return fail(`Lecture impossible : ${error.message}`);
        if (!data.length) return ok("Aucun fichier.");
        return ok(
          data
            .map((f) => `${f.path}\t${f.size} o\t${f.mime}${f.storage_path ? "\t(binaire)" : ""}`)
            .join("\n"),
        );
      });
      handlers.set("read_file", async (a) => {
        const path = sanitizePath(S(a["path"]));
        if (!path) return fail("Chemin invalide.");
        const { data, error } = await db
          .from("project_files")
          .select("content,storage_path,mime,size,meta")
          .eq("project_id", projectId)
          .eq("path", path)
          .maybeSingle();
        if (error) return fail(`Lecture impossible : ${error.message}`);
        if (!data) return fail(`Fichier introuvable : ${path}`);
        if (data.content === null)
          return ok(
            `Fichier binaire (${data.mime}, ${data.size} octets). Métadonnées : ${JSON.stringify(data.meta)}. Son contenu n'est pas lisible en texte.`,
          );
        return ok(
          data.content.length > 60000
            ? `${data.content.slice(0, 60000)}\n… [fichier tronqué]`
            : data.content,
        );
      });
      handlers.set("search_files", async (a) => {
        const query = S(a["query"]).slice(0, 200);
        if (query.length < 2) return fail("Requête trop courte.");
        const { data, error } = await db
          .from("project_files")
          .select("path,content")
          .eq("project_id", projectId)
          .not("content", "is", null)
          .ilike("content", `%${query.replace(/[%_\\]/g, "\\$&")}%`)
          .limit(40);
        if (error) return fail(`Recherche impossible : ${error.message}`);
        const lines: string[] = [];
        const needle = query.toLowerCase();
        for (const f of data) {
          (f.content ?? "").split("\n").forEach((line: string, i: number) => {
            if (lines.length < 120 && line.toLowerCase().includes(needle))
              lines.push(`${f.path}:${i + 1}: ${line.trim().slice(0, 200)}`);
          });
        }
        return ok(lines.length ? lines.join("\n") : "Aucun résultat.");
      });
      handlers.set("write_file", async (a) => {
        const path = sanitizePath(S(a["path"]));
        const content = typeof a["content"] === "string" ? a["content"] : null;
        if (!path || content === null) return fail("Chemin ou contenu invalide.");
        if (content.length > 1_000_000)
          return fail("Fichier trop volumineux (1 Mo maximum par fichier texte).");
        const { error } = await db.from("project_files").upsert(
          {
            project_id: projectId,
            path,
            content,
            storage_path: null,
            size: new TextEncoder().encode(content).length,
            mime: guessMime(path, "text/plain"),
            updated_by: "agent",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "project_id,path" },
        );
        return error
          ? fail(`Écriture refusée : ${error.message}`)
          : ok(`Fichier enregistré : ${path} (${content.length} caractères).`);
      });
      handlers.set("delete_file", async (a) => {
        const path = sanitizePath(S(a["path"]));
        if (!path) return fail("Chemin invalide.");
        const { data, error } = await db
          .from("project_files")
          .delete()
          .eq("project_id", projectId)
          .eq("path", path)
          .select("storage_path");
        if (error) return fail(`Suppression refusée : ${error.message}`);
        if (!data.length) return fail(`Fichier introuvable : ${path}`);
        const sp = data[0]?.storage_path;
        if (sp) await db.storage.from("project-files").remove([sp]);
        return ok(`Fichier supprimé : ${path}`);
      });

      defs.push(
        fn(
          "deliver_zip",
          "Livraison finale : assemble tous les fichiers du projet (hors secrets et anciennes livraisons) dans une archive ZIP enregistrée dans livraisons/ et renvoie le lien de téléchargement. À appeler quand le travail est terminé et vérifié.",
          { name: { type: "string", description: "Nom du ZIP sans extension" } },
        ),
      );
      handlers.set("deliver_zip", async (a) => {
        const { data, error } = await db
          .from("project_files")
          .select("path,content,storage_path,size")
          .eq("project_id", projectId)
          .limit(2000);
        if (error) return fail(error.message);
        const out: Record<string, Uint8Array> = {};
        const skipped: string[] = [];
        let total = 0;
        for (const f of data) {
          if (f.path.startsWith("livraisons/") || isSecretPath(f.path)) continue;
          let bytes: Uint8Array | null = null;
          if (f.content !== null) bytes = new TextEncoder().encode(f.content);
          else if (f.storage_path && f.size <= 25 * 1024 * 1024) {
            const dl = await db.storage.from("project-files").download(f.storage_path);
            if (!dl.error) bytes = new Uint8Array(await dl.data.arrayBuffer());
          }
          if (!bytes || total + bytes.length > 60 * 1024 * 1024) {
            skipped.push(f.path);
            continue;
          }
          total += bytes.length;
          out[f.path] = bytes;
        }
        if (!Object.keys(out).length) return fail("Le projet ne contient aucun fichier à livrer.");
        const base = (
          S(a["name"])
            .replace(/[^\w.-]+/g, "-")
            .replace(/^-+|-+$/g, "") || "projet"
        ).slice(0, 60);
        const path = `livraisons/${base}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.zip`;
        const saved = await saveBinary(path, zipSync(out, { level: 6 }), "application/zip");
        if (saved.error) return fail(saved.error);
        return ok(
          `ZIP livré : ${path} (${Object.keys(out).length} fichier(s)${skipped.length ? `, ${skipped.length} ignoré(s) : ${skipped.slice(0, 5).join(", ")}` : ""}). Lien de téléchargement (1 h) : ${saved.url ?? "disponible dans les fichiers du projet"}`,
        );
      });
      confirmers.set("delete_file", (a) => `Suppression définitive du fichier ${S(a["path"])}.`);
    }
  }

  // ---- Génération d'images et de vidéos
  if (enabled.has("media")) {
    if (!projectId)
      missing.push(
        "Génération d'images/vidéos : aucun projet associé pour enregistrer les résultats.",
      );
    else {
      available.push(
        "Génération de médias : generate_media (image ou vidéo via un modèle de génération de vos fournisseurs compatibles OpenAI).",
      );
      defs.push(
        fn(
          "generate_media",
          "Génère une image (kind=image) ou une vidéo (kind=video). Le modèle est CHERCHÉ AUTOMATIQUEMENT parmi tous les modèles image/vidéo disponibles des fournisseurs de l'utilisateur (gratuits d'abord si le mode gratuit est actif), en essayant chacun jusqu'à réussite ; ne précise `model` que si l'utilisateur en impose un. N'attends pas qu'on te nomme un modèle : lance l'appel et l'enregistre dans medias/. Une vidéo peut être longue : si elle n'est pas prête, relance l'appel avec job_id.",
          {
            kind: { type: "string", enum: ["image", "video"] },
            prompt: { type: "string" },
            model: {
              type: "string",
              description:
                "Identifiant exact d'un modèle de génération (optionnel : choisi automatiquement)",
            },
            size: {
              type: "string",
              description: "Ex. 1024x1024 (image) ou 1280x720 / 720x1280 (vidéo)",
            },
            seconds: { type: "integer", description: "Durée vidéo en secondes" },
            save_as: { type: "string" },
            job_id: { type: "string", description: "Reprendre une vidéo déjà lancée" },
          },
          ["kind"],
        ),
      );
      handlers.set("generate_media", async (a) => {
        const kind = S(a["kind"]) === "video" ? "video" : "image";
        const cap = kind === "video" ? "video_gen" : "image_gen";
        const { data: st } = await db.from("user_settings").select("free_only").maybeSingle();
        const freeOnly = st?.free_only ?? true;
        const [{ data: models }, { data: conns }] = await Promise.all([
          db
            .from("provider_models")
            .select("id,model_id,connection_id,capabilities,is_free,available")
            .eq("available", true)
            .limit(6000),
          db
            .from("provider_connections")
            .select("id,provider,name,enabled,billing_mode,base_url")
            .eq("enabled", true),
        ]);
        const wanted = S(a["model"]);
        const cands = (models ?? [])
          .filter((m) => m.capabilities.includes(cap) && (!wanted || m.model_id === wanted))
          .flatMap((m) => {
            const c = (conns ?? []).find((x) => x.id === m.connection_id);
            if (!c) return [];
            const def = getProvider(c.provider);
            if (!def || def.kind !== "openai") return [];
            if (freeOnly && m.is_free !== true && c.billing_mode !== "free_tier") return [];
            return [{ m, c, base: (c.base_url || def.baseUrl).replace(/\/+$/, "") }];
          });
        cands.sort(
          (x, y) =>
            Number(y.m.is_free === true || y.c.billing_mode === "free_tier") -
            Number(x.m.is_free === true || x.c.billing_mode === "free_tier"),
        );
        if (!cands.length)
          return fail(
            `Aucun modèle de génération ${kind === "video" ? "vidéo" : "d'images"} utilisable. Il faut une connexion OpenAI ou compatible OpenAI dont la découverte a trouvé un modèle ${kind === "video" ? "vidéo" : "image"}${freeOnly ? ", et le mode « gratuit uniquement » est actif (désactivez-le dans les Paramètres pour un compte payant)" : ""}. Les connexions Anthropic, Gemini et Cloudflare ne sont pas prises en charge pour cet outil.`,
          );
        const errors: string[] = [];
        const blockedConnections = new Set<string>();
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        for (const { m, c, base } of cands) {
          if (blockedConnections.has(c.id)) continue;
          const key = (await getSecret(userId, "provider", c.id)) ?? "";
          if (!key) {
            errors.push(`${c.name} : clé introuvable.`);
            continue;
          }
          secrets.push(key);
          const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
          const opt = { timeoutMs: 100000, ...(ctx.signal ? { signal: ctx.signal } : {}) };
          try {
            if (kind === "image") {
              const res = await safeFetch(
                `${base}/images/generations`,
                {
                  method: "POST",
                  headers,
                  body: JSON.stringify({
                    model: m.model_id,
                    prompt: S(a["prompt"]).slice(0, 4000),
                    n: 1,
                    ...(S(a["size"]) ? { size: S(a["size"]) } : {}),
                  }),
                },
                opt,
              );
              const { text } = await readLimitedText(res, 40_000_000);
              if (!res.ok) {
                const failure = classifyFailure(res.status, text);
                errors.push(
                  `${m.model_id} (${c.name}) : HTTP ${res.status} ${redact(text.slice(0, 200), secrets)}`,
                );
                if (failure.scope === "connection") blockedConnections.add(c.id);
                continue;
              }
              const j = asObj(JSON.parse(text));
              const first = asObj((Array.isArray(j["data"]) ? j["data"] : [])[0]);
              let bytes: Uint8Array;
              if (S(first["b64_json"])) bytes = b64ToBytes(S(first["b64_json"]));
              else if (S(first["url"]))
                bytes = await readBytesLimited(
                  await safeFetch(S(first["url"]), {}, { timeoutMs: 60000 }),
                  25 * 1024 * 1024,
                );
              else {
                errors.push(`${m.model_id} : réponse sans image.`);
                continue;
              }
              const path =
                sanitizePath(S(a["save_as"]) || `medias/image-${stamp}.png`) ??
                `medias/image-${stamp}.png`;
              const saved = await saveBinary(path, bytes, guessMime(path, "image/png"));
              if (saved.error) return fail(saved.error);
              return {
                ok: true,
                output: `Image générée avec ${m.model_id} (${c.name}) et enregistrée : ${path} (${bytes.length} octets).`,
                ...(saved.url ? { imageUrl: saved.url } : {}),
              };
            }
            let id = S(a["job_id"]);
            if (!id) {
              const res = await safeFetch(
                `${base}/videos`,
                {
                  method: "POST",
                  headers,
                  body: JSON.stringify({
                    model: m.model_id,
                    prompt: S(a["prompt"]).slice(0, 4000),
                    ...(S(a["size"]) ? { size: S(a["size"]) } : {}),
                    ...(Number(a["seconds"]) ? { seconds: String(Number(a["seconds"])) } : {}),
                  }),
                },
                opt,
              );
              const { text } = await readLimitedText(res, 1_000_000);
              if (!res.ok) {
                const failure = classifyFailure(res.status, text);
                errors.push(
                  `${m.model_id} (${c.name}) : HTTP ${res.status} ${redact(text.slice(0, 200), secrets)}`,
                );
                if (failure.scope === "connection") blockedConnections.add(c.id);
                continue;
              }
              id = S(asObj(JSON.parse(text))["id"]);
              if (!id) {
                errors.push(`${m.model_id} : réponse sans identifiant de tâche.`);
                continue;
              }
            }
            const until = Date.now() + 90_000;
            let status = "queued";
            while (Date.now() < until) {
              const r = await safeFetch(
                `${base}/videos/${encodeURIComponent(id)}`,
                { headers },
                opt,
              );
              const j = asObj(JSON.parse((await readLimitedText(r, 1_000_000)).text));
              status = S(j["status"]);
              if (status === "completed") break;
              if (status === "failed")
                return fail(
                  `La génération vidéo a échoué : ${redact(JSON.stringify(j["error"] ?? "").slice(0, 300), secrets)}`,
                );
              await new Promise((res2) => setTimeout(res2, 5000));
            }
            if (status !== "completed")
              return ok(
                `Vidéo en cours de génération (état : ${status}). Rappelle generate_media avec kind=video et job_id=${id} dans une minute.`,
              );
            const content = await safeFetch(
              `${base}/videos/${encodeURIComponent(id)}/content`,
              { headers },
              { timeoutMs: 100000 },
            );
            if (!content.ok)
              return fail(`Téléchargement de la vidéo impossible : HTTP ${content.status}`);
            const bytes = await readBytesLimited(content, 25 * 1024 * 1024);
            const path =
              sanitizePath(S(a["save_as"]) || `medias/video-${stamp}.mp4`) ??
              `medias/video-${stamp}.mp4`;
            const saved = await saveBinary(path, bytes, "video/mp4");
            return saved.error
              ? fail(saved.error)
              : ok(
                  `Vidéo générée avec ${m.model_id} (${c.name}) et enregistrée : ${path} (${bytes.length} octets).`,
                );
          } catch (e) {
            const message = e instanceof Error ? e.message : "erreur inconnue";
            const status = Number(message.match(/HTTP\s+(\d{3})/i)?.[1] ?? 0);
            if (status && classifyFailure(status, message).scope === "connection")
              blockedConnections.add(c.id);
            errors.push(`${m.model_id} (${c.name}) : ${redact(message, secrets).slice(0, 200)}`);
          }
        }
        return fail(`Génération impossible :\n${errors.join("\n")}`);
      });
    }
  }

  // ---- Gestion du studio (Assistant MS)
  if (enabled.has("studio")) {
    const st = buildStudioTools({ db, userId, agentId: ctx.agent.id }, { fn, ok, fail });
    defs.push(...st.defs);
    st.handlers.forEach((h, k) => handlers.set(k, h));
    st.confirmers.forEach((c, k) => confirmers.set(k, c));
    available.push(...st.available);
  }

  // ---- Lecture web
  if (enabled.has("web_fetch")) {
    available.push("Lecture web : web_fetch (HTTPS public, lecture seule).");
    defs.push(
      fn(
        "web_fetch",
        "Récupère le texte d'une page ou d'une API publique en HTTPS (GET uniquement).",
        { url: { type: "string" } },
        ["url"],
      ),
    );
    handlers.set("web_fetch", async (a) => {
      const res = await safeFetch(
        S(a["url"]),
        {
          headers: {
            accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.5",
            "user-agent": "MS-Agent-Studio/1.0",
          },
        },
        { timeoutMs: 20000, ...(ctx.signal ? { signal: ctx.signal } : {}) },
      );
      const { text, truncated } = await readLimitedText(res, 400_000);
      const type = res.headers.get("content-type") ?? "";
      const body = type.includes("html")
        ? text
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/&nbsp;/g, " ")
            .replace(/\s+/g, " ")
            .trim()
        : text;
      const out = `HTTP ${res.status} (${type || "type inconnu"})${truncated ? " [tronqué]" : ""}\n${body.slice(0, 20000)}`;
      return res.ok ? ok(out) : fail(out);
    });
  }

  // ---- Mémoire
  if (ctx.agent.memory_enabled) {
    defs.push(
      fn(
        "save_memory",
        "Ajoute une note durable à la mémoire de projet de l'agent (décisions, préférences, conventions). Jamais de secret.",
        { note: { type: "string" } },
        ["note"],
      ),
    );
    handlers.set("save_memory", async (a) => {
      const note = S(a["note"]).trim().slice(0, 1000);
      if (!note) return fail("Note vide.");
      const { data } = await db
        .from("agents")
        .select("memory")
        .eq("id", ctx.agent.id)
        .maybeSingle();
      const memory = `${data?.memory ?? ""}\n- ${note}`.trim().slice(-8000);
      const { error } = await db.from("agents").update({ memory }).eq("id", ctx.agent.id);
      return error ? fail(error.message) : ok("Note mémorisée.");
    });
  }

  // ---- Environnement d'exécution
  const wantsTerminal = enabled.has("terminal");
  const wantsBrowser = enabled.has("browser");
  if ((wantsTerminal || wantsBrowser) && !ctx.runner) {
    missing.push(
      "Terminal, rendu vidéo/audio (FFmpeg) et navigateur : aucun environnement d'exécution distant n'est connecté à cet agent. Sans lui, tu ne peux ni exécuter de code, ni produire de MP4, ni prendre de capture.",
    );
  }
  if (ctx.runner && (wantsTerminal || wantsBrowser)) {
    const r = ctx.runner;
    const ws = workspaceId(userId, projectId ?? ctx.agent.id);
    if (wantsTerminal) {
      available.push(
        `Terminal distant isolé : terminal_exec, terminal_job, runner_push_files, runner_pull_file.${r.caps.ffmpeg ? " FFmpeg est installé (montage, encodage, export MP4)." : " FFmpeg n'est PAS installé : pas de rendu vidéo."}${r.caps.node ? ` Node ${r.caps.node}.` : ""}${r.caps.python ? ` Python ${r.caps.python}.` : ""}`,
      );
      if (!r.caps.ffmpeg)
        missing.push(
          "Rendu et montage vidéo/audio : FFmpeg absent de l'environnement d'exécution.",
        );
      defs.push(
        fn(
          "terminal_exec",
          "Exécute une commande shell dans l'espace de travail isolé du projet. Renvoie le code de sortie, la sortie standard et les erreurs. Utilise background=true pour une tâche longue.",
          {
            command: { type: "string" },
            timeout_seconds: { type: "integer", description: "1 à 120, défaut 60" },
            background: { type: "boolean" },
          },
          ["command"],
        ),
      );
      defs.push(
        fn(
          "terminal_job",
          "Consulte ou arrête une tâche lancée en arrière-plan.",
          { job_id: { type: "string" }, action: { type: "string", enum: ["status", "stop"] } },
          ["job_id", "action"],
        ),
      );
      defs.push(
        fn(
          "runner_push_files",
          "Copie les fichiers du projet (texte et médias) dans l'espace de travail du terminal. À faire avant de construire, tester ou monter.",
          {},
        ),
      );
      defs.push(
        fn(
          "runner_pull_file",
          "Rapatrie dans le projet un fichier produit dans le terminal (build, MP4, audio, image).",
          {
            path: { type: "string" },
            save_as: {
              type: "string",
              description: "Chemin dans le projet (défaut : même chemin)",
            },
          },
          ["path"],
        ),
      );
      handlers.set("terminal_exec", async (a) => {
        const command = S(a["command"]);
        if (!command.trim() || command.length > 8000) return fail("Commande vide ou trop longue.");
        const t = Math.min(120, Math.max(1, Number(a["timeout_seconds"]) || 60));
        const res = await runnerCall<J>(
          r.target,
          "/v1/exec",
          { workspace: ws, command, timeoutMs: t * 1000, background: a["background"] === true },
          (t + 15) * 1000,
        );
        if (typeof res["jobId"] === "string")
          return ok(`Tâche lancée en arrière-plan : job_id=${res["jobId"]}`);
        const out = redact(
          `code de sortie : ${String(res["exitCode"])}${res["timedOut"] ? " (délai dépassé, processus arrêté)" : ""}\n--- sortie ---\n${S(res["stdout"])}\n--- erreurs ---\n${S(res["stderr"])}`,
          secrets,
        );
        return res["exitCode"] === 0 ? ok(out) : fail(out);
      });
      confirmers.set("terminal_exec", (a) => riskyCommandReason(S(a["command"])));
      handlers.set("terminal_job", async (a) => {
        const id = S(a["job_id"]).replace(/[^a-zA-Z0-9_-]/g, "");
        const res =
          a["action"] === "stop"
            ? await runnerCall<J>(r.target, `/v1/jobs/${id}/stop`, { workspace: ws })
            : await runnerCall<J>(r.target, `/v1/jobs/${id}?workspace=${ws}`);
        return ok(
          redact(
            `état : ${S(res["status"])} · code : ${String(res["exitCode"] ?? "—")}\n--- sortie ---\n${S(res["stdout"])}\n--- erreurs ---\n${S(res["stderr"])}`,
            secrets,
          ),
        );
      });
      handlers.set("runner_push_files", async () => {
        if (!projectId) return fail("Aucun projet associé.");
        const { data, error } = await db
          .from("project_files")
          .select("path,content,storage_path,size")
          .eq("project_id", projectId)
          .limit(800);
        if (error) return fail(error.message);
        let sent = 0;
        let skipped = 0;
        let batch: { path: string; content: string; encoding: string }[] = [];
        let bytes = 0;
        const flush = async () => {
          if (!batch.length) return;
          await runnerCall(r.target, "/v1/files/put", { workspace: ws, files: batch });
          sent += batch.length;
          batch = [];
          bytes = 0;
        };
        for (const f of data) {
          if (f.content !== null) {
            batch.push({ path: f.path, content: f.content, encoding: "utf8" });
            bytes += f.content.length;
          } else if (f.storage_path && f.size <= 20 * 1024 * 1024) {
            const dl = await db.storage.from("project-files").download(f.storage_path);
            if (dl.error) {
              skipped++;
              continue;
            }
            const buf = new Uint8Array(await dl.data.arrayBuffer());
            let bin = "";
            for (let i = 0; i < buf.length; i += 0x8000)
              bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
            await flush();
            await runnerCall(r.target, "/v1/files/put", {
              workspace: ws,
              files: [{ path: f.path, content: btoa(bin), encoding: "base64" }],
            });
            sent++;
          } else skipped++;
          if (bytes > 3_000_000 || batch.length >= 100) await flush();
        }
        await flush();
        return ok(
          `${sent} fichier(s) copié(s) dans le terminal${skipped ? `, ${skipped} ignoré(s) (trop volumineux ou illisibles)` : ""}.`,
        );
      });
      handlers.set("runner_pull_file", async (a) => {
        if (!projectId) return fail("Aucun projet associé.");
        const src = S(a["path"]);
        const dest = sanitizePath(S(a["save_as"]) || src);
        if (!dest) return fail("Chemin de destination invalide.");
        const res = await runnerCall<J>(r.target, "/v1/files/get", { workspace: ws, path: src });
        const b64 = S(res["contentBase64"]);
        const bin = atob(b64);
        if (bin.length > 25 * 1024 * 1024)
          return fail("Fichier trop volumineux pour être rapatrié (25 Mo maximum).");
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const mime = guessMime(dest);
        if (isProbablyText(dest, bytes) && bytes.length <= 1_000_000) {
          const { error } = await db.from("project_files").upsert(
            {
              project_id: projectId,
              path: dest,
              content: new TextDecoder().decode(bytes),
              storage_path: null,
              size: bytes.length,
              mime: guessMime(dest, "text/plain"),
              updated_by: "agent",
              updated_at: new Date().toISOString(),
            },
            { onConflict: "project_id,path" },
          );
          return error
            ? fail(error.message)
            : ok(`Fichier texte rapatrié : ${dest} (${bytes.length} octets).`);
        }
        const storagePath = `${userId}/${projectId}/${dest}`;
        const up = await db.storage
          .from("project-files")
          .upload(storagePath, bytes, { contentType: mime, upsert: true });
        if (up.error) return fail(`Stockage refusé : ${up.error.message}`);
        const { error } = await db.from("project_files").upsert(
          {
            project_id: projectId,
            path: dest,
            content: null,
            storage_path: storagePath,
            size: bytes.length,
            mime,
            updated_by: "agent",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "project_id,path" },
        );
        return error
          ? fail(error.message)
          : ok(
              `Fichier rapatrié dans le projet : ${dest} (${mime}, ${bytes.length} octets). L'utilisateur peut le prévisualiser et le télécharger.`,
            );
      });
    }
    if (wantsBrowser) {
      if (!r.caps.browser)
        missing.push(
          "Navigateur et captures : aucun navigateur n'est installé dans l'environnement d'exécution.",
        );
      else {
        available.push(
          "Navigateur distant : browser_screenshot (capture d'une page ; la capture est enregistrée dans le projet).",
        );
        defs.push(
          fn(
            "browser_screenshot",
            "Ouvre une URL dans le navigateur isolé de l'environnement d'exécution et enregistre une capture PNG dans le projet (dossier captures/). Accepte aussi http://localhost:PORT pour un aperçu lancé dans le terminal.",
            {
              url: { type: "string" },
              width: { type: "integer" },
              height: { type: "integer" },
            },
            ["url"],
          ),
        );
        handlers.set("browser_screenshot", async (a) => {
          if (!projectId) return fail("Aucun projet associé pour enregistrer la capture.");
          const res = await runnerCall<J>(r.target, "/v1/browser/screenshot", {
            workspace: ws,
            url: S(a["url"]),
            width: Number(a["width"]) || 1280,
            height: Number(a["height"]) || 800,
          });
          const bin = atob(S(res["pngBase64"]));
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const path = `captures/capture-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
          const storagePath = `${userId}/${projectId}/${path}`;
          const up = await db.storage
            .from("project-files")
            .upload(storagePath, bytes, { contentType: "image/png", upsert: true });
          if (up.error) return fail(`Stockage refusé : ${up.error.message}`);
          await db.from("project_files").upsert(
            {
              project_id: projectId,
              path,
              content: null,
              storage_path: storagePath,
              size: bytes.length,
              mime: "image/png",
              updated_by: "agent",
              updated_at: new Date().toISOString(),
            },
            { onConflict: "project_id,path" },
          );
          const signed = await db.storage.from("project-files").createSignedUrl(storagePath, 900);
          const console_ = S(res["console"]);
          return {
            ok: true,
            output: `Capture enregistrée : ${path} (${bytes.length} octets).${console_ ? `\nErreurs de console :\n${console_.slice(0, 3000)}` : ""}`,
            ...(signed.data?.signedUrl ? { imageUrl: signed.data.signedUrl } : {}),
          };
        });
        confirmers.set("browser_screenshot", (a) =>
          /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(S(a["url"]))
            ? null
            : confirmSensitive && perms["allow_public_browsing"] !== true
              ? `Ouverture d'un site externe dans le navigateur : ${S(a["url"]).slice(0, 200)}`
              : null,
        );
        if (r.caps.interact) {
          available.push(
            "Navigation interactive (comme un humain) : browser_act (ouvrir, cliquer, écrire, défiler, lire le texte, capturer).",
          );
          defs.push(
            fn(
              "browser_act",
              "Pilote le navigateur isolé par une suite d'étapes. Actions : goto{url}, click{selector}, click_text{text}, type{selector,text}, press{key}, scroll{dy}, wait{ms}, wait_for{selector}, text, screenshot{full}. Renvoie le journal des étapes, le texte de la page, les erreurs de console et enregistre une capture.",
              {
                steps: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      action: { type: "string" },
                      url: { type: "string" },
                      selector: { type: "string" },
                      text: { type: "string" },
                      key: { type: "string" },
                      dy: { type: "integer" },
                      ms: { type: "integer" },
                      full: { type: "boolean" },
                    },
                    required: ["action"],
                  },
                },
                width: { type: "integer" },
                height: { type: "integer" },
              },
              ["steps"],
            ),
          );
          handlers.set("browser_act", async (a) => {
            if (!projectId) return fail("Aucun projet associé pour enregistrer la capture.");
            const res = await runnerCall<J>(
              r.target,
              "/v1/browser/run",
              {
                workspace: ws,
                steps: Array.isArray(a["steps"]) ? a["steps"] : [],
                width: Number(a["width"]) || 1280,
                height: Number(a["height"]) || 800,
              },
              130000,
            );
            const path = `captures/page-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
            const saved = await saveBinary(path, b64ToBytes(S(res["pngBase64"])), "image/png");
            const consoleTxt = S(res["console"]);
            return {
              ok: !/✗/.test(S(res["log"])),
              output: redact(
                `Journal :\n${S(res["log"])}\n\nTexte de la page :\n${S(res["text"]).slice(0, 6000)}${consoleTxt ? `\n\nConsole :\n${consoleTxt.slice(0, 2000)}` : ""}\n\nCapture : ${path}`,
                secrets,
              ),
              ...(saved.url ? { imageUrl: saved.url } : {}),
            };
          });
          confirmers.set("browser_act", (a) => {
            const external = (Array.isArray(a["steps"]) ? a["steps"] : [])
              .filter(isObj)
              .find(
                (x) =>
                  S(x["action"]) === "goto" &&
                  !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(S(x["url"])),
              );
            return external && confirmSensitive && perms["allow_public_browsing"] !== true
              ? `Navigation interactive sur un site externe : ${S(external["url"]).slice(0, 200)}`
              : null;
          });
        } else
          missing.push(
            "Navigation interactive (clics, saisie) : le runner n'a pas playwright-core. Reconstruisez l'image du runner (docker compose up -d --build).",
          );
      }
    }
  }

  // ---- MS CONNECTOR HUB
  for (const c of ctx.connectors) {
    const def = connectorDef(c.row);
    if (c.row.type === "mcp") {
      try {
        const target = mcpTarget(c);
        const tools = await mcpListTools(target);
        const confirmAll = asObj(c.row.limits)["confirm_all"] === true;
        for (const t of tools.slice(0, 40)) {
          const name = toolNameFor("m", c.row.id, t.name);
          labels.set(name, `${c.row.name} · ${t.name}`);
          defs.push({
            type: "function",
            function: {
              name,
              description: `[Connecteur MCP ${c.row.name}] ${t.description}`.slice(0, 1000),
              parameters: t.inputSchema,
            },
          });
          handlers.set(name, async (a) => {
            const r = await mcpCallTool(target, t.name, a);
            return { ok: r.ok, output: redact(r.output, secrets) };
          });
          if (confirmAll)
            confirmers.set(
              name,
              () => `Le connecteur ${c.row.name} exige une confirmation pour chaque action.`,
            );
        }
        available.push(`Connecteur MCP « ${c.row.name} » : ${tools.length} outil(s).`);
      } catch (e) {
        notices.push(
          `Connecteur MCP « ${c.row.name} » indisponible : ${e instanceof Error ? redact(e.message, secrets) : "erreur"}`,
        );
        missing.push(`Connecteur MCP « ${c.row.name} » : injoignable pour cette exécution.`);
      }
      continue;
    }
    for (const act of c.actions) {
      const name = toolNameFor("c", c.row.id, act.name);
      labels.set(name, `${c.row.name} · ${act.name}`);
      const schema = asObj(act.params_schema);
      defs.push({
        type: "function",
        function: {
          name,
          description:
            `[Connecteur ${c.row.name}] ${act.description || act.name} (${act.method} ${act.path})${act.output_note ? ` Sortie : ${act.output_note}` : ""}${act.error_note ? ` Erreurs : ${act.error_note}` : ""}`.slice(
              0,
              1000,
            ),
          parameters: {
            type: "object",
            properties: asObj(schema["properties"]),
            required: Array.isArray(schema["required"]) ? schema["required"] : [],
          },
        },
      });
      handlers.set(name, async (a) => {
        try {
          const req = buildActionRequest(
            def,
            { name: act.name, method: act.method, path: act.path, params_schema: schema },
            a,
            c.secret,
          );
          const res = await safeFetch(req.url, req.init, {
            allowedHosts: req.allowedHosts,
            timeoutMs: 30000,
            ...(ctx.signal ? { signal: ctx.signal } : {}),
          });
          const { text, truncated } = await readLimitedText(res, 200_000);
          const out = redact(
            `HTTP ${res.status}${truncated ? " [tronqué]" : ""}\n${text.slice(0, 8000)}`,
            secrets,
          );
          return res.ok ? ok(out) : fail(out);
        } catch (e) {
          if (e instanceof ActionError) return fail(e.message);
          throw e;
        }
      });
      const mutating = act.method.toUpperCase() !== "GET";
      if (act.requires_confirmation || (mutating && confirmSensitive)) {
        confirmers.set(name, () =>
          act.requires_confirmation
            ? `L'action « ${act.name} » du connecteur ${c.row.name} exige votre accord.`
            : `Action d'écriture externe (${act.method}) via le connecteur ${c.row.name}.`,
        );
      }
    }
    if (c.actions.length)
      available.push(`Connecteur « ${c.row.name} » : ${c.actions.map((x) => x.name).join(", ")}.`);
  }

  return {
    defs,
    available,
    missing,
    notices,
    label: (name) => labels.get(name) ?? name,
    needsConfirmation: (call) => {
      const c = confirmers.get(call.function.name);
      if (!c) return null;
      try {
        return c(parseArgs(call));
      } catch {
        return null;
      }
    },
    exec: async (call) => {
      const h = handlers.get(call.function.name);
      if (!h) return fail(`Outil inconnu ou non autorisé pour cet agent : ${call.function.name}`);
      const out = await h(parseArgs(call));
      return { ...out, output: redact(out.output, secrets) };
    },
  };
}

export type { Json };
