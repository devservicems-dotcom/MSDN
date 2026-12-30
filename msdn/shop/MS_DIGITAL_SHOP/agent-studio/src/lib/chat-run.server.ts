// Exécution d'une mission dans le chat d'un agent : chargement des droits, routage des modèles, boucle, journalisation.
import { z } from "zod";
import { effectiveLimits } from "./core/limits";
import { buildSystemPrompt } from "./core/prompt";
import { STUDIO_GUIDE } from "./core/agent-templates";
import {
  AllModelsFailedError,
  buildCandidates,
  estimateCost,
  InvalidRequestError,
  labelOf,
  RoutingSession,
  spendGate,
  summarizeRejections,
  supports,
  type Attempt,
  type RouterConnection,
  type RouterModel,
  type SpendPolicy,
} from "./core/router";
import { FAILURE_CATEGORY_LABELS } from "./core/failover";
import { callModel, type ChatMessage, type ContentPart, type ToolDef } from "./core/llm";
import { runLoop, type AgentEvent } from "./core/engine";
import { redact } from "./core/crypto.server";
import { buildToolset, type RuntimeConnector, type RuntimeCtx } from "./agent-runtime.server";
import { getSecret } from "./vault.server";
import type { AuthedRequest } from "./server-auth.server";
import { getCloudflareEnv } from "./cloudflare/env.server";
import type { RunnerCapabilities } from "./core/runner-client";
import type { Json } from "./db-types";

export const chatInputSchema = z.object({
  conversationId: z.string().uuid(),
  text: z.string().max(20000).optional(),
  attachments: z
    .array(
      z.object({
        path: z.string().max(300),
        mime: z.string().max(120),
        size: z.number().int().nonnegative(),
        storagePath: z.string().max(500).nullable(),
      }),
    )
    .max(12)
    .optional(),
  resume: z
    .object({ taskId: z.string().uuid(), decision: z.enum(["approve", "reject", "continue"]) })
    .optional(),
});
export type ChatInput = z.infer<typeof chatInputSchema>;

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => typeof v === "object" && v !== null && !Array.isArray(v);

/** Une salutation seule ne nécessite ni outils d'agent ni terminal. */
const isSimpleGreeting = (value: string): boolean =>
  /^(salut|bonjour|bonsoir|hello|hi|hey|coucou|ça va|comment ça va)[!?.\s]*$/i.test(
    value.trim(),
  );


/** Lit toutes les lignes d'une requête, page par page (l'API plafonne chaque réponse à 1 000 lignes). */
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null }>,
  max = 6000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data } = await page(from, from + 999);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

/** L'état sauvegardé ne conserve jamais d'image ni d'URL signée. */
function stateOf(messages: ChatMessage[]): Json {
  const clean = messages.map((m) => ({
    ...m,
    content: Array.isArray(m.content)
      ? m.content.map((p) => (p.type === "text" ? p.text : "[image non conservée]")).join("\n")
      : m.content,
  }));
  return JSON.parse(JSON.stringify({ messages: clean })) as Json;
}

export async function runChat(
  auth: AuthedRequest,
  input: ChatInput,
  emit: (ev: AgentEvent) => void,
  isAborted: () => boolean,
  signal: AbortSignal,
): Promise<void> {
  const { db, userId } = auth;
  const { data: conv } = await db
    .from("conversations")
    .select("*")
    .eq("id", input.conversationId)
    .maybeSingle();
  if (!conv) return emit({ type: "error", message: "Conversation introuvable." });
  const { data: agent } = await db.from("agents").select("*").eq("id", conv.agent_id).maybeSingle();
  if (!agent) return emit({ type: "error", message: "Agent introuvable." });
  if (agent.archived)
    return emit({ type: "error", message: "Cet agent est archivé. Restaurez-le pour l'utiliser." });

  const [
    { data: settingsBase },
    { data: poolSetting, error: poolSettingError },
    { data: sub },
    { data: billing },
  ] = await Promise.all([
    db.from("user_settings").select("free_only,spend_cap_usd,reduce_motion,language").eq("user_id", userId).maybeSingle(),
    db.from("user_settings").select("provider_failover_enabled").eq("user_id", userId).maybeSingle(),
    db.from("subscriptions").select("plan_id, plans(limits)").eq("user_id", userId).maybeSingle(),
    db.from("platform_settings").select("value").eq("key", "billing").maybeSingle(),
  ]);
  const settings = settingsBase
    ? { ...settingsBase, provider_failover_enabled: poolSetting?.provider_failover_enabled === true }
    : null;
  if (poolSettingError && /no such column:\s*provider_failover_enabled/i.test(poolSettingError.message)) {
    emit({ type: "notice", message: "Le pool multi-fournisseurs de Studio nécessite la migration D1 0003. Le chat continue avec les autres réglages ; déployez après npm run cf:migrate pour activer le pool." });
  }
  // Formules suspendues (phase de tests) : aucune limite de tâches simultanées ni de durée.
  const { maxConcurrent, maxMinutes, maxIterations } = effectiveLimits(
    billing?.value,
    sub?.plans?.limits,
  );

  // ---- Tâche : nouvelle ou reprise
  let taskId: string;
  let messages: ChatMessage[];
  let decision: "approve" | "reject" | undefined;
  const text = (input.text ?? "").trim();
  if (input.resume) {
    const { data: task } = await db
      .from("tasks")
      .select("id,state,status")
      .eq("id", input.resume.taskId)
      .eq("conversation_id", conv.id)
      .maybeSingle();
    const st = isObj(task?.state) ? task.state["messages"] : null;
    if (!task || !Array.isArray(st))
      return emit({
        type: "error",
        message: "Cette tâche ne peut pas être reprise : son état n'a pas été conservé.",
      });
    if (task.status === "running")
      return emit({ type: "error", message: "Cette tâche est déjà en cours." });
    taskId = task.id;
    messages = st as unknown as ChatMessage[];
    decision = input.resume.decision === "continue" ? undefined : input.resume.decision;
    // Si la mission s'est arrêtée avant toute réponse (tous les modèles en échec), la demande d'origine est simplement renvoyée.
    if (
      input.resume.decision === "continue" &&
      task.status !== "waiting" &&
      messages[messages.length - 1]?.role !== "user"
    ) {
      messages.push({
        role: "user",
        content: "Reprends la mission là où elle s'est arrêtée et termine-la.",
      });
    }
    await db
      .from("tasks")
      .update({
        status: "running",
        pending: null,
        error: null,
        finished_at: null,
        started_at: new Date().toISOString(),
      })
      .eq("id", taskId);
  } else {
    if (!text && !(input.attachments ?? []).length)
      return emit({ type: "error", message: "Message vide." });
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count } = await db
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "running")
      .gte("started_at", since);
    if ((count ?? 0) >= maxConcurrent) {
      return emit({
        type: "error",
        message: `Limite de votre formule atteinte : ${maxConcurrent} tâche(s) simultanée(s). Attendez la fin d'une tâche ou arrêtez-la.`,
      });
    }
    const { data: history } = await db
      .from("messages")
      .select("role,content")
      .eq("conversation_id", conv.id)
      .order("created_at", { ascending: false })
      .limit(24);
    const atts = input.attachments ?? [];
    await db.from("messages").insert({
      conversation_id: conv.id,
      role: "user",
      content: text,
      meta: { attachments: atts },
    });
    const { data: task, error: tErr } = await db
      .from("tasks")
      .insert({
        conversation_id: conv.id,
        agent_id: agent.id,
        title: (text || "Pièces jointes").slice(0, 120),
        status: "running",
      })
      .select("id")
      .single();
    if (tErr || !task) return emit({ type: "error", message: "Impossible de créer la tâche." });
    taskId = task.id;
    messages = [{ role: "system", content: "" }];
    for (const h of (history ?? []).reverse()) {
      if ((h.role === "user" || h.role === "assistant") && h.content.trim())
        messages.push({ role: h.role, content: h.content.slice(0, 8000) });
    }
    const attNote = atts.length
      ? `\n\nPièces jointes enregistrées dans le projet :\n${atts.map((a) => `- ${a.path} (${a.mime}, ${a.size} octets)`).join("\n")}`
      : "";
    messages.push({ role: "user", content: `${text}${attNote}` });
    if (conv.title === "Nouvelle conversation" && text)
      await db
        .from("conversations")
        .update({ title: text.slice(0, 70), updated_at: new Date().toISOString() })
        .eq("id", conv.id);
  }
  emit({ type: "task", taskId });

  const startedAt = Date.now();
  const log = (level: string, kind: string, message: string, data?: Json) =>
    db
      .from("task_logs")
      .insert({
        task_id: taskId,
        level,
        kind,
        message: message.slice(0, 4000),
        ...(data === undefined ? {} : { data }),
      })
      .then(() => undefined);
  const finish = async (status: string, error: string | null) => {
    await db
      .from("tasks")
      .update({ status, error, finished_at: new Date().toISOString() })
      .eq("id", taskId);
    // Rattache la tâche Agent Studio au compte MSDN lié, puis demande au Worker Membres
    // de créer l’alerte in-app, push et e-mail. Aucun e-mail utilisateur n’est envoyé depuis Studio.
    try {
      const env = getCloudflareEnv();
      const token = String(env.MSDN_WORKER_INTERNAL_TOKEN || "").trim();
      if (env.MEMBER && token.length >= 32) {
        const link = await env.DB.prepare(
          "SELECT firebase_uid FROM msdn_links WHERE user_id=? LIMIT 1",
        ).bind(userId).first<{ firebase_uid?: string }>();
        const firebaseUid = String(link?.firebase_uid || "");
        if (/^[A-Za-z0-9_-]{5,128}$/.test(firebaseUid)) {
          const labels: Record<string, string> = {
            success: "Mission Agent Studio terminée",
            failed: "Mission Agent Studio échouée",
            blocked: "Mission Agent Studio interrompue",
            cancelled: "Mission Agent Studio arrêtée",
          };
          const messages: Record<string, string> = {
            success: "Votre mission est terminée. Consultez la conversation pour retrouver le résultat.",
            failed: "Votre mission n’a pas abouti. Consultez le journal pour connaître la suite à donner.",
            blocked: "Votre mission a été interrompue ou bloquée. Vous pouvez consulter son état dans Agent Studio.",
            cancelled: "Votre mission a été arrêtée. Son état reste disponible dans Agent Studio.",
          };
          await env.MEMBER.fetch(new Request("https://member-internal/fn/notification-event", {
            method: "POST",
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body: JSON.stringify({
              uid: firebaseUid, app: "MS AGENT STUDIO", title: labels[status] || "Résultat Agent Studio",
              message: messages[status] || "Une mission Agent Studio a changé de statut.",
              eventId: `agent-studio:${taskId}:${status}`,
            }),
          }));
        }
      }
    } catch (notificationError) {
      console.warn("Agent Studio notification unavailable", String(notificationError instanceof Error ? notificationError.message : notificationError).slice(0, 120));
    }
    emit({ type: "done", status });
  };
  const secretsSeen: string[] = [];
  let session: RoutingSession | null = null;
  let usageTotal = { prompt: 0, completion: 0 };
  let modelUsed = "";
  const usageJson = (): Json =>
    ({ ...usageTotal, switches: (session?.switches ?? []).slice(-20) }) as unknown as Json;
  /** Une clé refusée ou un crédit épuisé est noté sur la connexion, pour que le membre le voie dans ses fournisseurs. */
  const flagConnections = async () => {
    for (const [id, f] of session?.connectionFailures ?? []) {
      await db
        .from("provider_connections")
        .update({
          last_test_status: "error",
          last_test_at: new Date().toISOString(),
          last_error: `Refusée pendant une mission : ${f.reason}. Vérifiez la clé ou le crédit, puis relancez le test.`,
        })
        .eq("id", id)
        .eq("user_id", userId);
    }
  };
  const describe = (list: Attempt[]) => {
    const seen = new Set<string>();
    return list
      .filter((a) => (seen.has(a.label) ? false : (seen.add(a.label), true)))
      .slice(0, 10)
      .map(
        (a) =>
          `• ${a.label} — ${a.failure.reason} (${FAILURE_CATEGORY_LABELS[a.failure.category].toLowerCase()})`,
      )
      .join("\n");
  };

  try {
    // ---- Capacités autorisées par le propriétaire
    const projectId = conv.project_id ?? agent.project_id;
    const [{ data: skillLinks }, { data: connLinks }, { data: project }, { count: fileCount }] =
      await Promise.all([
        db.from("agent_skills").select("skills(name,content,enabled)").eq("agent_id", agent.id),
        db.from("agent_connectors").select("connector_id").eq("agent_id", agent.id),
        projectId
          ? db.from("projects").select("name").eq("id", projectId).maybeSingle()
          : Promise.resolve({ data: null }),
        projectId
          ? db
              .from("project_files")
              .select("id", { count: "exact", head: true })
              .eq("project_id", projectId)
          : Promise.resolve({ count: 0 }),
      ]);
    const connectorIds = (connLinks ?? []).map((l) => l.connector_id);
    const connectors: RuntimeConnector[] = [];
    if (connectorIds.length) {
      const [{ data: rows }, { data: actions }] = await Promise.all([
        db
          .from("connectors")
          .select("*")
          .in("id", connectorIds)
          .eq("user_id", userId)
          .eq("enabled", true),
        db
          .from("connector_actions")
          .select("*")
          .in("connector_id", connectorIds)
          .eq("user_id", userId)
          .eq("enabled", true),
      ]);
      for (const row of rows ?? []) {
        const secret =
          row.auth_type === "none" ? null : await getSecret(userId, "connector", row.id);
        if (secret) secretsSeen.push(secret);
        connectors.push({
          row,
          actions: (actions ?? []).filter((a) => a.connector_id === row.id),
          secret,
        });
      }
    }
    let runner: RuntimeCtx["runner"] = null;
    if (agent.runner_id) {
      const { data: r } = await db
        .from("runners")
        .select("*")
        .eq("id", agent.runner_id)
        .eq("enabled", true)
        .maybeSingle();
      const token = r ? await getSecret(userId, "runner", r.id) : null;
      if (r && token) {
        secretsSeen.push(token);
        runner = {
          target: { baseUrl: r.base_url, token },
          caps: (isObj(r.capabilities) ? r.capabilities : {}) as RunnerCapabilities,
        };
      }
    }
    const ctx: RuntimeCtx = {
      db,
      userId,
      agent,
      projectId,
      taskId,
      runner,
      connectors,
      signal,
      onPlan: async (steps) => {
        await db.from("task_steps").delete().eq("task_id", taskId);
        if (steps.length)
          await db
            .from("task_steps")
            .insert(
              steps.map((s, idx) => ({ task_id: taskId, idx, title: s.title, status: s.status })),
            );
        emit({ type: "plan", steps });
      },
    };
    const toolset = await buildToolset(ctx);
    for (const n of toolset.notices) emit({ type: "notice", message: n });

    const skills = (skillLinks ?? [])
      .map((l) => l.skills)
      .filter((s): s is { name: string; content: string; enabled: boolean } => !!s && s.enabled);
    messages[0] = {
      role: "system",
      content: buildSystemPrompt({
        agent,
        skills,
        available: toolset.available,
        missing: toolset.missing,
        projectName: project?.name ?? null,
        fileCount: fileCount ?? 0,
        ...(agent.tools.includes("studio") ? { extra: STUDIO_GUIDE } : {}),
      }),
    };

    // ---- Routage des modèles et contrôle des dépenses
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const [models, { data: conns }, usage] = await Promise.all([
      fetchAll((from, to) =>
        db
          .from("provider_models")
          .select(
            "id,model_id,connection_id,capabilities,capabilities_source,is_free,pricing,available,context_length",
          )
          .eq("user_id", userId)
          .order("id")
          .range(from, to),
      ),
      db
        .from("provider_connections")
        .select("id,provider,name,enabled,billing_mode,base_url,extra")
        .eq("user_id", userId),
      fetchAll(
        (from, to) =>
          db
            .from("usage_events")
            .select("est_cost_usd,agent_id")
            .eq("user_id", userId)
            .gte("created_at", monthStart)
            .gt("est_cost_usd", 0)
            .order("id")
            .range(from, to),
        50000,
      ),
    ]);
    // Répare à la volée les modèles orphelins laissés par d'anciennes suppressions
    // de connexions. Sans cette purge, l'interface pouvait afficher « Connexion introuvable ».
    const activeConnectionIds = new Set((conns ?? []).map((connection) => connection.id));
    const orphanModelIds = models
      .filter((model) => !activeConnectionIds.has(model.connection_id))
      .map((model) => model.id);
    if (orphanModelIds.length) {
      await db.from("provider_models").delete().in("id", orphanModelIds).eq("user_id", userId);
    }
    const liveModels = models.filter((model) => activeConnectionIds.has(model.connection_id));

    const monthSpend = usage.reduce((n, u) => n + Number(u.est_cost_usd ?? 0), 0);
    const agentSpend = usage
      .filter((u) => u.agent_id === agent.id)
      .reduce((n, u) => n + Number(u.est_cost_usd ?? 0), 0);
    const policy: SpendPolicy = {
      freeOnly: settings?.free_only ?? true,
      spendCapUsd: Number(settings?.spend_cap_usd ?? 0),
      monthSpendUsd: monthSpend,
      agentCapUsd: Number(agent.cost_limit_usd) || 0,
      agentSpendUsd: agentSpend,
    };
    const routerModels: RouterModel[] = liveModels.map((m) => ({
      ...m,
      pricing: isObj(m.pricing)
        ? {
            prompt: Number(m.pricing["prompt"]) || 0,
            completion: Number(m.pricing["completion"]) || 0,
          }
        : null,
    }));
    const routerConns: RouterConnection[] = (conns ?? []).map((c) => ({
      id: c.id,
      provider: c.provider,
      name: c.name,
      enabled: c.enabled,
      billing_mode: c.billing_mode,
    }));
    // Le pool global est facultatif : lorsqu'il est activé dans Paramètres,
    // les modèles choisis par l'agent restent prioritaires, puis tout le catalogue
    // admissible de l'utilisateur sert de secours, même si l'agent est en mode manuel.
    const globalProviderPool = settings?.provider_failover_enabled === true;
    const routingStrategy = globalProviderPool ? "pool" : agent.routing_strategy;
    const auto = routingStrategy === "auto" || routingStrategy === "pool";
    const images = input.resume
      ? []
      : (input.attachments ?? [])
          .filter((a) => a.mime.startsWith("image/") && a.storagePath && a.size <= 8 * 1024 * 1024)
          .slice(0, 4);
    const simpleGreeting = isSimpleGreeting(text) && !(input.attachments ?? []).length;
    const baseNeeds = toolset.defs.length > 1 && !simpleGreeting ? ["tools"] : [];
    const route = (needs: string[]) =>
      buildCandidates({
        primaryId: agent.primary_model_id,
        fallbackIds: agent.fallback_model_ids,
        strategy: routingStrategy,
        models: routerModels,
        connections: routerConns,
        policy,
        needs,
      });
    // Des images sont jointes : on exige d'abord des modèles capables de les lire.
    let routed = route(images.length ? [...baseNeeds, "vision"] : baseNeeds);
    let showImages = images.length > 0;
    if (images.length && routed.candidates.length === 0) {
      routed = route(baseNeeds);
      showImages = false;
    }
    const { candidates, rejected } = routed;
    if (candidates.length === 0) {
      const lines = summarizeRejections(rejected);
      const why =
        !auto && !agent.primary_model_id && agent.fallback_model_ids.length === 0
          ? "Le routage automatique est désactivé et aucun modèle n'est choisi pour cet agent. Ouvrez sa configuration : réactivez le routage automatique ou sélectionnez un modèle."
          : `Aucun modèle autorisé n'est disponible.${lines.length ? `\n${lines.join("\n")}` : " Ajoutez une connexion dans le centre des fournisseurs et lancez la découverte des modèles."}`;
      await log("error", "router", why);
      emit({ type: "error", message: why });
      return finish("blocked", why);
    }

    // ---- Images jointes (montrées uniquement aux modèles qui savent les lire)
    const first = candidates[0];
    const vision = first ? supports(first.model, "vision") === true : false;
    if (images.length) {
      if (showImages) {
        const parts: ContentPart[] = [];
        for (const img of images) {
          const signed = await db.storage
            .from("project-files")
            .createSignedUrl(img.storagePath ?? "", 900);
          if (signed.data?.signedUrl)
            parts.push({ type: "image_url", image_url: { url: signed.data.signedUrl } });
        }
        const last = messages[messages.length - 1];
        if (last && parts.length)
          last.content = [
            { type: "text", text: typeof last.content === "string" ? last.content : "" },
            ...parts,
          ];
      } else
        emit({
          type: "notice",
          message:
            "Aucun de vos modèles autorisés ne lit les images : les images jointes sont enregistrées dans le projet mais ne sont pas montrées au modèle.",
        });
    }

    const keyCache = new Map<string, string>();
    const connById = new Map((conns ?? []).map((c) => [c.id, c]));
    if (first) emit({ type: "model", label: labelOf(first) });
    if (auto) {
      const nConns = new Set(candidates.map((c) => c.connection.id)).size;
      const enabledConnections = routerConns.filter((c) => c.enabled).length;
      const availableTextModels = routerModels.filter(
        (m) => m.available && supports(m, "text") !== false,
      ).length;
      const totalBatches = Math.ceil(candidates.length / 6);
      const firstBatchSize = Math.min(6, candidates.length);
      const skippedReasons = summarizeRejections(rejected, 3);
      const filtersNote = skippedReasons.length
        ? ` Filtres appliqués : ${skippedReasons.join(" ; ")}.`
        : "";
      const msg =
        `Routage automatique : ${candidates.length} modèle(s) admissible(s) sur ${routerModels.length} modèle(s) du catalogue ` +
        `(${availableTextModels} disponible(s) pour le texte), ${nConns} connexion(s) utilisée(s) / ${enabledConnections} active(s). ` +
        `Lot 1/${totalBatches} : ${firstBatchSize} modèle(s) maximum ; suite automatique par groupes de 6.${filtersNote}`;
      emit({ type: "notice", message: msg });
      const order = candidates.slice(0, 24).map(labelOf).join(" → ");
      const remaining = Math.max(0, candidates.length - 24);
      await log("info", "router", `${msg} Ordre initial : ${order}${remaining ? ` → … (${remaining} autres candidats)` : ""}`);
    }
    usageTotal = { prompt: 0, completion: 0 };
    modelUsed = first ? labelOf(first) : "";
    let runSpend = 0;
    const costWarned = new Set<string>();
    const stripWarned = new Set<string>();
    const safe = (text: string) => redact(text, secretsSeen).slice(0, 300);

    session = new RoutingSession(candidates, {
      // Le plafond est revérifié avant chaque appel, dépense de la mission en cours comprise.
      gate: (c) =>
        spendGate(c.model, c.connection, {
          ...policy,
          monthSpendUsd: monthSpend + runSpend,
          agentSpendUsd: agentSpend + runSpend,
        }),
      isAborted: () => signal.aborted || Date.now() > startedAt + maxMinutes * 60 * 1000,
      onBatch: async (batchNumber, attemptedModels) => {
        const note = `Lot ${batchNumber} : ${attemptedModels} modèles déjà essayés. Passage automatique au lot suivant.`;
        emit({ type: "notice", message: note });
        await log("info", "router_batch", note);
      },
      onSwitch: async (from, to, failure, detail) => {
        await log(
          "warn",
          "model_switch",
          `${labelOf(from)} → ${labelOf(to)} : ${failure.reason} [${FAILURE_CATEGORY_LABELS[failure.category]}] (${safe(detail)})`,
        );
        emit({
          type: "model_switch",
          from: labelOf(from),
          to: labelOf(to),
          reason: failure.reason,
          category: failure.category,
        });
      },
    });
    const routing = session;

    const callWithFallback = async (msgs: ChatMessage[], tools: ToolDef[]) => {
      const { value, candidate } = await routing.run(async (cand) => {
        const conn = connById.get(cand.connection.id);
        let key = keyCache.get(cand.connection.id);
        if (key === undefined) {
          key = (await getSecret(userId, "provider", cand.connection.id)) ?? "";
          keyCache.set(cand.connection.id, key);
          if (key) secretsSeen.push(key);
        }
        const canSee = supports(cand.model, "vision") === true;
        const hasImage = msgs.some(
          (m) => Array.isArray(m.content) && m.content.some((p) => p.type === "image_url"),
        );
        if (hasImage && !canSee && !stripWarned.has(cand.model.id)) {
          stripWarned.add(cand.model.id);
          emit({
            type: "notice",
            message: `${labelOf(cand)} ne lit pas les images (ou ne l'annonce pas) : elles ne lui sont pas montrées, le reste du contexte est conservé.`,
          });
        }
        emit({ type: "thinking", label: labelOf(cand) });
        const res = await callModel(
          {
            provider: cand.connection.provider,
            baseUrl: conn?.base_url ?? null,
            extra: isObj(conn?.extra) ? conn.extra : {},
            key,
            modelId: cand.model.model_id,
          },
          canSee
            ? msgs
            : msgs.map((m) =>
                Array.isArray(m.content)
                  ? {
                      ...m,
                      content: m.content.map((p) => (p.type === "text" ? p.text : "")).join("\n"),
                    }
                  : m,
              ),
          simpleGreeting ? [] : tools,
          { signal, onDelta: (content) => emit({ type: "delta", content }) },
        );
        const cost = estimateCost(cand.model, res.usage.prompt, res.usage.completion);
        runSpend += cost ?? 0;
        await db.from("usage_events").insert({
          agent_id: agent.id,
          task_id: taskId,
          connection_id: cand.connection.id,
          model: cand.model.model_id,
          prompt_tokens: res.usage.prompt,
          completion_tokens: res.usage.completion,
          est_cost_usd: cost,
        });
        if (
          cost === null &&
          cand.connection.billing_mode !== "free_tier" &&
          !costWarned.has(cand.model.id)
        ) {
          costWarned.add(cand.model.id);
          emit({
            type: "notice",
            message: `${labelOf(cand)} : ce fournisseur ne publie pas ses tarifs, le coût de cet appel ne peut pas être compté dans votre plafond.`,
          });
        }
        return res;
      });
      usageTotal = {
        prompt: usageTotal.prompt + value.usage.prompt,
        completion: usageTotal.completion + value.usage.completion,
      };
      const label = labelOf(candidate);
      if (label !== modelUsed) emit({ type: "model", label });
      modelUsed = label;
      return value;
    };

    const deadline = startedAt + maxMinutes * 60 * 1000;
    let timedOut = false;
    const result = await runLoop(
      messages,
      toolset.defs,
      {
        taskId,
        maxIterations,
        visionEnabled: vision,
        callModel: callWithFallback,
        execTool: async (call) => toolset.exec(call),
        needsConfirmation: (call) => toolset.needsConfirmation(call),
        toolLabel: (n) => toolset.label(n),
        emit: (ev) => {
          emit(ev);
          if (ev.type === "tool_start")
            void log("info", "tool", `▶ ${ev.label}`, { args: ev.args });
          if (ev.type === "tool_end")
            void log(ev.ok ? "info" : "error", "tool", `${ev.ok ? "✓" : "✗"} ${ev.summary}`);
        },
        saveState: async (msgs) => {
          await db
            .from("tasks")
            .update({ state: stateOf(msgs), model_used: modelUsed, usage: usageJson() })
            .eq("id", taskId);
        },
        isAborted: () => {
          if (Date.now() > deadline) timedOut = true;
          return timedOut || isAborted();
        },
      },
      decision,
    );

    await db
      .from("tasks")
      .update({ state: stateOf(messages), model_used: modelUsed, usage: usageJson() })
      .eq("id", taskId);
    await flagConnections();
    if (result.status === "success") {
      const content = result.finalText.trim() || "(Le modèle n'a renvoyé aucun texte.)";
      await db.from("messages").insert({
        conversation_id: conv.id,
        role: "assistant",
        content,
        meta: {
          task_id: taskId,
          model: modelUsed,
          switches: (session?.switches ?? []).slice(-20),
        } as unknown as Json,
      });
      await db
        .from("conversations")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", conv.id);
      emit({ type: "text", content });
      return finish("success", null);
    }
    if (result.status === "waiting") {
      await db
        .from("tasks")
        .update({ status: "waiting", pending: { at: new Date().toISOString() } })
        .eq("id", taskId);
      emit({ type: "done", status: "waiting" });
      return;
    }
    if (result.status === "cancelled") {
      const note = timedOut
        ? `Durée maximale de votre formule atteinte (${maxMinutes} min). Vous pouvez reprendre la tâche.`
        : "Tâche arrêtée. Vous pouvez la reprendre.";
      await log("warn", "task", note);
      return finish(timedOut ? "blocked" : "cancelled", note);
    }
    await log("warn", "task", result.note ?? "Tâche bloquée.");
    emit({ type: "notice", message: result.note ?? "Tâche bloquée." });
    return finish("blocked", result.note ?? null);
  } catch (e) {
    if (isAborted()) return finish("cancelled", "Tâche arrêtée. Vous pouvez la reprendre.");
    if (Date.now() > startedAt + maxMinutes * 60 * 1000) {
      const note = `Durée maximale de votre formule atteinte (${maxMinutes} min). Vous pouvez reprendre la tâche.`;
      await db
        .from("tasks")
        .update({ state: stateOf(messages), model_used: modelUsed, usage: usageJson() })
        .eq("id", taskId);
      await log("warn", "task", note);
      return finish("blocked", note);
    }
    if (e instanceof AllModelsFailedError || e instanceof InvalidRequestError) {
      // Message volontairement simple : aucun nom de fournisseur ni de modèle (détails réservés au journal technique).
      const message =
        e instanceof InvalidRequestError
          ? "Cette demande n'a pas pu être traitée telle quelle. Reformulez-la ou allégez-la, puis réessayez."
          : "Je n'ai pas pu répondre pour le moment : aucun des modèles disponibles n'est utilisable (crédit épuisé, quota atteint ou service indisponible). Votre demande est conservée : réessayez dans un moment ou ajoutez un autre fournisseur dans « Fournisseurs ».";
      await db
        .from("tasks")
        .update({ state: stateOf(messages), model_used: modelUsed, usage: usageJson() })
        .eq("id", taskId);
      await flagConnections();
      await log(
        "error",
        "router",
        redact(
          `${message}\nDétails : ${e.attempts.map((a) => `${a.label} → ${a.detail.slice(0, 200)}`).join(" | ")}`,
          secretsSeen,
        ),
      );
      emit({ type: "error", message });
      return finish(e instanceof InvalidRequestError ? "failed" : "blocked", message);
    }
    const message = redact(
      e instanceof Error ? e.message : "Erreur inattendue.",
      secretsSeen,
    ).slice(0, 1500);
    await db
      .from("tasks")
      .update({ state: stateOf(messages) })
      .eq("id", taskId);
    await log("error", "task", message);
    emit({ type: "error", message });
    return finish("failed", message);
  }
}
