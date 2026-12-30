import type { z } from "zod";

import { auth } from "./firebase";

// The shop is mounted below the shared MSDN domain, not at the domain root.
export function shopPath(path: string): string {
  return `/shop${path.startsWith("/") ? path : `/${path}`}`;
}

export type ShopReply<T> =
  | { sent: true; ok: boolean; status: number; data: T | null }
  | { sent: false; reason: "signed_out" | "network" };

// Sends a signed-in JSON request to one of the shop endpoints and reads the answer with the schema.
export async function postShop<T>(
  path: string,
  body: string,
  schema: z.ZodType<T>,
): Promise<ShopReply<T>> {
  const user = auth().currentUser;
  if (user === null) {
    return { sent: false, reason: "signed_out" };
  }
  try {
    const response = await fetch(shopPath(path), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${await user.getIdToken()}`,
      },
      body,
    });
    let data: T | null = null;
    try {
      const payload: unknown = await response.json();
      const parsed = schema.safeParse(payload);
      data = parsed.success ? parsed.data : null;
    } catch {
      // An answer without JSON carries no detail: the status alone decides.
    }
    return { sent: true, ok: response.ok, status: response.status, data };
  } catch {
    return { sent: false, reason: "network" };
  }
}
