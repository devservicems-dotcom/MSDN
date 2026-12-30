// Connexion MSDN : Firebase vérifie le mot de passe; D1 ne conserve que l'identifiant Firebase lié.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireCloudflareAuth } from "@/integrations/cloudflare/auth-middleware";
import { getCloudflareEnv } from "./cloudflare/env.server";
import {
  FIREBASE_JWKS_URL,
  TokenError,
  verifyFirebaseIdToken,
  type Jwk,
} from "./core/firebase-token";
const tokenInput = z.object({ idToken: z.string().min(100).max(5000) });
async function verify(idToken: string) {
  const env = getCloudflareEnv();
  if (!env.MSDN_FIREBASE_WEB_API_KEY) throw new Error("Connexion MSDN non configurée.");
  const res = await fetch(FIREBASE_JWKS_URL, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error("Clés MSDN indisponibles.");
  const jwks = (await res.json()) as { keys?: Jwk[] };
  return verifyFirebaseIdToken(idToken, {
    projectId: env.MSDN_FIREBASE_PROJECT_ID || "ms-digital-network",
    getJwks: async () => jwks.keys ?? [],
  });
}
export const getMsdnConfig = createServerFn({ method: "GET" }).handler(async () => {
  const e = getCloudflareEnv();
  return {
    enabled: !!e.MSDN_FIREBASE_WEB_API_KEY,
    projectId: e.MSDN_FIREBASE_PROJECT_ID || "ms-digital-network",
    apiKey: e.MSDN_FIREBASE_WEB_API_KEY || "",
  };
});
export const msdnSignIn = createServerFn({ method: "POST" })
  .inputValidator((d) => tokenInput.parse(d))
  .handler(async () => ({
    ok: false as const,
    error: "Utilisez le bouton de connexion MSDN intégré.",
  }));
export const linkMsdn = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .inputValidator((d) => tokenInput.parse(d))
  .handler(async ({ data, context }) => {
    try {
      const identity = await verify(data.idToken);
      if (!identity.email || !identity.emailVerified)
        return { ok: false as const, error: "Votre e-mail MSDN doit être vérifié." };
      const env = getCloudflareEnv();
      const other = await env.DB.prepare("SELECT user_id FROM msdn_links WHERE firebase_uid=?")
        .bind(identity.uid)
        .first<any>();
      if (other && other.user_id !== context.userId)
        return { ok: false as const, error: "Ce compte MSDN est déjà lié à un autre membre." };
      const { error } = await context.db.from("msdn_links").upsert(
        {
          user_id: context.userId,
          firebase_uid: identity.uid,
          email: identity.email,
          linked_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );
      if (error) return { ok: false as const, error: "Liaison impossible." };
      return { ok: true as const, email: identity.email };
    } catch (e) {
      return {
        ok: false as const,
        error:
          e instanceof TokenError
            ? e.message
            : e instanceof Error
              ? e.message
              : "Jeton MSDN invalide.",
      };
    }
  });
export const unlinkMsdn = createServerFn({ method: "POST" })
  .middleware([requireCloudflareAuth])
  .handler(async ({ context }) => {
    await context.db.from("msdn_links").delete().eq("user_id", context.userId);
    return { ok: true as const };
  });
