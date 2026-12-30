import { AppError } from "./fire.server";
import { enqueueD1Task } from "./d1.server";

export type GrowthJobKind = "post" | "plan";

/** Enregistre une tâche dans D1; le Cron du Worker la réclame à son échéance. */
export async function enqueueGrowthJob(kind: GrowthJobKind, id: string, runAt: number): Promise<void> {
  if (!id || id.length > 128 || !Number.isFinite(runAt) || runAt < Date.now() - 60_000) {
    throw new AppError("La date de programmation doit être valide et future.", 400);
  }
  try {
    await enqueueD1Task({ id: `${kind}:${id}`, type: kind, content: id, runAt });
  } catch {
    throw new AppError("La file D1 du planificateur est indisponible. Vérifie le binding DB du Worker.", 503, "D1_SCHEDULER_NOT_CONFIGURED");
  }
}
