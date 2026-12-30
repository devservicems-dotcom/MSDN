import { createServerStorageFacade } from "./storage-client.server";
import { getCloudflareEnv } from "./env.server";
import { createD1Client } from "./d1-client";
export function getD1Client(userId: string, isAdmin = false) {
  return createD1Client({
    db: getCloudflareEnv().DB,
    userId,
    isAdmin,
    storage: createServerStorageFacade(userId),
  });
}
export function getD1Admin(userId: string) {
  return createD1Client({
    db: getCloudflareEnv().DB,
    userId,
    isAdmin: true,
    trusted: true,
    storage: createServerStorageFacade(userId),
  });
}
