/**
 * Formules et limites de la plateforme.
 * Le réglage global `platform_settings.billing.enabled` les active ou les suspend
 * (phase de tests : suspendues). Absent ou illisible = actives, par prudence.
 */
export interface EffectiveLimits {
  /** Formules actives ? */
  enforced: boolean;
  maxConcurrent: number;
  maxMinutes: number;
  /** Garde-fou technique contre une boucle sans fin, indépendant des formules. */
  maxIterations: number;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function billingEnabled(value: unknown): boolean {
  return !(isObj(value) && value["enabled"] === false);
}

export function effectiveLimits(billingValue: unknown, planLimits: unknown): EffectiveLimits {
  if (!billingEnabled(billingValue)) {
    return {
      enforced: false,
      maxConcurrent: Number.POSITIVE_INFINITY,
      maxMinutes: Number.POSITIVE_INFINITY,
      maxIterations: 200,
    };
  }
  const l = isObj(planLimits) ? planLimits : {};
  const pick = (key: string, fallback: number) => {
    const n = Number(l[key] ?? fallback);
    if (!Number.isFinite(n) || n === 0) return fallback;
    return n < 0 ? Number.POSITIVE_INFINITY : n;
  };
  return {
    enforced: true,
    maxConcurrent: pick("concurrent_tasks", 1),
    maxMinutes: pick("task_minutes", 5),
    maxIterations: 30,
  };
}
