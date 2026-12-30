import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireCloudflareAuth } from "@/integrations/cloudflare/auth-middleware";
import { getProvider } from "./core/providers";
import { assertSafeUrl, UnsafeUrlError } from "./core/ssrf";
import { discoverModels, DiscoveryError } from "./core/discovery";
import { keyHint, redact } from "./core/crypto.server";
import { deleteSecret, getSecret, putSecret } from "./vault.server";

const saveSchema = z.object({
  id: z.string().uuid().optional(),
  provider: z.string().min(1).max(40),
  name: z.string().trim().min(1).max(80),
  baseUrl: z.string().trim().max(300).optional(),
  accountId: z.string().trim().max(64).optional(),
  billingMode: z.enum(["unknown", "free_tier", "paid"]),
  apiKey: z.string().trim().min(4).max(4000).optional(),
});

export const saveConnection = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .inputValidator((d) => saveSchema.parse(d))
  .handler(async ({ data, context }) => {
    const def = getProvider(data.provider);
    if (!def) return { ok: false as const, error: "Fournisseur inconnu." };
    let baseUrl: string | null = null;
    if (data.baseUrl) {
      try {
        baseUrl = assertSafeUrl(data.baseUrl).toString().replace(/\/+$/, "");
      } catch (e) {
        return {
          ok: false as const,
          error: e instanceof UnsafeUrlError ? e.message : "Adresse invalide.",
        };
      }
    }
    if (def.needsBaseUrl && !baseUrl)
      return {
        ok: false as const,
        error: "L'adresse de l'API est obligatoire pour un fournisseur personnalisé.",
      };
    if (def.needsAccountId && !/^[a-f0-9]{32}$/i.test(data.accountId ?? ""))
      return {
        ok: false as const,
        error: "Identifiant de compte Cloudflare invalide (32 caractères hexadécimaux).",
      };
    const row = {
      provider: data.provider,
      name: data.name,
      base_url: baseUrl,
      extra: data.accountId ? { accountId: data.accountId } : {},
      billing_mode: data.billingMode,
    };
    let id = data.id;
    if (id) {
      const { data: updated, error } = await context.db
        .from("provider_connections")
        .update(row)
        .eq("id", id)
        .select("id");
      if (error || !updated.length) return { ok: false as const, error: "Connexion introuvable." };
    } else {
      if (!data.apiKey && data.provider !== "custom")
        return { ok: false as const, error: "La clé API est obligatoire." };
      const { data: created, error } = await context.db
        .from("provider_connections")
        .insert(row)
        .select("id")
        .single();
      if (error || !created) return { ok: false as const, error: "Création impossible." };
      id = created.id;
    }
    if (data.apiKey) {
      await putSecret(context.userId, "provider", id as string, data.apiKey);
      await context.db
        .from("provider_connections")
        .update({ key_hint: keyHint(data.apiKey) })
        .eq("id", id);
    }
    return { ok: true as const, id };
  });

export const deleteConnection = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, userId } = context;

    // Capture les modèles associés avant suppression afin de nettoyer aussi les anciens
    // enregistrements orphelins si une ancienne base n'appliquait pas les cascades D1.
    const { data: models, error: modelsError } = await db
      .from("provider_models")
      .select("id")
      .eq("connection_id", data.id);
    if (modelsError)
      return { ok: false as const, error: `Impossible de lire les modèles liés : ${modelsError.message}` };
    const modelIds = new Set((models ?? []).map((m) => String(m.id)));

    const { data: gone, error } = await db
      .from("provider_connections")
      .delete()
      .eq("id", data.id)
      .select("id");
    if (error) return { ok: false as const, error: `Suppression impossible : ${error.message}` };
    if (!gone?.length)
      return {
        ok: false as const,
        error: "Cette connexion n'existe déjà plus dans votre compte. Actualisez la liste ; les modèles orphelins seront nettoyés.",
      };

    // La connexion n'existe plus : supprimer immédiatement le secret, même si le nettoyage
    // d'un ancien modèle ou d'un agent échoue ensuite.
    await deleteSecret(userId, "provider", data.id);

    const { error: cleanupError } = await db
      .from("provider_models")
      .delete()
      .eq("connection_id", data.id);
    if (cleanupError)
      return {
        ok: false as const,
        error: `Connexion supprimée, mais le nettoyage de ses anciens modèles a échoué : ${cleanupError.message}`,
      };

    if (modelIds.size) {
      const { data: agents, error: agentsError } = await db
        .from("agents")
        .select("id,primary_model_id,fallback_model_ids");
      if (agentsError)
        return {
          ok: false as const,
          error: `Connexion supprimée, mais les agents n'ont pas pu être actualisés : ${agentsError.message}`,
        };
      for (const agent of agents ?? []) {
        const fallbacks = Array.isArray(agent.fallback_model_ids)
          ? agent.fallback_model_ids.map(String)
          : [];
        const cleaned = fallbacks.filter((id: string) => !modelIds.has(id));
        const patch: Record<string, unknown> = {};
        if (agent.primary_model_id && modelIds.has(String(agent.primary_model_id)))
          patch['primary_model_id'] = null;
        if (cleaned.length !== fallbacks.length) patch['fallback_model_ids'] = cleaned;
        if (Object.keys(patch).length) {
          const { error: agentError } = await db.from("agents").update(patch).eq("id", agent.id);
          if (agentError)
            return {
              ok: false as const,
              error: `Connexion supprimée, mais un agent n'a pas pu être nettoyé : ${agentError.message}`,
            };
        }
      }
    }
    return { ok: true as const };
  });

/** Teste la clé auprès du fournisseur et enregistre les modèles réellement accessibles. */
export const testConnection = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, userId } = context;
    const { data: conn, error: lookupError } = await db
      .from("provider_connections")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (lookupError)
      return { ok: false as const, error: `Lecture de la connexion impossible : ${lookupError.message}` };
    if (!conn) {
      // Un ancien cache client peut encore afficher une connexion supprimée.
      await db.from("provider_models").delete().eq("connection_id", data.id);
      return {
        ok: false as const,
        error: "Cette connexion a été supprimée ou n'appartient plus à ce compte. La liste va être actualisée ; ajoutez-la de nouveau si nécessaire.",
      };
    }
    const key = (await getSecret(userId, "provider", conn.id)) ?? "";
    const started = new Date().toISOString();
    if (!key.trim()) {
      const message = "Aucune clé chiffrée n'est enregistrée pour cette connexion. Modifiez-la et saisissez de nouveau sa clé API.";
      await db
        .from("provider_connections")
        .update({ last_test_at: started, last_test_status: "error", last_error: message })
        .eq("id", conn.id);
      return { ok: false as const, error: message };
    }
    try {
      const models = await discoverModels(
        {
          provider: conn.provider,
          baseUrl: conn.base_url,
          extra: (conn.extra ?? {}) as Record<string, unknown>,
        },
        key,
      );
      for (let i = 0; i < models.length; i += 400) {
        const chunk = models.slice(i, i + 400).map((m) => ({
          ...m,
          connection_id: conn.id,
          available: true,
          last_checked_at: started,
          last_error: null,
        }));
        const { error } = await db
          .from("provider_models")
          .upsert(chunk, { onConflict: "connection_id,model_id" });
        if (error) throw new Error(`Enregistrement des modèles impossible : ${error.message}`);
      }
      await db
        .from("provider_models")
        .update({ available: false, last_error: "Absent de la dernière liste du fournisseur." })
        .eq("connection_id", conn.id)
        .lt("last_checked_at", started);
      await db
        .from("provider_connections")
        .update({ last_test_at: started, last_test_status: "ok", last_error: null })
        .eq("id", conn.id);
      // Les modèles de conversation rejoignent d'office le catalogue de secours automatique du membre.
      return {
        ok: true as const,
        count: models.length,
        chatCount: models.filter((m) => m.capabilities.includes("text")).length,
      };
    } catch (e) {
      const rawMessage =
        e instanceof DiscoveryError || e instanceof UnsafeUrlError || e instanceof Error
          ? e.message
          : "Erreur inconnue.";
      const status = e instanceof DiscoveryError ? e.status : 0;
      const lower = rawMessage.toLowerCase();
      const providerHint =
        status === 403 && /permission denied on the service|permission_denied|service_disabled|api.{0,50}(has not been used|is disabled|not enabled)/.test(lower)
          ? "Google refuse l'accès au service pour ce projet. Activez l'API Generative Language dans le projet Google associé à cette clé et vérifiez les restrictions d'API de la clé. Ce n'est pas forcément une clé mal saisie."
          : status === 403
            ? "Accès refusé (HTTP 403). Vérifiez les autorisations du projet fournisseur, la région et les restrictions de cette clé."
            : status === 401
              ? "Clé API refusée (HTTP 401). Vérifiez la clé et remplacez-la si nécessaire."
              : status === 402
                ? "Crédit insuffisant chez le fournisseur (HTTP 402). Cette connexion ne pourra pas être utilisée tant que le compte fournisseur n'est pas approvisionné."
                : status === 429
                  ? "Quota temporairement atteint (HTTP 429). La connexion est conservée comme secours ; réessayez après réinitialisation."
                  : "";
      const message = redact(providerHint || rawMessage, [key]).slice(0, 500);
      await db
        .from("provider_connections")
        .update({ last_test_at: started, last_test_status: "error", last_error: message })
        .eq("id", conn.id);
      return { ok: false as const, error: message };
    }
  });
