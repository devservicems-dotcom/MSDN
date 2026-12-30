export function reportAppError(error: unknown, context: Record<string, unknown> = {}) {
  if (typeof console !== "undefined") console.error("MS AGENT STUDIO error", context, error);
}
