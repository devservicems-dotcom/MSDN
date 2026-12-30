import { Gauge } from "lucide-react";

import type { AiUsage } from "@/lib/growth/types";

import { useAction } from "./hooks";

/** Compteur fin : appels et jetons de l'IA ce mois-ci (information, sans plafond côté application). */
export function AiBudget() {
  const usage = useAction<AiUsage>("ai.usage", {}, { refetchInterval: 60_000 });
  const format = (value: number) => value.toLocaleString("fr-FR", { maximumFractionDigits: 0 });
  const tokens = (usage.data?.inputTokens ?? 0) + (usage.data?.outputTokens ?? 0);
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
      <Gauge className="h-4 w-4 shrink-0 text-accent" aria-hidden />
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-foreground">
          Utilisation de l’IA ce mois
          <span className="ml-1.5 font-normal text-muted-foreground">
            {usage.data?.model || "IA"}
          </span>
        </p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {usage.data
            ? `${format(usage.data.calls)} demande${usage.data.calls > 1 ? "s" : ""}`
            : "–"}
        </p>
      </div>
      <p className="font-display text-sm font-semibold tabular-nums text-foreground">
        {usage.data ? format(tokens) : "–"}
        <span className="text-muted-foreground"> jetons</span>
      </p>
    </div>
  );
}
