import { createServerStorageFacade } from "./storage-client.server";
import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { getCloudflareEnv } from "./env.server";
import { getSessionUser } from "./auth.server";
import { createD1Client } from "./d1-client";

export const requireCloudflareAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const request = getRequest();
    if (!request) throw new Error("Non authentifié.");
    const user = await getSessionUser(request);
    if (!user) throw new Error("Session expirée. Connectez-vous de nouveau.");
    const env = getCloudflareEnv();
    const db = createD1Client({
      db: env.DB,
      userId: user.id,
      isAdmin: user.isAdmin,
      storage: createServerStorageFacade(user.id),
    });
    return next({
      context: { db, userId: user.id, claims: { sub: user.id, email: user.email }, user },
    });
  },
);
