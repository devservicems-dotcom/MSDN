import { z } from "zod";

import { firebaseConfig } from "./firebase";
import type { DecodedState, JsonObject, JsonValue } from "./shop-state";

export class ShopError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const PAYMENT_FALLBACK =
  "Service de paiement indisponible. Ne payez pas une seconde fois sans vérifier Mes achats.";

// Runs a public endpoint: only a ShopError message is meant for the caller, anything else gets the fallback.
export async function shopResponse(
  run: () => Promise<Response>,
  fallback = PAYMENT_FALLBACK,
): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    return Response.json(
      {
        message: error instanceof ShopError ? error.message : fallback,
      },
      {
        status: error instanceof ShopError ? error.status : 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}

const serviceAccountSchema = z.object({
  project_id: z.string(),
  client_email: z.string().min(1),
  private_key: z.string().min(1),
});
type ServiceAccount = z.infer<typeof serviceAccountSchema>;

function serviceAccount(): ServiceAccount {
  const raw = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] ?? "";
  if (raw === "") {
    throw new ShopError("Les paiements ne sont pas encore configurés.", 503);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ShopError("Le compte de service Firebase est illisible.", 503);
  }
  const account = serviceAccountSchema.safeParse(parsed);
  if (!account.success || account.data.project_id !== firebaseConfig.projectId) {
    throw new ShopError("Le compte de service Firebase doit appartenir au projet MSDN.", 503);
  }
  return account.data;
}

export function firebaseAdminConfigured(): boolean {
  return (process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] ?? "") !== "";
}

function base64Url(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (b) => String.fromCodePoint(b)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function encode(value: JsonObject): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

const tokenResponseSchema = z.object({ access_token: z.string().min(1) });

async function accessToken(): Promise<string> {
  const account = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/devstorage.read_only", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const binary = atob(
    account.private_key.replaceAll(/-----[^-]+-----/gu, "").replaceAll(/\s/gu, ""),
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(binary, (c) => c.codePointAt(0) ?? 0),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  );
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${base64Url(new Uint8Array(signature))}`,
    }),
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new ShopError("Firebase n’a pas autorisé la vérification du paiement.", 503);
  }
  const body: unknown = await response.json();
  const data = tokenResponseSchema.safeParse(body);
  if (!data.success) {
    throw new ShopError("Autorisation Firebase indisponible.", 503);
  }
  return data.data.access_token;
}

export interface FirebaseCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAnonymous: boolean;
}

const lookupSchema = z.object({
  users: z
    .array(
      z.object({
        localId: z.string(),
        email: z.string().optional(),
        emailVerified: z.boolean().optional(),
        phoneNumber: z.string().optional(),
        disabled: z.boolean().optional(),
        providerUserInfo: z.array(z.object({ providerId: z.string().optional() }).passthrough()).optional(),
      }),
    )
    .optional(),
});

export async function requireFirebaseUser(
  request: Request,
  options: { allowAnonymous?: boolean } = {},
): Promise<FirebaseCaller> {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/u)?.[1] ?? "";
  if (token === "") {
    throw new ShopError("Connectez-vous avant de continuer.", 401);
  }
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseConfig.apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: token }),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) {
    throw new ShopError("Votre session a expiré. Reconnectez-vous.", 401);
  }
  const body: unknown = await response.json();
  const data = lookupSchema.safeParse(body);
  const user = data.success ? data.data.users?.[0] : undefined;
  if (
    user === undefined ||
    user.disabled === true ||
    !/^[A-Za-z0-9_-]{1,128}$/u.test(user.localId)
  ) {
    throw new ShopError("Compte indisponible.", 403);
  }
  const email = user.email ?? "";
  const providers = user.providerUserInfo ?? [];
  const isAnonymous = email === "" && (user.phoneNumber ?? "") === "" && providers.every((provider) => provider.providerId === undefined || provider.providerId === "anonymous");
  if (user.emailVerified !== true && !(options.allowAnonymous === true && isAnonymous)) {
    throw new ShopError(
      "Vérifiez votre adresse e-mail avant d’utiliser cette fonction de MS CHOP.",
      403,
    );
  }
  return { uid: user.localId, email, emailVerified: user.emailVerified === true, isAnonymous };
}

/** Deletes an Auth account through the Admin Identity Toolkit API. Never expose this token to the browser. */
export async function deleteFirebaseUser(uid: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,128}$/u.test(uid)) {
    throw new ShopError("Compte invalide.", 400);
  }
  const token = await accessToken();
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/accounts:delete`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ localId: uid }),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) {
    throw new ShopError("Le compte Authentication n’a pas pu être supprimé.", 503);
  }
}

export interface FirebaseAdmin {
  /** The value at the path parsed by the schema, or null when nothing is stored there. */
  read: <T>(path: string, schema: z.ZodType<T>) => Promise<T | null>;
  patch: (path: string, data: JsonObject) => Promise<void>;
  /** Reads the path, applies the change, and writes it back only if nobody wrote in between. */
  transaction: <T, R>(
    path: string,
    decode: (raw: JsonValue) => DecodedState<T>,
    change: (state: T) => R,
  ) => Promise<R>;
  token: string;
}

const TRANSACTION_ATTEMPTS = 5;

function url(path: string): string {
  return `${firebaseConfig.databaseURL}/${path}.json`;
}

export async function firebaseAdmin(): Promise<FirebaseAdmin> {
  const token = await accessToken();
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  async function read<T>(path: string, schema: z.ZodType<T>): Promise<T | null> {
    const r = await fetch(url(path), {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) {
      throw new ShopError("Lecture Firebase indisponible.", 503);
    }
    const body: unknown = await r.json();
    if (body === null) {
      return null;
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new ShopError("Données de la boutique inattendues. Contactez l’assistance.", 503);
    }
    return parsed.data;
  }

  async function patch(path: string, data: JsonObject): Promise<void> {
    const r = await fetch(url(path), {
      method: "PATCH",
      headers,
      body: JSON.stringify(data),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) {
      throw new ShopError("Enregistrement Firebase indisponible.", 503);
    }
  }

  async function attempt<T, R>(
    path: string,
    decode: (raw: JsonValue) => DecodedState<T>,
    change: (state: T) => R,
    remaining: number,
  ): Promise<R> {
    if (remaining === 0) {
      throw new ShopError("La boutique est occupée. Réessayez sans payer une seconde fois.", 409);
    }
    const current = await fetch(url(path), {
      headers: { ...headers, "X-Firebase-ETag": "true" },
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!current.ok) {
      throw new ShopError("La commande ne peut pas être vérifiée.", 503);
    }
    const etag = current.headers.get("etag") ?? "";
    if (etag === "") {
      throw new ShopError("Vérification transactionnelle indisponible.", 503);
    }
    const body: JsonValue = z.custom<JsonValue>().parse(await current.json());
    const decoded = decode(body ?? {});
    const result = change(decoded.state);
    const write = await fetch(url(path), {
      method: "PUT",
      headers: { ...headers, "if-match": etag },
      body: JSON.stringify(decoded.encode()),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (write.ok) {
      return result;
    }
    if (write.status !== 412) {
      throw new ShopError("La commande n’a pas pu être enregistrée.", 503);
    }
    return attempt(path, decode, change, remaining - 1);
  }

  function transaction<T, R>(
    path: string,
    decode: (raw: JsonValue) => DecodedState<T>,
    change: (state: T) => R,
  ): Promise<R> {
    return attempt(path, decode, change, TRANSACTION_ATTEMPTS);
  }

  return { read, patch, transaction, token };
}

export async function webhookSignature(uid: string, id: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(serviceAccount().private_key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return base64Url(
    new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`msdn-shop:${uid}:${id}`)),
    ),
  );
}

export function constantTimeEqual(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    difference |= (a.codePointAt(i) ?? 0) ^ (b.codePointAt(i) ?? 0);
  }
  return difference === 0;
}
