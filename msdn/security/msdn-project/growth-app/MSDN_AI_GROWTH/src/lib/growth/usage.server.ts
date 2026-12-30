// Consommation de l'IA : appels et jetons comptés par Groq, cumulés par mois dans Realtime Database
// (ai_usage/AAAA-MM). C'est une information, pas un plafond : les limites sont celles de ton compte Groq.
import { getDoc, incrementDoc } from "./fire.server";
import type { AiUsage } from "./types";

export function monthKey(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 7);
}

export async function recordUsage(usage: { inputTokens: number; outputTokens: number }): Promise<void> {
  try {
    await incrementDoc("ai_usage", monthKey(), {
      calls: 1,
      inputTokens: Math.max(0, Math.round(usage.inputTokens)),
      outputTokens: Math.max(0, Math.round(usage.outputTokens)),
    });
  } catch (error) {
    // Un compteur qui échoue ne doit jamais faire échouer une génération déjà réussie.
    console.error("Compteur IA", error instanceof Error ? error.message : error);
  }
}

export async function aiUsage(model: string): Promise<AiUsage> {
  const month = monthKey();
  const row = await getDoc<{ calls?: number; inputTokens?: number; outputTokens?: number }>("ai_usage", month);
  return {
    month,
    model,
    calls: Math.max(0, row?.calls ?? 0),
    inputTokens: Math.max(0, row?.inputTokens ?? 0),
    outputTokens: Math.max(0, row?.outputTokens ?? 0),
  };
}
