// Planificateur IA autonome pour MSDN AI GROWTH.
// Chaque plan est explicitement autorisé par le Fondateur et ne publie que sur Telegram.
import { aiText } from "./ai.server";
import { AppError, claimDoc, deleteDoc, getDoc, listDocs, logActivity, newId, setDoc, updateDoc } from "./fire.server";
import type { Doc } from "./fire.server";
import { publishPost } from "./publisher.server";
import { botTokenInfo } from "./telegram.server";
import { enqueueGrowthJob } from "./tasks.server";
import type { AutomationPlan, AutomationPlanFrequency, AutomationPlanStatus, Channel, Post } from "./types";

const INTERVALS: Record<AutomationPlanFrequency, number> = {
  every_4_hours: 4 * 60 * 60 * 1000,
  every_8_hours: 8 * 60 * 60 * 1000,
  every_12_hours: 12 * 60 * 60 * 1000,
  daily: 24 * 60 * 60 * 1000,
  twice_weekly: 84 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};
const MAX_PLANS_PER_RUN = 2;
const RETRY_DELAY = 15 * 60 * 1000;
const STUCK_AFTER = 10 * 60 * 1000;

async function safeActivity(action: string, detail: string, level: "success" | "info" | "error"): Promise<void> {
  try { await logActivity(action, detail, level); } catch { /* Le journal ne doit jamais relancer une publication déjà faite. */ }
}

export function automationInterval(frequency: AutomationPlanFrequency): number {
  return INTERVALS[frequency];
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function listAutomationPlans(): Promise<Array<AutomationPlan>> {
  return (await listDocs<AutomationPlan>("growth_plans", 100)).sort((a, b) => a.nextRunAt - b.nextRunAt);
}

export async function createAutomationPlan(input: {
  title: unknown;
  brief: unknown;
  channelId: unknown;
  frequency: unknown;
  nextRunAt: unknown;
  autoPublish: unknown;
}): Promise<{ id: string; nextRunAt: number }> {
  const title = text(input.title, 120);
  const brief = text(input.brief, 1800);
  const channelId = text(input.channelId, 80);
  const frequency = text(input.frequency, 30) as AutomationPlanFrequency;
  const nextRunAt = typeof input.nextRunAt === "number" && Number.isFinite(input.nextRunAt) ? input.nextRunAt : NaN;
  if (!title) throw new AppError("Donne un nom au plan.", 400);
  if (brief.length < 20) throw new AppError("Ajoute au moins 20 caractères de consignes pour guider l’IA.", 400);
  if (!channelId) throw new AppError("Choisis une chaîne Telegram.", 400);
  if (!(frequency in INTERVALS)) throw new AppError("Fréquence invalide.", 400);
  if (!Number.isFinite(nextRunAt) || nextRunAt < Date.now() + 60_000) throw new AppError("Choisis une première publication dans au moins une minute.", 400);
  if (input.autoPublish !== true) throw new AppError("Confirme explicitement l’autorisation de publication automatique.", 400);
  const channel = await getDoc<Channel>("telegram_channels", channelId);
  if (!channel) throw new AppError("Chaîne Telegram introuvable. Ajoute-la depuis la page Telegram.", 404);
  if (!channel.botIsAdmin || !channel.canPost) throw new AppError("Le bot doit être administrateur de cette chaîne et avoir le droit de publier.", 409);
  const token = await botTokenInfo();
  if (token.source === "none") throw new AppError("Configure d’abord le bot Telegram dans la page Telegram.", 503);
  const id = newId();
  const now = Date.now();
  await setDoc("growth_plans", id, {
    title,
    brief,
    channelId,
    frequency,
    nextRunAt,
    lastRunAt: null,
    status: "ACTIVE",
    lastError: "",
    consecutiveErrors: 0,
    autoPublishAuthorizedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  try {
    await enqueueGrowthJob("plan", id, nextRunAt);
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 350) : "Planification D1 indisponible.";
    await updateDoc("growth_plans", id, { status: "ERROR", lastError: reason, updatedAt: Date.now() });
    throw error;
  }
  await safeActivity("Planificateur D1/Cron activé", `${title} · première diffusion ${new Date(nextRunAt).toISOString()}`, "success");
  return { id, nextRunAt };
}

export async function setAutomationPlanStatus(id: string, status: unknown): Promise<{ ok: true }> {
  const plan = await getDoc<AutomationPlan>("growth_plans", id);
  if (!plan) throw new AppError("Plan introuvable.", 404);
  if (plan.status === "RUNNING") throw new AppError("Le plan est en cours d’exécution. Réessaie dans un instant.", 409);
  if (status !== "ACTIVE" && status !== "PAUSED") throw new AppError("État invalide.", 400);
  const nextRunAt = status === "ACTIVE" && plan.status === "ERROR"
    ? Math.max(plan.nextRunAt, Date.now() + 60_000)
    : plan.nextRunAt;
  await updateDoc("growth_plans", id, {
    status: status as AutomationPlanStatus,
    ...(status === "ACTIVE" && plan.status === "ERROR" ? { nextRunAt, consecutiveErrors: 0, lastError: "" } : {}),
    updatedAt: Date.now(),
  });
  if (status === "ACTIVE") {
    try {
      await enqueueGrowthJob("plan", id, nextRunAt);
    } catch (error) {
      const reason = error instanceof Error ? error.message.slice(0, 350) : "Programmation D1 impossible.";
      await updateDoc("growth_plans", id, { status: "ERROR", lastError: reason, updatedAt: Date.now() });
      throw error;
    }
  }
  await safeActivity(status === "ACTIVE" ? "Plan repris" : "Plan suspendu", plan.title, "info");
  return { ok: true };
}

export async function deleteAutomationPlan(id: string): Promise<{ ok: true }> {
  const plan = await getDoc<AutomationPlan>("growth_plans", id);
  if (plan?.status === "RUNNING") throw new AppError("Le plan est en cours d’exécution. Réessaie dans un instant.", 409);
  await deleteDoc("growth_plans", id);
  await safeActivity("Plan supprimé", plan?.title ?? id, "info");
  return { ok: true };
}

export interface AutomationRunReport {
  due: number;
  generated: number;
  published: number;
  failed: number;
  skipped: number;
}

/** Exécuté par une tâche file D1/Cron Cloudflare, sans navigateur ouvert. */
export async function runDueAutomationPlans(
  now = Date.now(),
  onlyPlanId?: string,
  expectedRunAt?: number,
): Promise<AutomationRunReport> {
  const allPlans = await listDocs<AutomationPlan & { runningAt?: number }>("growth_plans", 100);
  const plans = onlyPlanId ? allPlans.filter((plan) => plan.id === onlyPlanId) : allPlans;
  const report: AutomationRunReport = { due: 0, generated: 0, published: 0, failed: 0, skipped: 0 };

  // Un plan interrompu est rapproché de sa publication en attente avant toute reprise.
  for (const plan of plans) {
    if (plan.status === "RUNNING" && now - (plan.runningAt ?? plan.updatedAt) > STUCK_AFTER) {
      const pending = plan.pendingPostId ? await getDoc<Post>("telegram_posts", plan.pendingPostId) : null;
      if (pending?.status === "PUBLISHED") {
        const lastRunAt = pending.publishedAt ?? plan.runningAt ?? now;
        await updateDoc("growth_plans", plan.id, {
          status: "ACTIVE", lastRunAt, nextRunAt: lastRunAt + automationInterval(plan.frequency),
          pendingPostId: null, lastError: "", consecutiveErrors: 0, updatedAt: now,
        });
      } else {
        await updateDoc("growth_plans", plan.id, {
          status: "ERROR",
          lastError: "Exécution interrompue. Vérifie la chaîne et la publication en attente avant de reprendre le plan.",
          updatedAt: now,
        });
      }
    }
  }

  const due = plans
    .filter((plan) => plan.status === "ACTIVE" && plan.nextRunAt <= now && (expectedRunAt === undefined || plan.nextRunAt === expectedRunAt))
    .sort((a, b) => a.nextRunAt - b.nextRunAt)
    .slice(0, onlyPlanId ? 1 : MAX_PLANS_PER_RUN);
  report.due = due.length;

  for (const plan of due) {
    let createdPostId: string | null = null;
    const claimed = await claimDoc("growth_plans", plan.id, "ACTIVE", { status: "RUNNING", runningAt: now, updatedAt: now });
    if (!claimed) { report.skipped += 1; continue; }
    try {
      const channel = await getDoc<Channel>("telegram_channels", plan.channelId);
      if (!channel || !channel.botIsAdmin || !channel.canPost) {
        throw new AppError("La chaîne n’est plus accessible ou le bot n’a plus le droit de publier. Vérifie la page Telegram.", 409);
      }

      const content = await aiText({
        maxTokens: 2200,
        prompt: `Tu es le rédacteur officiel de MS DIGITAL NETWORK. Prépare une publication Telegram originale, utile et prête à envoyer.
Plan : ${plan.title}
Consignes du Fondateur : ${plan.brief}
Chaîne : ${channel.title}

Règles : reste fidèle aux consignes ; n’invente aucun chiffre, résultat, témoignage, partenariat, prix ou fonctionnalité ; ne promets jamais de revenus garantis ; aucun spam ni message privé non sollicité. Écris en français naturel, avec un titre simple, des paragraphes courts, un appel à l’action mesuré et 1 à 3 émojis ou repères visuels de type sticker. Texte brut sans astérisques, sans Markdown et sans HTML. Maximum 2 500 caractères. Donne uniquement le contenu final.`,
      });
      if (content.trim().length < 40) throw new AppError("Le contenu généré est trop court ; le plan n’a pas été publié.", 502);
      report.generated += 1;
      const postId = newId();
      createdPostId = postId;
      const post: Omit<Post, "id"> = {
        courseId: "",
        lessonId: "",
        campaignId: plan.id,
        channelId: plan.channelId,
        title: plan.title,
        kind: "text",
        text: content.slice(0, 12_000),
        mediaAssetIds: [],
        mediaUrls: [],
        buttons: [],
        status: "APPROVED",
        scheduledAt: null,
        publishedAt: null,
        telegramMessageIds: [],
        error: "",
        attempts: 0,
        order: now,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc("telegram_posts", postId, post as unknown as Doc);
      await updateDoc("growth_plans", plan.id, { pendingPostId: postId, updatedAt: Date.now() });
      const result = await publishPost(postId, ["APPROVED"], false);
      const nextRunAt = now + automationInterval(plan.frequency);
      await updateDoc("growth_plans", plan.id, {
        status: "ACTIVE",
        lastRunAt: now,
        nextRunAt,
        lastError: result.ok ? (result.confirmationPending ? result.error : "") : result.error,
        consecutiveErrors: result.ok ? 0 : (plan.consecutiveErrors ?? 0) + 1,
        pendingPostId: null,
        updatedAt: Date.now(),
      });
      if (result.ok) {
        report.published += 1;
        await safeActivity("Planificateur · publication réussie", `${plan.title} · ${channel.title}`, "success");
      } else {
        report.failed += 1;
        await safeActivity("Planificateur · publication échouée", `${plan.title} · ${result.error}`, "error");
      }
    } catch (error) {
      const pending = createdPostId ? await getDoc<Post>("telegram_posts", createdPostId).catch(() => null) : null;
      // Si Telegram a confirmé l'envoi avant une erreur Firebase, ne jamais régénérer le même post.
      if (pending?.status === "PUBLISHED") {
        const lastRunAt = pending.publishedAt ?? now;
        await updateDoc("growth_plans", plan.id, {
          status: "ACTIVE", lastRunAt, nextRunAt: lastRunAt + automationInterval(plan.frequency),
          pendingPostId: null, lastError: "", consecutiveErrors: 0, updatedAt: Date.now(),
        });
        report.published += 1;
        await safeActivity("Planificateur · publication confirmée", `${plan.title} · envoi Telegram déjà confirmé`, "success");
      } else {
        const reason = error instanceof Error ? error.message.slice(0, 400) : "Erreur inconnue";
        const failures = (plan.consecutiveErrors ?? 0) + 1;
        await updateDoc("growth_plans", plan.id, {
          status: failures >= 3 ? "ERROR" : "ACTIVE",
          nextRunAt: now + RETRY_DELAY,
          consecutiveErrors: failures,
          pendingPostId: null,
          lastError: reason,
          updatedAt: Date.now(),
        });
        report.failed += 1;
        await safeActivity("Planificateur · erreur", `${plan.title} · ${reason}`, "error");
      }
    }
  }
  return report;
}
