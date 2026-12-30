// Accès serveur à Firebase Realtime Database par l'API REST : compatible Cloudflare Workers.
// Le compte de service reste dans le secret FIREBASE_SERVICE_ACCOUNT_JSON, jamais dans le navigateur.
// Les fichiers ne passent plus par Firebase Storage : voir cloudinary.server.ts.
import { firebaseConfig } from "../firebase-config";

export class AppError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type Json = null | boolean | number | string | Array<Json> | { [key: string]: Json };
export type Doc = { [key: string]: Json };

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export function firebaseAdminConfigured(): boolean {
  return (process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] ?? "").trim() !== "";
}

function serviceAccount(): ServiceAccount {
  const raw = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] ?? "";
  if (raw.trim() === "") {
    throw new AppError(
      "Firebase n’est pas encore relié au serveur : ajoute le secret FIREBASE_SERVICE_ACCOUNT_JSON.",
      503,
      "FIREBASE_NOT_CONFIGURED",
    );
  }
  let parsed: Partial<ServiceAccount>;
  try {
    parsed = JSON.parse(raw) as Partial<ServiceAccount>;
  } catch {
    throw new AppError("Le secret FIREBASE_SERVICE_ACCOUNT_JSON est illisible.", 503, "FIREBASE_BAD_KEY");
  }
  if (!parsed.client_email || !parsed.private_key || !parsed.project_id) {
    throw new AppError("Le compte de service Firebase est incomplet.", 503, "FIREBASE_BAD_KEY");
  }
  if (parsed.project_id !== firebaseConfig.projectId) {
    throw new AppError(
      "Le compte de service doit appartenir au projet Firebase de MS DIGITAL NETWORK.",
      503,
      "FIREBASE_WRONG_PROJECT",
    );
  }
  return { project_id: parsed.project_id, client_email: parsed.client_email, private_key: parsed.private_key };
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const account = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const enc = (value: object) => base64Url(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({
    iss: account.client_email,
    scope:
      "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const pem = atob(account.private_key.replaceAll(/-----[^-]+-----/g, "").replaceAll(/\s/g, ""));
  const keyBytes = new Uint8Array(pem.length);
  for (let i = 0; i < pem.length; i += 1) keyBytes[i] = pem.charCodeAt(i);
  const key = await crypto.subtle.importKey(
    "pkcs8",
    keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${base64Url(new Uint8Array(signature))}`,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!response.ok || !body.access_token) {
    throw new AppError("Google a refusé le compte de service Firebase.", 503, "FIREBASE_AUTH_FAILED");
  }
  cachedToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return body.access_token;
}

// ---------- Realtime Database ----------
//
// Particularités de Realtime Database prises en charge ici :
// - elle n'enregistre ni `null`, ni tableau vide, ni objet vide, et transforme les tableaux en objets :
//   tout champ qui n'est pas un texte, un nombre ou un booléen est donc écrit sous forme de JSON
//   (préfixe JSON_MARK) et relu à l'identique ;
// - elle n'a pas de transaction REST : les écritures « seulement si rien n'a changé » utilisent l'en-tête
//   ETag / if-match (réponse 412 si un autre appel a modifié la donnée entre-temps).

const JSON_MARK = "~json~";
const COLLECTION = /^[a-z][a-z0-9_]{0,63}$/;
const ID = /^[A-Za-z0-9_-]{1,128}$/;

function encodeValue(value: Json | undefined): Json | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" || typeof value === "boolean") return value;
  return `${JSON_MARK}${JSON.stringify(value)}`;
}

export function encodeDoc(doc: Doc): { [key: string]: Json } {
  const out: { [key: string]: Json } = {};
  for (const [key, value] of Object.entries(doc)) {
    if (key === "id") continue;
    const encoded = encodeValue(value);
    if (encoded !== undefined) out[key] = encoded;
  }
  return out;
}

function decodeValue(value: unknown): Json {
  if (typeof value === "string" && value.startsWith(JSON_MARK)) {
    try {
      return JSON.parse(value.slice(JSON_MARK.length)) as Json;
    } catch {
      return value;
    }
  }
  if (value === undefined) return null;
  return value as Json;
}

export function decodeDoc(raw: unknown, id: string): Doc & { id: string } {
  const doc: Doc = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw as { [key: string]: unknown })) doc[key] = decodeValue(value);
  }
  return { ...doc, id };
}

function collectionName(collection: string): string {
  if (!COLLECTION.test(collection)) throw new AppError("Collection invalide.", 400, "BAD_COLLECTION");
  return collection;
}

function docId(id: string): string {
  if (!ID.test(id)) throw new AppError("Identifiant invalide.", 400, "BAD_ID");
  return id;
}

function databaseUrl(): string {
  const configured = (process.env["FIREBASE_DATABASE_URL"] ?? "").trim().replace(/\/+$/, "");
  const url = configured !== "" ? configured : firebaseConfig.databaseURL;
  if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(firebaseio\.com|firebasedatabase\.app)$/.test(url)) {
    throw new AppError(
      "FIREBASE_DATABASE_URL est invalide : mets l’adresse de ta Realtime Database (https://….firebaseio.com ou https://….firebasedatabase.app).",
      503,
      "RTDB_BAD_URL",
    );
  }
  return url;
}

async function dbFetch(path: string, init: RequestInit = {}, query = ""): Promise<Response> {
  const token = await accessToken();
  return fetch(`${databaseUrl()}/${path}.json${query}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
}

/** Sends a verified result to Member Worker for in-app, push and transactional e-mail fan-out. */
export async function sendMsdnNotificationEvent(
  firebaseIdToken: string,
  event: { title: string; message: string; eventId: string },
): Promise<void> {
  if (!firebaseIdToken || firebaseIdToken.length > 5000) return;
  // Les liaisons Cloudflare sont placées par src/server.ts à chaque requête ou tâche planifiée.
  const runtime = globalThis as typeof globalThis & { __MSDN_CF_ENV__?: unknown; __env__?: unknown };
  const member = ((runtime.__MSDN_CF_ENV__ ?? runtime.__env__ ?? {}) as { MEMBER?: { fetch(request: Request): Promise<Response> } }).MEMBER;
  if (!member || typeof member.fetch !== "function") {
    throw new AppError("Service de notifications Membres indisponible.", 503, "NOTIFICATION_SERVICE_UNAVAILABLE");
  }
  const response = await member.fetch(new Request("https://member-internal/fn/notification-event", {
    method: "POST",
    headers: { authorization: `Bearer ${firebaseIdToken}`, "content-type": "application/json" },
    body: JSON.stringify({ app: "MSDN AI Growth", title: String(event.title).slice(0, 120), message: String(event.message).slice(0, 400), eventId: String(event.eventId).slice(0, 120) }),
  }));
  if (!response.ok) throw new AppError("Événement de notification non enregistré.", 503, "NOTIFICATION_DELIVERY_FAILED");
}

export interface SharedAiProviderEntry {
  id: string;
  provider: string;
  name: string;
  key: string;
  model: string;
}

let sharedAiPoolCache: Array<SharedAiProviderEntry> | null = null;
let sharedAiPoolCacheUntil = 0;

/** Lit le coffre IA chiffré du Founder Center. Le secret maître n'est jamais envoyé au navigateur. */
export async function getSharedAiProviderEntries(force = false): Promise<Array<SharedAiProviderEntry>> {
  if (!force && sharedAiPoolCache && sharedAiPoolCacheUntil > Date.now()) return sharedAiPoolCache.map((row) => ({ ...row }));
  try {
    const response = await dbFetch("msdn/v3/secrets/ai-provider-pool");
    if (!response.ok) throw new Error(`Lecture du coffre IA impossible (${response.status}).`);
    const record = await response.json() as { iv?: string; data?: string } | null;
    const master = (process.env["SETTINGS_ENCRYPTION_KEY"] || process.env["SECRETS_ENCRYPTION_KEY"] || "").trim();
    if (!record?.iv || !record.data || master.length < 32) throw new Error("Coffre IA non configuré.");
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(master));
    const cryptoKey = await crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["decrypt"]);
    const decode = (value: string) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(record.iv) }, cryptoKey, decode(record.data));
    const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as { entries?: Array<Record<string, unknown>> };
    const allowed = new Set(["groq", "gemini", "openrouter", "openai", "anthropic", "xai", "mistral", "deepseek", "nvidia", "huggingface", "lovable"]);
    sharedAiPoolCache = (Array.isArray(parsed.entries) ? parsed.entries : [])
      .filter((row) => row && allowed.has(String(row.provider ?? "")) && row.enabled !== false && typeof row.key === "string" && row.key.length >= 8)
      .slice(0, 50)
      .map((row, index) => ({ id: String(row.id ?? `shared-${index}`), provider: String(row.provider), name: String(row.name ?? row.provider), key: String(row.key), model: String(row.model ?? "") }));
    sharedAiPoolCacheUntil = Date.now() + 12_000;
    return sharedAiPoolCache.map((row) => ({ ...row }));
  } catch (error) {
    console.warn("MSDN Growth: coffre IA partagé indisponible; utilisation des clés historiques.", String(error instanceof Error ? error.message : error).slice(0, 120));
    sharedAiPoolCache = [];
    sharedAiPoolCacheUntil = Date.now() + 5_000;
    return [];
  }
}


export interface GrowthAiPoolPublicEntry { id: string; provider: string; name: string; last4: string; model: string; enabled: boolean; }
const GROWTH_AI_PROVIDERS: Record<string, { label: string; model: string; testUrl: string; auth: "bearer" | "google" | "anthropic" }> = {
  groq: { label: "Groq", model: "openai/gpt-oss-120b", testUrl: "https://api.groq.com/openai/v1/models", auth: "bearer" },
  gemini: { label: "Google Gemini", model: "gemini-2.5-flash", testUrl: "https://generativelanguage.googleapis.com/v1beta/models", auth: "google" },
  openrouter: { label: "OpenRouter", model: "openrouter/auto", testUrl: "https://openrouter.ai/api/v1/models", auth: "bearer" },
  openai: { label: "OpenAI", model: "gpt-4.1-mini", testUrl: "https://api.openai.com/v1/models", auth: "bearer" },
  anthropic: { label: "Anthropic", model: "claude-3-5-haiku-latest", testUrl: "https://api.anthropic.com/v1/models?limit=1", auth: "anthropic" },
  xai: { label: "xAI / Grok", model: "grok-3-mini", testUrl: "https://api.x.ai/v1/models", auth: "bearer" },
  mistral: { label: "Mistral AI", model: "mistral-small-latest", testUrl: "https://api.mistral.ai/v1/models", auth: "bearer" },
  deepseek: { label: "DeepSeek", model: "deepseek-chat", testUrl: "https://api.deepseek.com/models", auth: "bearer" },
  nvidia: { label: "NVIDIA NIM", model: "meta/llama-3.3-70b-instruct", testUrl: "https://integrate.api.nvidia.com/v1/models", auth: "bearer" },
  huggingface: { label: "Hugging Face", model: "meta-llama/Llama-3.3-70B-Instruct", testUrl: "https://huggingface.co/api/whoami-v2", auth: "bearer" },
  lovable: { label: "Lovable AI Gateway", model: "google/gemini-2.5-flash", testUrl: "https://ai.gateway.lovable.dev/v1/models", auth: "bearer" },
};
function growthB64(bytes:Uint8Array):string{let v="";for(const b of bytes)v+=String.fromCharCode(b);return btoa(v)}
function growthUnb64(v:string):Uint8Array{return Uint8Array.from(atob(v),c=>c.charCodeAt(0))}
async function growthPoolKey():Promise<CryptoKey>{const master=(process.env["SETTINGS_ENCRYPTION_KEY"]||process.env["SECRETS_ENCRYPTION_KEY"]||"").trim();if(master.length<32)throw new AppError("Configure SETTINGS_ENCRYPTION_KEY ou SECRETS_ENCRYPTION_KEY (32 caractères minimum) sur le Worker Growth.",503,"AI_POOL_ENCRYPTION");const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(master));return crypto.subtle.importKey("raw",hash,{name:"AES-GCM"},false,["encrypt","decrypt"])}
async function readGrowthPool():Promise<Array<Record<string,unknown>>>{const r=await dbFetch("msdn/v3/secrets/ai-provider-pool");if(!r.ok)throw new AppError("Impossible de lire le coffre IA partagé.",503,"AI_POOL_READ");const rec=await r.json() as {iv?:string;data?:string}|null;if(!rec?.iv||!rec.data)return [];const pt=await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(growthUnb64(rec.iv))},await growthPoolKey(),new Uint8Array(growthUnb64(rec.data)));const parsed=JSON.parse(new TextDecoder().decode(pt)) as {entries?:Array<Record<string,unknown>>};return Array.isArray(parsed.entries)?parsed.entries:[]}
async function writeGrowthPool(entries:Array<Record<string,unknown>>):Promise<void>{const iv=crypto.getRandomValues(new Uint8Array(12));const data=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},await growthPoolKey(),new TextEncoder().encode(JSON.stringify({version:1,entries}))));const r=await dbFetch("msdn/v3/secrets/ai-provider-pool",{method:"PUT",body:JSON.stringify({iv:growthB64(iv),data:growthB64(data),last4:"****",updatedAt:Date.now()})});if(!r.ok)throw new AppError("Impossible d'enregistrer le coffre IA partagé.",503,"AI_POOL_WRITE")}
export async function getGrowthAiPoolPublic(): Promise<{ providers: Array<{ id: string; label: string; model: string }>; entries: Array<{ id: string; provider: string; name: string; last4: string; model: string; enabled: boolean }> }> {
  const rows = await readGrowthPool();
  return {
    providers: Object.entries(GROWTH_AI_PROVIDERS).map(([id, value]) => ({ id, label: value.label, model: value.model })),
    entries: rows
      .filter((row) => GROWTH_AI_PROVIDERS[String(row.provider)] && typeof row.key === "string")
      .slice(0, 50)
      .map((row, index) => ({
        id: String(row.id ?? `growth-${index}`),
        provider: String(row.provider),
        name: String(row.name ?? row.provider),
        last4: String(row.key).slice(-4),
        model: String(row.model ?? ""),
        enabled: row.enabled !== false,
      })),
  };
}

async function testGrowthAiProviderKey(provider: string, key: string): Promise<{ status: number; message: string }> {
  const spec = GROWTH_AI_PROVIDERS[provider];
  if (!spec) throw new AppError("Fournisseur non pris en charge.", 400, "AI_POOL_PROVIDER");
  const headers: Record<string, string> = { accept: "application/json" };
  if (spec.auth === "google") headers["x-goog-api-key"] = key;
  else if (spec.auth === "anthropic") {
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
  } else headers.authorization = `Bearer ${key}`;
  try {
    const response = await fetch(spec.testUrl, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    if (response.ok) return { status: response.status, message: "Clé acceptée par le fournisseur." };
    if (response.status === 429) return { status: 429, message: "Clé reconnue, quota actuellement limité. Elle est conservée comme clé de secours." };
    if ([404, 405].includes(response.status)) return { status: response.status, message: "Point de contrôle indisponible pour ce compte ; le test réel sera effectué à la première utilisation." };
    if (response.status === 403) {
      const body = await response.clone().text().catch(() => "");
      if (/permission denied on the service|permission_denied|service_disabled|api.{0,50}(has not been used|is disabled|not enabled)/i.test(body)) {
        throw new AppError(
          "Le projet Google n'autorise pas ce service (HTTP 403). Active Generative Language API dans le projet associé à cette clé et vérifie ses restrictions. Ce refus ne signifie pas forcément que la clé est mal copiée.",
          422,
          "AI_POOL_SERVICE_PERMISSION",
        );
      }
      throw new AppError("Accès refusé par le fournisseur (HTTP 403). Vérifie les autorisations, le projet et les restrictions de cette clé.", 422, "AI_POOL_PERMISSION");
    }
    if (response.status === 401) throw new AppError("Clé API refusée (HTTP 401). Vérifie la clé avant de l'enregistrer.", 422, "AI_POOL_BAD_KEY");
    throw new AppError(`Le test du fournisseur a échoué (HTTP ${response.status}).`, 502, "AI_POOL_TEST_FAILED");
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("Le fournisseur ne répond pas au test. Réessaie avec une connexion Internet stable.", 502, "AI_POOL_TEST_UNAVAILABLE");
  }
}

export async function mutateGrowthAiPool(payload: Record<string, unknown>): Promise<{ ok: true; message: string; status?: number }> {
  const rows = await readGrowthPool();
  const action = String(payload["poolAction"] ?? "");
  if (action === "add") {
    const provider = String(payload["provider"] ?? "").trim().toLowerCase();
    const key = String(payload["apiKey"] ?? "").trim();
    const name = String(payload["name"] ?? "").trim().slice(0, 80);
    const model = String(payload["model"] ?? "").trim().slice(0, 120);
    const spec = GROWTH_AI_PROVIDERS[provider];
    if (!spec || name.length < 2 || key.length < 8 || key.length > 4000 || /\s/.test(key)) {
      throw new AppError("Vérifie le fournisseur, le nom et la clé API.", 400, "AI_POOL_INPUT");
    }
    if (rows.length >= 50) throw new AppError("Maximum 50 connexions API.", 400, "AI_POOL_LIMIT");
    if (rows.some((row) => row.provider === provider && row.key === key)) throw new AppError("Cette clé est déjà enregistrée.", 409, "AI_POOL_DUPLICATE");
    const check = await testGrowthAiProviderKey(provider, key);
    rows.push({ id: newId(), provider, name, key, model: model || spec.model, enabled: true, createdAt: Date.now() });
    await writeGrowthPool(rows);
    sharedAiPoolCache = null;
    sharedAiPoolCacheUntil = 0;
    return { ok: true, message: check.message, status: check.status };
  }

  const id = String(payload["id"] ?? "");
  const index = rows.findIndex((row) => String(row.id) === id);
  if (index < 0) throw new AppError("Connexion introuvable.", 404, "AI_POOL_NOT_FOUND");
  if (action === "test") {
    const row = rows[index];
    if (!row || typeof row.key !== "string") throw new AppError("Clé de connexion invalide.", 400, "AI_POOL_KEY");
    const check = await testGrowthAiProviderKey(String(row.provider), row.key);
    return { ok: true, message: check.message, status: check.status };
  }
  if (action === "remove") rows.splice(index, 1);
  else if (action === "toggle") rows[index]!.enabled = payload["enabled"] === true;
  else if (action === "move") {
    const to = Number(payload["to"]);
    if (!Number.isInteger(to) || to < 0 || to >= rows.length) throw new AppError("Position invalide.", 400, "AI_POOL_POSITION");
    const [item] = rows.splice(index, 1);
    if (item) rows.splice(to, 0, item);
  } else throw new AppError("Action du pool inconnue.", 400, "AI_POOL_ACTION");
  await writeGrowthPool(rows);
  sharedAiPoolCache = null;
  sharedAiPoolCacheUntil = 0;
  return { ok: true, message: "Pool IA mis à jour." };
}

async function fail(response: Response, what: string): Promise<never> {
  const body = await response.text().catch(() => "");
  console.error(`Realtime Database ${what} [${response.status}]: ${body.slice(0, 400)}`);
  if (response.status === 401 || response.status === 403) {
    throw new AppError(
      "Realtime Database refuse l’accès : vérifie que le compte de service a le rôle « Firebase Realtime Database Admin » (ou « Firebase Admin ») dans le projet ms-digital-network.",
      503,
      "RTDB_FORBIDDEN",
    );
  }
  if (response.status === 404 || /instance|configured correctly/i.test(body)) {
    throw new AppError(
      "Realtime Database est introuvable : vérifie FIREBASE_DATABASE_URL et que la base est créée dans la Console Firebase.",
      503,
      "RTDB_MISSING",
    );
  }
  throw new AppError(`Realtime Database est indisponible (${what}).`, 503, "RTDB_ERROR");
}

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(15));
  return base64Url(bytes);
}

/** Toutes les données de MSDN AI GROWTH vivent sous ce nœud, à l'écart des autres applications. */
export const DB_ROOT = "msdn_ai_growth";

function path(collection: string, id?: string): string {
  const base = `${DB_ROOT}/${collectionName(collection)}`;
  return id === undefined ? base : `${base}/${docId(id)}`;
}

function num(value: Json | undefined): number {
  return typeof value === "number" ? value : 0;
}

/** Lit un document avec son jeton ETag (pour une écriture « seulement si inchangé »). */
async function readWithEtag(collection: string, id: string): Promise<{ raw: unknown; etag: string }> {
  const response = await dbFetch(path(collection, id), { headers: { "X-Firebase-ETag": "true" } });
  if (!response.ok) await fail(response, `lecture ${collection}`);
  const etag = response.headers.get("ETag") ?? "";
  return { raw: (await response.json()) as unknown, etag };
}

async function writeIfMatch(collection: string, id: string, data: { [key: string]: Json }, etag: string): Promise<boolean> {
  const response = await dbFetch(path(collection, id), {
    method: "PUT",
    headers: { "if-match": etag },
    body: JSON.stringify(data),
  });
  if (response.status === 412) return false;
  if (!response.ok) await fail(response, `écriture ${collection}`);
  return true;
}

export async function listDocs<T>(collection: string, limit = 300): Promise<Array<T>> {
  const response = await dbFetch(path(collection));
  if (!response.ok) await fail(response, `lecture ${collection}`);
  const data = (await response.json()) as { [id: string]: unknown } | null;
  const rows = Object.entries(data ?? {})
    .filter(([, value]) => value !== null && typeof value === "object")
    .map(([id, value]) => decodeDoc(value, id));
  // Les plus récents d'abord, comme avant (même ordre que l'ancienne requête sur createdAt).
  rows.sort((a, b) => num(b["createdAt"]) - num(a["createdAt"]));
  return rows.slice(0, limit) as unknown as Array<T>;
}

export async function getDoc<T>(collection: string, id: string): Promise<T | null> {
  const response = await dbFetch(path(collection, id));
  if (!response.ok) await fail(response, `lecture ${collection}`);
  const raw = (await response.json()) as unknown;
  if (raw === null || typeof raw !== "object") return null;
  return decodeDoc(raw, id) as unknown as T;
}

export async function setDoc(collection: string, id: string, data: Doc): Promise<void> {
  const response = await dbFetch(path(collection, id), { method: "PUT", body: JSON.stringify(encodeDoc(data)) });
  if (!response.ok) await fail(response, `écriture ${collection}`);
}

export async function updateDoc(collection: string, id: string, patch: Doc): Promise<void> {
  const encoded = encodeDoc(patch);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { raw, etag } = await readWithEtag(collection, id);
    if (raw === null || typeof raw !== "object") {
      throw new AppError("Cet élément n’existe plus.", 404, "NOT_FOUND");
    }
    if (await writeIfMatch(collection, id, { ...(raw as { [key: string]: Json }), ...encoded }, etag)) return;
  }
  throw new AppError("Realtime Database est occupée, réessaie dans un instant.", 503, "RTDB_BUSY");
}

/**
 * Réserve un document : la mise à jour n'aboutit que si le champ `status` vaut encore `expected`.
 * Sert à empêcher deux envois de la même publication. L'écriture est refusée par Realtime Database
 * (412) si le document a changé entre la lecture et l'écriture.
 */
export async function claimDoc(
  collection: string,
  id: string,
  expected: string,
  patch: Doc,
): Promise<boolean> {
  const { raw, etag } = await readWithEtag(collection, id);
  if (raw === null || typeof raw !== "object") return false;
  if ((raw as { [key: string]: unknown })["status"] !== expected) return false;
  return writeIfMatch(collection, id, { ...(raw as { [key: string]: Json }), ...encodeDoc(patch) }, etag);
}

/** Ajoute des montants à des champs numériques, de façon atomique, et rend leurs nouvelles valeurs. */
export async function incrementDoc(
  collection: string,
  id: string,
  increments: Record<string, number>,
): Promise<Record<string, number>> {
  const keys = Object.keys(increments);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { raw, etag } = await readWithEtag(collection, id);
    const current: { [key: string]: Json } =
      raw !== null && typeof raw === "object" ? { ...(raw as { [key: string]: Json }) } : {};
    const result: Record<string, number> = {};
    for (const key of keys) {
      result[key] = num(current[key]) + (increments[key] ?? 0);
      current[key] = result[key] as number;
    }
    if (await writeIfMatch(collection, id, current, etag)) return result;
  }
  throw new AppError("Realtime Database est occupée, réessaie dans un instant.", 503, "RTDB_BUSY");
}

export async function deleteDoc(collection: string, id: string): Promise<void> {
  const response = await dbFetch(path(collection, id), { method: "DELETE" });
  if (!response.ok && response.status !== 404) await fail(response, `suppression ${collection}`);
}

/** Copie en ArrayBuffer simple, accepté par fetch, Blob et WebCrypto. */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

const LOG_KEEP = 400;

export async function logActivity(
  action: string,
  detail: string,
  level: "info" | "success" | "error" = "info",
): Promise<void> {
  try {
    await setDoc("activity_logs", newId(), { action, detail: detail.slice(0, 500), level, createdAt: Date.now() });
    // Le journal ne grossit pas sans fin : on garde les LOG_KEEP entrées les plus récentes (de temps en temps).
    if (Math.random() < 0.05) {
      const rows = await listDocs<{ id: string }>("activity_logs", 5000);
      for (const row of rows.slice(LOG_KEEP)) await deleteDoc("activity_logs", row.id);
    }
  } catch (error) {
    console.error("activity log", error instanceof Error ? error.message : error);
  }
}
