// Boucle de travail d'un agent : planifier, appeler les outils autorisés, lire les résultats, corriger, conclure.
import type { ChatMessage, LlmResult, ToolCall, ToolDef } from "./llm";
import type { FailureCategory } from "./failover";

export type AgentEvent =
  | { type: "task"; taskId: string }
  | { type: "model"; label: string }
  /** Un modèle vient d'être interrogé : l'écran montre qu'il travaille. */
  | { type: "thinking"; label: string }
  /** Morceau de réponse reçu en direct. */
  | { type: "delta"; content: string }
  | { type: "model_switch"; from: string; to: string; reason: string; category: FailureCategory }
  | { type: "notice"; message: string }
  | { type: "plan"; steps: { title: string; status: string }[] }
  | { type: "tool_start"; id: string; name: string; label: string; args: string }
  | { type: "tool_end"; id: string; ok: boolean; summary: string }
  | {
      type: "confirm";
      taskId: string;
      items: { id: string; label: string; reason: string; args: string }[];
    }
  | { type: "text"; content: string }
  | { type: "error"; message: string }
  | { type: "done"; status: string };

export interface ToolOutcome {
  ok: boolean;
  output: string;
  /** Image produite par l'outil (capture d'écran), montrée au modèle s'il sait lire les images. */
  imageUrl?: string;
}

export interface EngineDeps {
  callModel(messages: ChatMessage[], tools: ToolDef[]): Promise<LlmResult>;
  execTool(call: ToolCall): Promise<ToolOutcome>;
  /** Raison lisible si l'action exige l'accord de l'utilisateur, sinon null. */
  needsConfirmation(call: ToolCall): string | null;
  toolLabel(name: string): string;
  emit(ev: AgentEvent): void;
  saveState(messages: ChatMessage[]): Promise<void>;
  isAborted(): boolean;
  maxIterations: number;
  taskId: string;
  visionEnabled?: boolean;
}

export type LoopStatus = "success" | "waiting" | "cancelled" | "blocked";
export interface LoopResult {
  status: LoopStatus;
  finalText: string;
  note?: string;
}

export const MAX_TOOL_OUTPUT = 12000;
export function clip(text: string, max = MAX_TOOL_OUTPUT): string {
  return text.length > max
    ? `${text.slice(0, max)}\n… [sortie tronquée : ${text.length - max} caractères de plus]`
    : text;
}

/** Appels d'outils du dernier message assistant restés sans réponse. */
export function unansweredCalls(messages: ChatMessage[]): ToolCall[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m) continue;
    if (m.role === "assistant") {
      const answered = new Set(
        messages
          .slice(i + 1)
          .filter((x) => x.role === "tool")
          .map((x) => x.tool_call_id),
      );
      return (m.tool_calls ?? []).filter((c) => !answered.has(c.id));
    }
    if (m.role === "user") return [];
  }
  return [];
}

async function runCalls(
  calls: ToolCall[],
  messages: ChatMessage[],
  deps: EngineDeps,
  decision: "approve" | "reject" | undefined,
): Promise<"ok" | "waiting" | "cancelled"> {
  const sensitive = calls
    .map((c) => ({ call: c, reason: deps.needsConfirmation(c) }))
    .filter((x): x is { call: ToolCall; reason: string } => x.reason !== null);
  if (sensitive.length > 0 && decision === undefined) {
    deps.emit({
      type: "confirm",
      taskId: deps.taskId,
      items: sensitive.map((s) => ({
        id: s.call.id,
        label: deps.toolLabel(s.call.function.name),
        reason: s.reason,
        args: clip(s.call.function.arguments, 1500),
      })),
    });
    return "waiting";
  }
  const refused = new Set(decision === "reject" ? sensitive.map((s) => s.call.id) : []);
  const images: string[] = [];
  for (const call of calls) {
    if (deps.isAborted()) return "cancelled";
    const label = deps.toolLabel(call.function.name);
    deps.emit({
      type: "tool_start",
      id: call.id,
      name: call.function.name,
      label,
      args: clip(call.function.arguments, 1500),
    });
    let outcome: ToolOutcome;
    if (refused.has(call.id)) {
      outcome = {
        ok: false,
        output:
          "Action refusée par l'utilisateur. Ne la retente pas sans nouvelle demande ; propose une autre voie ou arrête-toi.",
      };
    } else {
      try {
        outcome = await deps.execTool(call);
      } catch (e) {
        outcome = {
          ok: false,
          output: `Erreur de l'outil : ${e instanceof Error ? e.message : String(e)}`,
        };
      }
    }
    if (outcome.imageUrl && deps.visionEnabled) images.push(outcome.imageUrl);
    messages.push({ role: "tool", tool_call_id: call.id, content: clip(outcome.output) });
    deps.emit({
      type: "tool_end",
      id: call.id,
      ok: outcome.ok,
      summary: clip(outcome.output, 600),
    });
    await deps.saveState(messages);
  }
  if (images.length > 0) {
    messages.push({
      role: "user",
      content: [
        {
          type: "text",
          text: "Voici la ou les captures produites par l'outil ci-dessus. Analyse-les avant de continuer.",
        },
        ...images.map((url) => ({ type: "image_url" as const, image_url: { url } })),
      ],
    });
  }
  return "ok";
}

export async function runLoop(
  messages: ChatMessage[],
  tools: ToolDef[],
  deps: EngineDeps,
  decision?: "approve" | "reject",
): Promise<LoopResult> {
  const pending = unansweredCalls(messages);
  if (pending.length > 0) {
    const r = await runCalls(pending, messages, deps, decision);
    if (r === "waiting") return { status: "waiting", finalText: "" };
    if (r === "cancelled") return { status: "cancelled", finalText: "" };
  }
  for (let i = 0; i < deps.maxIterations; i++) {
    if (deps.isAborted()) return { status: "cancelled", finalText: "" };
    const res = await deps.callModel(messages, tools);
    if (deps.isAborted()) return { status: "cancelled", finalText: "" };
    const assistant: ChatMessage = { role: "assistant", content: res.content || null };
    if (res.toolCalls.length > 0) assistant.tool_calls = res.toolCalls;
    messages.push(assistant);
    await deps.saveState(messages);
    if (res.toolCalls.length === 0) return { status: "success", finalText: res.content };
    if (res.content.trim()) deps.emit({ type: "notice", message: res.content.trim() });
    const r = await runCalls(res.toolCalls, messages, deps, undefined);
    if (r === "waiting") return { status: "waiting", finalText: "" };
    if (r === "cancelled") return { status: "cancelled", finalText: "" };
  }
  return {
    status: "blocked",
    finalText: "",
    note: `Limite de ${deps.maxIterations} étapes atteinte pour cette exécution. Utilisez « Reprendre » pour continuer.`,
  };
}
