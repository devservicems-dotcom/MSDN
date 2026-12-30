import { createServerStorageFacade } from "./cloudflare/storage-client.server";
import { getCloudflareEnv } from "./cloudflare/env.server";
import { getSessionUser } from "./cloudflare/auth.server";
import { createD1Client } from "./cloudflare/d1-client";
export type UserClient = ReturnType<typeof createD1Client>;
export interface AuthedRequest {
  db: UserClient;
  userId: string;
}
export async function authFromRequest(request: Request): Promise<AuthedRequest | null> {
  const user = await getSessionUser(request);
  if (!user) return null;
  return {
    db: createD1Client({
      db: getCloudflareEnv().DB,
      userId: user.id,
      isAdmin: user.isAdmin,
      storage: createServerStorageFacade(user.id),
    }),
    userId: user.id,
  };
}
