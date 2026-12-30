import { claimDueD1Tasks, finishD1Task, ensureSchedulerSchema, recordCronRun, retryD1Task } from "./d1.server";
import { runDuePosts } from "./publisher.server";
import { runDueAutomationPlans } from "./automation.server";
import { enqueueGrowthJob } from "./tasks.server";
import { getDoc } from "./fire.server";
import type { AutomationPlan, Post } from "./types";

const TASK_RETRY_DELAY_MS = 15 * 60 * 1000;

export async function runGrowthCron(): Promise<{ ok: true; processed: number; failed: number; retried: number }> {
  await ensureSchedulerSchema();
  const tasks = await claimDueD1Tasks(Date.now(), 10);
  let failed = 0;
  let retried = 0;
  for (const task of tasks) {
    try {
      if (task.task_type === "post") {
        await runDuePosts(1, task.content, task.run_at);
        await finishD1Task(task.id, "completed");
        // publishPost place une erreur temporaire en SCHEDULED. Réinscrire sa prochaine échéance
        // après la clôture de la tâche actuelle évite que l'UPSERT conserve le statut processing.
        const post = await getDoc<Post>("telegram_posts", task.content).catch(() => null);
        if (post?.status === "SCHEDULED" && typeof post.scheduledAt === "number" && post.scheduledAt > Date.now()) {
          await enqueueGrowthJob("post", post.id, post.scheduledAt);
        }
      } else {
        await runDueAutomationPlans(Date.now(), task.content, task.run_at);
        await finishD1Task(task.id, "completed");
        // Les plans récurrents sont reprogrammés dans D1 après chaque cycle réussi ou réessayable.
        const plan = await getDoc<AutomationPlan>("growth_plans", task.content).catch(() => null);
        if (plan?.status === "ACTIVE" && plan.nextRunAt > Date.now()) {
          await enqueueGrowthJob("plan", plan.id, plan.nextRunAt);
        }
      }
    } catch (error) {
      failed += 1;
      const reason = error instanceof Error ? error.message : "Erreur Cron";
      const willRetry = await retryD1Task(task.id, reason, Date.now() + TASK_RETRY_DELAY_MS, 3).catch(() => false);
      if (willRetry) retried += 1;
    }
  }
  await recordCronRun();
  return { ok: true, processed: tasks.length, failed, retried };
}
