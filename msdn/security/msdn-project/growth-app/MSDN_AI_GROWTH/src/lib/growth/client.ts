// Côté navigateur : connexion Firebase du Fondateur et appels au serveur avec son jeton.
import type { Auth, User } from "firebase/auth";

import { firebaseConfig } from "../firebase-config";

let authPromise: Promise<Auth> | null = null;

export function getAuthClient(): Promise<Auth> {
  authPromise ??= (async () => {
    const { getApps, initializeApp } = await import("firebase/app");
    const { browserLocalPersistence, getAuth, setPersistence } = await import("firebase/auth");
    const app = getApps()[0] ?? initializeApp(firebaseConfig);
    const auth = getAuth(app);
    await setPersistence(auth, browserLocalPersistence).catch(() => undefined);
    return auth;
  })();
  return authPromise;
}

export async function watchUser(callback: (user: User | null) => void): Promise<() => void> {
  const auth = await getAuthClient();
  const { onAuthStateChanged } = await import("firebase/auth");
  return onAuthStateChanged(auth, callback);
}

export async function signIn(email: string, password: string): Promise<void> {
  const auth = await withTimeout(
    getAuthClient(),
    10_000,
    "Firebase ne répond pas. Vérifie Internet puis réessaie.",
  );
  const { signInWithEmailAndPassword } = await import("firebase/auth");
  await withTimeout(
    signInWithEmailAndPassword(auth, email, password),
    15_000,
    "La connexion Firebase est trop longue. Vérifie Internet puis réessaie.",
  );
}

async function withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = Object.assign(new Error(message), { code: "auth/timeout" });
      reject(error);
    }, milliseconds);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function signOutFounder(): Promise<void> {
  const auth = await getAuthClient();
  const { signOut } = await import("firebase/auth");
  await signOut(auth);
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function token(): Promise<string> {
  const auth = await getAuthClient();
  const user = auth.currentUser;
  if (!user) throw new ApiError("Connecte-toi avec le compte Fondateur.", "UNAUTHENTICATED", 401);
  return user.getIdToken();
}

async function parse<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as { ok?: boolean; data?: T; message?: string; code?: string } | null;
  if (!response.ok || !body?.ok) {
    throw new ApiError(body?.message ?? "Le serveur n’a pas répondu. Réessaie.", body?.code ?? "ERROR", response.status);
  }
  return body.data as T;
}

export async function api<T>(action: string, payload: object = {}): Promise<T> {
  const response = await fetch("/growth/api/app", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
    body: JSON.stringify({ action, payload }),
  });
  return parse<T>(response);
}

export interface UploadResult {
  id: string;
  stored: boolean;
  storageError: string;
  textLength: number;
  entries: Array<string>;
  ignored: Array<string>;
}

export async function uploadFile(file: File, onProgress?: (percent: number) => void): Promise<UploadResult> {
  const authorization = `Bearer ${await token()}`;
  const base = "/growth/api/upload";
  const sendJson = async <T,>(action: string, payload: object): Promise<T> => {
    const response = await fetch(`${base}?action=${action}`, {
      method: "POST",
      headers: { Authorization: authorization, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    return parse<T>(response);
  };
  const started = await sendJson<{ sessionId: string; partSize: number; totalParts: number }>("begin", {
    fileName: file.name,
    mime: file.type || "application/octet-stream",
    sizeBytes: file.size,
  });
  try {
    for (let partNumber = 1, offset = 0; offset < file.size; partNumber += 1, offset += started.partSize) {
      const chunk = file.slice(offset, Math.min(file.size, offset + started.partSize));
      const response = await fetch(`${base}?action=part&sessionId=${encodeURIComponent(started.sessionId)}&partNumber=${partNumber}`, {
        method: "POST",
        headers: { Authorization: authorization, "Content-Type": "application/octet-stream" },
        body: chunk,
        cache: "no-store",
      });
      const result = await parse<{ etag: string; partNumber: number }>(response);
      onProgress?.(Math.min(99, Math.round((offset + chunk.size) / file.size * 100)));
    }
    const completed = await sendJson<UploadResult & { extractionSkipped?: boolean }>("complete", { sessionId: started.sessionId });
    onProgress?.(100);
    return completed;
  } catch (error) {
    await sendJson<{ aborted: boolean }>("abort", { sessionId: started.sessionId }).catch(() => undefined);
    throw error;
  }
}

export type ChatEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; label: string; ok: boolean }
  | { type: "error"; message: string };

export async function chatStream(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch("/growth/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!response.ok || !response.body) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(body?.message ?? "L’assistant n’a pas pu répondre.", "ERROR", response.status);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf("\n");
    while (index !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line !== "") {
        try {
          onEvent(JSON.parse(line) as ChatEvent);
        } catch {
          // ligne incomplète ignorée
        }
      }
      index = buffer.indexOf("\n");
    }
  }
}

export function authErrorMessage(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";
  if (code === "auth/timeout" && error instanceof Error) return error.message;
  if (/invalid-credential|invalid-login-credentials|wrong-password|user-not-found|invalid-email/.test(code))
    return "E-mail ou mot de passe incorrect. Utilise le compte Fondateur et le mot de passe défini dans Firebase Authentication.";
  if (/operation-not-allowed/.test(code))
    return "La connexion par e-mail et mot de passe n’est pas activée dans Firebase Authentication.";
  if (/unauthorized-domain|app-not-authorized/.test(code))
    return "Ce domaine n’est pas autorisé dans Firebase Authentication. Ajoute msdigitalnetwork.site aux domaines autorisés.";
  if (/invalid-api-key|configuration-not-found/.test(code))
    return "La configuration Firebase de MSDN AI Growth est invalide. Vérifie le projet Firebase configuré.";
  if (/too-many-requests/.test(code)) return "Trop de tentatives. Attends quelques minutes.";
  if (/network-request-failed/.test(code)) return "Connexion internet indisponible.";
  if (/user-disabled/.test(code)) return "Ce compte est désactivé.";
  return "Connexion impossible. Réessaie.";
}
