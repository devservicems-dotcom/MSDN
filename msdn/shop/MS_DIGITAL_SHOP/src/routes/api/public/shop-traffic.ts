import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { firebaseAdmin, ShopError, shopResponse } from "@/lib/firebase-admin.server";
import { jsonValueSchema, productSchema, storeSchema } from "@/lib/shop-state";
import type { JsonObject } from "@/lib/shop-state";

const inputSchema = z.object({
  type: z.enum(["store", "product"]),
  id: z.string().trim().regex(/^[A-Za-z0-9_-]{1,128}$/u),
  session: z.string().trim().min(16).max(80),
}).strict();

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const Route = createFileRoute("/api/public/shop-traffic")({
  server: {
    handlers: {
      POST: async ({ request }) => shopResponse(async () => {
        const raw = await request.text();
        if (raw.length > 1200) throw new ShopError("Demande trop volumineuse.", 413);
        let body: unknown;
        try { body = JSON.parse(raw); } catch { throw new ShopError("Demande invalide.", 400); }
        const parsed = inputSchema.safeParse(body);
        if (!parsed.success) throw new ShopError("Événement de visite invalide.", 400);
        const admin = await firebaseAdmin();
        let sellerUid = "";
        let storeId = "";
        if (parsed.data.type === "store") {
          const store = await admin.read(`msdn/v3/shop/stores/${parsed.data.id}`, storeSchema);
          if (!store || !store.ownerUid || !["published", "active"].includes(store.status ?? "")) {
            return Response.json({ ok: true, tracked: false }, { headers: { "Cache-Control": "no-store" } });
          }
          sellerUid = store.ownerUid;
          storeId = parsed.data.id;
        } else {
          const product = await admin.read(`msdn/v3/shop/products/${parsed.data.id}`, productSchema);
          if (!product || !product.active || product.moderationStatus === "blocked" || !product.destinations.shop) {
            return Response.json({ ok: true, tracked: false }, { headers: { "Cache-Control": "no-store" } });
          }
          sellerUid = product.sellerUid;
          storeId = product.storeId ?? product.sellerUid;
          const store = await admin.read(`msdn/v3/shop/stores/${storeId}`, storeSchema);
          if (!store || !["published", "active"].includes(store.status ?? "")) {
            return Response.json({ ok: true, tracked: false }, { headers: { "Cache-Control": "no-store" } });
          }
        }
        const day = new Date().toISOString().slice(0, 10);
        const sessionKey = (await sha256(`${parsed.data.session}:${parsed.data.type}:${parsed.data.id}`)).slice(0, 40);
        const path = `msdn/v3/shop/traffic/${sellerUid}/${day}`;
        const result = await admin.transaction(
          path,
          (value) => {
            const parsedValue = z.record(z.string(), jsonValueSchema).safeParse(value);
            const state = (parsedValue.success ? parsedValue.data : {}) as JsonObject;
            if (state.seen === null || typeof state.seen !== "object" || Array.isArray(state.seen)) state.seen = {};
            if (state.products === null || typeof state.products !== "object" || Array.isArray(state.products)) state.products = {};
            return { state, encode: () => state };
          },
          (state) => {
            const seen = state.seen as JsonObject;
            if (typeof seen[sessionKey] === "number") return false;
            seen[sessionKey] = Date.now();
            const seenEntries = Object.entries(seen).filter((entry): entry is [string, number] => typeof entry[1] === "number");
            if (seenEntries.length > 10_000) {
              for (const [key] of seenEntries.sort((a, b) => a[1] - b[1]).slice(0, 2_000)) delete seen[key];
            }
            if (parsed.data.type === "store") state.storeViews = Number(state.storeViews ?? 0) + 1;
            else {
              state.productViews = Number(state.productViews ?? 0) + 1;
              const products = state.products as JsonObject;
              products[parsed.data.id] = Number(products[parsed.data.id] ?? 0) + 1;
            }
            state.updatedAt = Date.now();
            return true;
          },
        );
        return Response.json({ ok: true, tracked: result, storeId }, { headers: { "Cache-Control": "no-store" } });
      }, "Les statistiques de visite sont temporairement indisponibles."),
    },
  },
});
