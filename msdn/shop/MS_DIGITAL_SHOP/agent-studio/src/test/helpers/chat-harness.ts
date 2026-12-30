// Banc d'essai du chat : vraie base SQLite, vrai routeur, vraie boucle d'agent ; seul le fournisseur IA (réseau) est simulé.
import { createD1Client } from "@/lib/cloudflare/d1-client";
import { runChat, type ChatInput } from "@/lib/chat-run.server";
import type { AgentEvent } from "@/lib/core/engine";
import { createTestD1, seedUser, type TestD1 } from "./d1-shim";

export const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export interface Env {
  d1: TestD1;
  db: any;
  auth: { db: any; userId: string };
  userId: string;
}

export function makeEnv(opts: { admin?: boolean } = {}): Env {
  const d1 = createTestD1();
  seedUser(d1, USER, "membre@test.io", { admin: opts.admin ?? false });
  const db = createD1Client({ db: d1 as any, userId: USER, isAdmin: opts.admin ?? false });
  return { d1, db, auth: { db, userId: USER }, userId: USER };
}

export async function addConnection(
  env: Env,
  c: { provider?: string; name?: string; billing_mode?: string; base_url?: string | null } = {},
): Promise<string> {
  const r = await env.db
    .from("provider_connections")
    .insert({
      provider: c.provider ?? "openai",
      name: c.name ?? "Connexion test",
      billing_mode: c.billing_mode ?? "paid",
      base_url: c.base_url ?? null,
    })
    .select("id")
    .single();
  return r.data.id;
}
export async function addModel(
  env: Env,
  connectionId: string,
  m: {
    model_id: string;
    capabilities?: string[];
    is_free?: boolean | null;
    pricing?: unknown;
    context_length?: number;
  },
): Promise<string> {
  const r = await env.db
    .from("provider_models")
    .insert({
      connection_id: connectionId,
      model_id: m.model_id,
      capabilities: m.capabilities ?? ["text", "tools"],
      capabilities_source: "api",
      is_free: m.is_free ?? null,
      pricing: m.pricing ?? null,
      context_length: m.context_length ?? 128000,
    })
    .select("id")
    .single();
  return r.data.id;
}
export async function addAgent(env: Env, a: Record<string, unknown> = {}): Promise<string> {
  const r = await env.db
    .from("agents")
    .insert({ name: "Agent test", tools: [], routing_strategy: "auto", ...a })
    .select("id")
    .single();
  if (!r.data) throw new Error(r.error?.message);
  return r.data.id;
}
export async function addConversation(env: Env, agentId: string): Promise<string> {
  const r = await env.db.from("conversations").insert({ agent_id: agentId }).select("id").single();
  return r.data.id;
}
export async function setFreeOnly(env: Env, on: boolean): Promise<void> {
  await env.db
    .from("user_settings")
    .update({ free_only: on, spend_cap_usd: on ? 0 : 100 })
    .eq("user_id", env.userId);
}

export interface FakeReq {
  url: string;
  body: any;
  headers: Headers;
}
export type FakeHandler = (req: FakeReq) => Response | Promise<Response>;
const realFetch = globalThis.fetch;
export function installFakeFetch(handler: FakeHandler): { calls: FakeReq[] } {
  const calls: FakeReq[] = [];
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input);
    if (url.includes("cloudflare-dns.com"))
      return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    const req = {
      url,
      body: init?.body ? JSON.parse(String(init.body)) : null,
      headers: new Headers(init?.headers),
    };
    calls.push(req);
    return handler(req);
  }) as typeof fetch;
  return { calls };
}
export const restoreFetch = (): void => {
  globalThis.fetch = realFetch;
};

export function chatReply(
  content: string,
  toolCalls?: { name: string; args: unknown }[],
): Response {
  return Response.json({
    id: "chatcmpl-test",
    choices: [
      {
        index: 0,
        finish_reason: toolCalls ? "tool_calls" : "stop",
        message: {
          role: "assistant",
          content,
          ...(toolCalls
            ? {
                tool_calls: toolCalls.map((t, i) => ({
                  id: `call_${i}_${Math.random().toString(36).slice(2, 7)}`,
                  type: "function",
                  function: { name: t.name, arguments: JSON.stringify(t.args) },
                })),
              }
            : {}),
        },
      },
    ],
    usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 },
  });
}

export async function chat(
  env: Env,
  input: Omit<ChatInput, "conversationId"> & { conversationId: string },
): Promise<{
  events: AgentEvent[];
  status: string | null;
  text: string | null;
  error: string | null;
}> {
  const events: AgentEvent[] = [];
  await runChat(
    env.auth as any,
    input as ChatInput,
    (e) => events.push(e),
    () => false,
    new AbortController().signal,
  );
  const done = events.find((e) => e.type === "done") as
    Extract<AgentEvent, { type: "done" }> | undefined;
  const text = events.find((e) => e.type === "text") as
    Extract<AgentEvent, { type: "text" }> | undefined;
  const err = events.find((e) => e.type === "error") as
    Extract<AgentEvent, { type: "error" }> | undefined;
  return {
    events,
    status: done?.status ?? null,
    text: text?.content ?? null,
    error: err?.message ?? null,
  };
}
