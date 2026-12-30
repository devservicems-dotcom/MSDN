import { describe, expect, it } from "vitest";
import { billingEnabled, effectiveLimits } from "@/lib/core/limits";

describe("formules et limites de la plateforme", () => {
  it("phase de tests : formules désactivées, aucune limite de tâches ni de durée", () => {
    const l = effectiveLimits({ enabled: false }, { concurrent_tasks: 1, task_minutes: 5 });
    expect(l.enforced).toBe(false);
    expect(l.maxConcurrent).toBe(Number.POSITIVE_INFINITY);
    expect(l.maxMinutes).toBe(Number.POSITIVE_INFINITY);
    expect(1_000_000 >= l.maxConcurrent).toBe(false);
  });
  it("formules réactivées : les limites de la formule s'appliquent de nouveau", () => {
    expect(
      effectiveLimits({ enabled: true }, { concurrent_tasks: 3, task_minutes: 20 }),
    ).toMatchObject({ enforced: true, maxConcurrent: 3, maxMinutes: 20, maxIterations: 30 });
    expect(effectiveLimits({ enabled: true }, {})).toMatchObject({
      maxConcurrent: 1,
      maxMinutes: 5,
    });
    expect(effectiveLimits({ enabled: true }, { concurrent_tasks: -1 }).maxConcurrent).toBe(
      Number.POSITIVE_INFINITY,
    );
  });
  it("réglage absent ou illisible : formules considérées actives", () => {
    expect(billingEnabled(undefined)).toBe(true);
    expect(billingEnabled(null)).toBe(true);
    expect(billingEnabled("false")).toBe(true);
    expect(billingEnabled({ enabled: false })).toBe(false);
  });
});
