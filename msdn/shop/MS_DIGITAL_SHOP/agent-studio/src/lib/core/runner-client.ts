// Client de l'environnement d'exécution distant (runner) : terminal, fichiers, navigateur.
import { readLimitedText, safeFetch, type FetchLike } from "./ssrf";

export interface RunnerTarget {
  baseUrl: string;
  token: string;
  fetchImpl?: FetchLike;
  /** Réservé aux tests automatisés : autorise un runner local. */
  unsafeAllowAnyHost?: boolean;
}
export interface RunnerCapabilities {
  exec?: boolean;
  ffmpeg?: boolean;
  browser?: boolean;
  interact?: boolean;
  node?: string | null;
  python?: string | null;
  version?: string;
}
export class RunnerError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function runnerCall<T = Record<string, unknown>>(
  t: RunnerTarget,
  path: string,
  body?: unknown,
  timeoutMs = 130000,
): Promise<T> {
  const url = `${t.baseUrl.replace(/\/+$/, "")}${path}`;
  const init: RequestInit = {
    method: body === undefined ? "GET" : "POST",
    headers: {
      authorization: `Bearer ${t.token}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
  let res: Response;
  if (t.unsafeAllowAnyHost) {
    res = await (t.fetchImpl ?? ((i, n) => fetch(i, n)))(url, init);
  } else {
    res = await safeFetch(url, init, {
      timeoutMs,
      ...(t.fetchImpl ? { fetchImpl: t.fetchImpl } : {}),
    });
  }
  const { text } = await readLimitedText(res, 30_000_000);
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* pas du JSON */
  }
  if (!res.ok) {
    const msg =
      typeof json === "object" && json !== null && "error" in json
        ? String((json as { error: unknown }).error)
        : text.slice(0, 200);
    throw new RunnerError(res.status, `Environnement d'exécution : ${msg} (HTTP ${res.status})`);
  }
  if (typeof json !== "object" || json === null)
    throw new RunnerError(502, "Réponse illisible de l'environnement d'exécution.");
  return json as T;
}

export function workspaceId(userId: string, projectId: string): string {
  return `${userId}_${projectId}`.replace(/[^a-zA-Z0-9_-]/g, "");
}

const RISKY = [
  /\brm\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)+/,
  /\bgit\s+push\b/,
  /\b(npm|pnpm|yarn|bun)\s+publish\b/,
  /\bwrangler\s+(deploy|publish|delete|secret)\b/,
  /\b(vercel|netlify|firebase|flyctl|fly)\s+deploy\b/,
  /\bcurl\b[^|]*\|\s*(ba)?sh\b/,
  /\bwget\b[^|]*\|\s*(ba)?sh\b/,
  /\bsudo\b/,
  /\bmkfs\b/,
  /\bdd\s+if=/,
  /\bshutdown\b|\breboot\b/,
  /\bchmod\s+-R\b/,
  /\bdocker\s+(push|rm|system\s+prune)\b/,
  /\bkubectl\s+(apply|delete)\b/,
  /\bssh\b|\bscp\b/,
  /:\(\)\s*\{/,
];
/** Raison pour laquelle une commande demande confirmation, ou null. */
export function riskyCommandReason(command: string): string | null {
  return RISKY.some((r) => r.test(command))
    ? "Commande sensible : suppression, publication, déploiement ou accès distant."
    : null;
}
