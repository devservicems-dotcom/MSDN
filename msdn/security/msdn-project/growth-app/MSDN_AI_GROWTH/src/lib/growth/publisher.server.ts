// Moteur de publication Telegram. Une publication n'est « PUBLISHED » qu'après la confirmation
// de Telegram (identifiants de message reçus). La réservation par statut empêche les doublons.
import { AppError, claimDoc, getDoc, listDocs, logActivity, updateDoc } from "./fire.server";
import { TelegramError, sendPost } from "./telegram.server";
import type { Channel, Course, Post, PostStatus } from "./types";

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 15 * 60 * 1000;
const STUCK_MS = 10 * 60 * 1000;

async function safeActivity(action: string, detail: string, level: "success" | "error"): Promise<void> {
  try { await logActivity(action, detail, level); } catch { /* Le journal ne doit pas annuler l’état confirmé par Telegram. */ }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 400) : "Erreur inconnue";
}

export async function publishPost(
  postId: string,
  from: Array<PostStatus>,
  automatic: boolean,
): Promise<{ ok: boolean; status: PostStatus; error: string; confirmationPending?: boolean }> {
  const post = await getDoc<Post>("telegram_posts", postId);
  if (!post) throw new AppError("Publication introuvable.", 404);
  if (!from.includes(post.status)) {
    throw new AppError("Cette publication ne peut pas être envoyée dans son état actuel.", 409);
  }
  const channel = post.channelId ? await getDoc<Channel>("telegram_channels", post.channelId) : null;
  if (!channel) {
    await updateDoc("telegram_posts", postId, { status: "FAILED", error: "Chaîne de destination introuvable.", updatedAt: Date.now() });
    return { ok: false, status: "FAILED", error: "Chaîne de destination introuvable." };
  }
  const claimed = await claimDoc("telegram_posts", postId, post.status, {
    status: "PUBLISHING",
    publishingAt: Date.now(),
    updatedAt: Date.now(),
  });
  if (!claimed) return { ok: false, status: post.status, error: "Publication déjà prise en charge." };
  let telegramMessageIds: Array<number> = [];
  let telegramConfirmedAt = 0;
  try {
    const ids = await sendPost(post, channel.chatId);
    if (ids.length === 0) throw new AppError("Telegram n’a confirmé aucun message.", 502);
    telegramMessageIds = ids;
    telegramConfirmedAt = Date.now();
    await updateDoc("telegram_posts", postId, {
      status: "PUBLISHED",
      telegramMessageIds: ids,
      publishedAt: Date.now(),
      error: "",
      updatedAt: Date.now(),
    });
    await safeActivity("Publication envoyée", `« ${post.title} » dans ${channel.title}`, "success");
    return { ok: true, status: "PUBLISHED", error: "" };
  } catch (error) {
    // Telegram a déjà confirmé l'envoi : on ne rappelle jamais sendPost, même si Firebase répond mal.
    if (telegramMessageIds.length > 0) {
      const notice = "Telegram a confirmé l’envoi, mais la synchronisation de son statut est en attente. Vérifie l’historique Telegram avant toute relance manuelle.";
      try {
        await updateDoc("telegram_posts", postId, {
          status: "PUBLISHED",
          telegramMessageIds,
          publishedAt: telegramConfirmedAt,
          error: "",
          updatedAt: Date.now(),
        });
        await safeActivity("Publication envoyée", `« ${post.title} » dans ${channel.title}`, "success");
        return { ok: true, status: "PUBLISHED", error: "" };
      } catch {
        try { await updateDoc("telegram_posts", postId, { status: "PUBLISHING", telegramMessageIds, error: notice, updatedAt: Date.now() }); } catch { /* L'état sera signalé par le contrôle des envois bloqués. */ }
        await safeActivity("Publication confirmée · synchronisation à vérifier", `« ${post.title} » : Telegram a confirmé l'envoi.`, "error");
        return { ok: true, status: "PUBLISHING", error: notice, confirmationPending: true };
      }
    }
    const attempts = (post.attempts || 0) + 1;
    const text = message(error);
    // Reprise contrôlée : seulement en automatique, 3 essais au plus, en respectant le délai demandé par Telegram.
    const retry = automatic && attempts < MAX_ATTEMPTS;
    const wait = error instanceof TelegramError && error.retryAfter > 0 ? error.retryAfter * 1000 + 5000 : RETRY_DELAY_MS;
    await updateDoc("telegram_posts", postId, {
      status: retry ? "SCHEDULED" : "FAILED",
      ...(retry ? { scheduledAt: Date.now() + wait } : {}),
      attempts,
      error: text,
      updatedAt: Date.now(),
    });
    await safeActivity("Échec de publication", `« ${post.title} » : ${text}`, "error");
    return { ok: false, status: retry ? "SCHEDULED" : "FAILED", error: text };
  }
}

export interface RunReport {
  due: number;
  published: number;
  failed: number;
  skippedPaused: number;
}

/** Envoie les publications arrivées à échéance. Une tâche D1 peut cibler un seul post. */
export async function runDuePosts(limit = 8, onlyPostId?: string, expectedScheduledAt?: number): Promise<RunReport> {
  const now = Date.now();
  const allPosts = await listDocs<Post & { publishingAt?: number }>("telegram_posts", 500);
  const posts = onlyPostId ? allPosts.filter((post) => post.id === onlyPostId) : allPosts;
  const courses = await listDocs<Course>("training_courses", 200);
  const paused = new Set(courses.filter((course) => course.paused).map((course) => course.id));
  const report: RunReport = { due: 0, published: 0, failed: 0, skippedPaused: 0 };

  // Un envoi interrompu n'est jamais relancé seul : il a peut-être déjà été publié.
  for (const post of posts) {
    if (post.status === "PUBLISHING" && now - (post.publishingAt ?? post.updatedAt) > STUCK_MS) {
      await updateDoc("telegram_posts", post.id, {
        status: "FAILED",
        error: "Envoi interrompu. Vérifie la chaîne avant de réessayer, pour éviter un doublon.",
        updatedAt: now,
      });
    }
  }

  const due = posts
    .filter((post) => post.status === "SCHEDULED" && typeof post.scheduledAt === "number" && post.scheduledAt <= now && (expectedScheduledAt === undefined || post.scheduledAt === expectedScheduledAt))
    .sort((a, b) => (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0) || a.order - b.order);
  report.due = due.length;
  let sent = 0;
  for (const post of due) {
    if (post.courseId && paused.has(post.courseId)) {
      report.skippedPaused += 1;
      continue;
    }
    if (sent >= limit) break;
    // Respect des limites Telegram : un court délai entre deux envois.
    if (sent > 0) await new Promise((resolve) => setTimeout(resolve, 1500));
    const result = await publishPost(post.id, ["SCHEDULED"], true);
    sent += 1;
    if (result.ok) report.published += 1;
    else report.failed += 1;
  }
  return report;
}
