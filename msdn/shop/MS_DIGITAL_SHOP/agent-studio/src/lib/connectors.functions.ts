import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireCloudflareAuth } from "@/integrations/cloudflare/auth-middleware";
import { assertSafeUrl, readLimitedText, safeFetch, UnsafeUrlError } from "./core/ssrf";
import { ActionError, buildActionRequest, connectorHosts } from "./core/connector-http";
import { mcpListTools } from "./core/mcp";
import { keyHint, redact } from "./core/crypto.server";
import { RunnerError, runnerCall } from "./core/runner-client";
import { deleteSecret, getSecret, putSecret } from "./vault.server";

type J = Record<string, unknown>;
const asObj = (v: unknown): J =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as J) : {};

export const saveConnectorSecret = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .inputValidator((d) =>
    z
      .object({ connectorId: z.string().uuid(), secret: z.string().trim().min(1).max(8000) })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: row } = await context.db
      .from("connectors")
      .select("id")
      .eq("id", data.connectorId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!row) return { ok: false as const, error: "Connecteur introuvable." };
    await putSecret(context.userId, "connector", row.id, data.secret);
    await context.db
      .from("connectors")
      .update({ key_hint: keyHint(data.secret) })
      .eq("id", row.id);
    return { ok: true as const };
  });

export const deleteConnector = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: gone, error } = await context.db
      .from("connectors")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .select("id");
    if (error || !gone.length) return { ok: false as const, error: "Connecteur introuvable." };
    await deleteSecret(context.userId, "connector", data.id);
    return { ok: true as const };
  });

/** Test réel d'un connecteur : liste des outils MCP, ou exécution d'une action choisie par son propriétaire. */
export const testConnector = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .inputValidator((d) =>
    z
      .object({
        connectorId: z.string().uuid(),
        actionId: z.string().uuid().optional(),
        args: z.record(z.string(), z.unknown()).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { db, userId } = context;
    const { data: c } = await db
      .from("connectors")
      .select("*")
      .eq("id", data.connectorId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!c) return { ok: false as const, detail: "Connecteur introuvable." };
    const secret = c.auth_type === "none" ? null : await getSecret(userId, "connector", c.id);
    const def = {
      base_url: c.base_url,
      auth_type: c.auth_type,
      auth_config: asObj(c.auth_config),
      allowed_domains: c.allowed_domains,
    };
    const now = new Date().toISOString();
    const record = async (ok: boolean, detail: string) => {
      const clean = redact(detail, [secret]).slice(0, 2000);
      await db
        .from("connectors")
        .update({
          last_test_at: now,
          last_test_status: ok ? "ok" : "error",
          last_error: ok ? null : clean.slice(0, 500),
        })
        .eq("id", c.id);
      return { ok, detail: clean };
    };
    try {
      assertSafeUrl(c.base_url);
      if (c.auth_type !== "none" && !secret)
        return await record(false, "Aucun secret enregistré pour ce connecteur.");
      if (c.type === "mcp") {
        const headers: Record<string, string> = {};
        if (c.auth_type === "bearer" && secret) headers["authorization"] = `Bearer ${secret}`;
        if (
          c.auth_type === "header" &&
          secret &&
          typeof def.auth_config["header_name"] === "string"
        )
          headers[def.auth_config["header_name"].toLowerCase()] = secret;
        const tools = await mcpListTools({
          url: c.base_url,
          headers,
          allowedHosts: connectorHosts(def),
        });
        return await record(
          true,
          `Serveur MCP joignable : ${tools.length} outil(s).\n${tools
            .slice(0, 30)
            .map((t) => `• ${t.name} — ${t.description.slice(0, 120)}`)
            .join("\n")}`,
        );
      }
      if (!data.actionId) {
        const res = await safeFetch(
          c.base_url,
          { method: "GET", headers: { accept: "*/*" } },
          { allowedHosts: connectorHosts(def), timeoutMs: 15000 },
        );
        await res.body?.cancel();
        return await record(
          res.status < 500,
          `Adresse joignable (HTTP ${res.status}). Testez une action pour vérifier l'authentification.`,
        );
      }
      const { data: a } = await db
        .from("connector_actions")
        .select("*")
        .eq("id", data.actionId)
        .eq("connector_id", c.id)
        .maybeSingle();
      if (!a) return await record(false, "Action introuvable.");
      const req = buildActionRequest(
        def,
        { name: a.name, method: a.method, path: a.path, params_schema: asObj(a.params_schema) },
        data.args ?? {},
        secret,
      );
      const res = await safeFetch(req.url, req.init, {
        allowedHosts: req.allowedHosts,
        timeoutMs: 30000,
      });
      const { text } = await readLimitedText(res, 100_000);
      return await record(res.ok, `HTTP ${res.status}\n${text.slice(0, 1500)}`);
    } catch (e) {
      const msg =
        e instanceof ActionError || e instanceof UnsafeUrlError || e instanceof Error
          ? e.message
          : "Erreur inconnue.";
      return await record(false, msg);
    }
  });

// ---- Environnements d'exécution (terminal, FFmpeg, navigateur distants)
export const saveRunner = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .inputValidator((d) =>
    z
      .object({
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(80),
        baseUrl: z.string().trim().min(8).max(300),
        token: z.string().trim().min(16).max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    let baseUrl: string;
    try {
      baseUrl = assertSafeUrl(data.baseUrl).toString().replace(/\/+$/, "");
    } catch (e) {
      return {
        ok: false as const,
        error: e instanceof UnsafeUrlError ? e.message : "Adresse invalide.",
      };
    }
    let id = data.id;
    if (id) {
      const { data: up } = await context.db
        .from("runners")
        .update({ name: data.name, base_url: baseUrl })
        .eq("id", id)
        .select("id");
      if (!up?.length) return { ok: false as const, error: "Environnement introuvable." };
    } else {
      if (!data.token) return { ok: false as const, error: "Le jeton d'accès est obligatoire." };
      const { data: created, error } = await context.db
        .from("runners")
        .insert({ name: data.name, base_url: baseUrl })
        .select("id")
        .single();
      if (error || !created) return { ok: false as const, error: "Création impossible." };
      id = created.id;
    }
    if (data.token) {
      await putSecret(context.userId, "runner", id as string, data.token);
      await context.db
        .from("runners")
        .update({ key_hint: keyHint(data.token) })
        .eq("id", id);
    }
    return { ok: true as const, id };
  });

export const deleteRunner = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: gone } = await context.db.from("runners").delete().eq("id", data.id).select("id");
    if (!gone?.length) return { ok: false as const, error: "Environnement introuvable." };
    await deleteSecret(context.userId, "runner", data.id);
    return { ok: true as const };
  });

export const testRunner = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: r } = await context.db
      .from("runners")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (!r) return { ok: false as const, error: "Environnement introuvable." };
    const token = await getSecret(context.userId, "runner", r.id);
    const now = new Date().toISOString();
    try {
      if (!token) throw new Error("Aucun jeton enregistré.");
      const health = await runnerCall<{
        ok?: boolean;
        capabilities?: Record<string, string | boolean | null>;
      }>({ baseUrl: r.base_url, token }, "/health", undefined, 15000);
      const caps = health.capabilities ?? {};
      await context.db
        .from("runners")
        .update({ capabilities: caps, last_test_at: now, last_test_status: "ok", last_error: null })
        .eq("id", r.id);
      return { ok: true as const, capabilities: caps };
    } catch (e) {
      const msg = redact(
        e instanceof RunnerError || e instanceof Error ? e.message : "Erreur inconnue.",
        [token],
      ).slice(0, 400);
      await context.db
        .from("runners")
        .update({ last_test_at: now, last_test_status: "error", last_error: msg })
        .eq("id", r.id);
      return { ok: false as const, error: msg };
    }
  });
