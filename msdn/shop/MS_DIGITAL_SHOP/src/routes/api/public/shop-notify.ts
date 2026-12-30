import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { ADMIN_UID, effectivePrice } from "@/lib/shop-logic";
import { jsonValueSchema, productSchema, validEntry } from "@/lib/shop-state";

// Notifications d'événements : le serveur écrit l'entrée, le client ne peut pas écrire directement.
const EVENTS = {
  welcome: {
    title: "Bienvenue sur MS Digital Shop",
    message: "Votre compte est prêt. Parcourez le catalogue et achetez en toute sécurité.",
    once: true,
    adminOnly: false,
  },
  store_published: {
    title: "Boutique publiée",
    message: "Votre boutique est maintenant visible par tous les visiteurs.",
    once: false,
    adminOnly: false,
  },
  product_published: {
    title: "Produit publié",
    message: "Votre produit est enregistré et visible dans le catalogue.",
    once: false,
    adminOnly: false,
  },
  security_reset: {
    title: "Changement de mot de passe demandé",
    message:
      "Un lien de sécurité a été envoyé à votre adresse. Si ce n'est pas vous, sécurisez votre compte.",
    once: false,
    adminOnly: false,
  },
  report_resolved: {
    title: "Signalement traité",
    message: "Merci pour votre signalement. Il a été examiné par notre équipe.",
    once: false,
    adminOnly: true,
  },
  promotion_published: {
    title: "Une promotion est disponible",
    message: "Un produit que vous suivez est maintenant en promotion dans MS Digital Shop.",
    once: false,
    adminOnly: false,
  },
};

const requestSchema = z.object({
  event: z.enum([
    "welcome",
    "store_published",
    "product_published",
    "security_reset",
    "report_resolved",
    "promotion_published",
  ]),
  targetUid: z.string().optional(),
  productId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional(),
});

export const Route = createFileRoute("/api/public/shop-notify")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { firebaseAdmin, requireFirebaseUser, ShopError, shopResponse } =
          await import("@/lib/firebase-admin.server");
        return shopResponse(async () => {
          const user = await requireFirebaseUser(request);
          const raw = await request.text();
          if (raw.length > 500) {
            throw new ShopError("Demande trop volumineuse.");
          }
          let input: unknown;
          try {
            input = JSON.parse(raw);
          } catch {
            throw new ShopError("Demande invalide.");
          }
          const body = requestSchema.safeParse(input);
          if (!body.success) {
            throw new ShopError("Événement inconnu.");
          }
          const { event } = body.data;
          const def = EVENTS[event];
          if (def.adminOnly && user.uid !== ADMIN_UID) {
            throw new ShopError("Action réservée à l'administration.", 403);
          }
          const targetUid = def.adminOnly ? (body.data.targetUid ?? "") : user.uid;
          if (!/^[A-Za-z0-9_-]{1,128}$/u.test(targetUid)) {
            throw new ShopError("Destinataire invalide.");
          }

          const admin = await firebaseAdmin();
          if (event === "promotion_published") {
            const productId = body.data.productId ?? "";
            if (productId === "") throw new ShopError("Produit promotionnel manquant.");
            const rawProduct = await admin.read(`msdn/v3/shop/products/${productId}`, jsonValueSchema);
            const product = validEntry(rawProduct ?? undefined, productSchema);
            if (!product || product.sellerUid !== user.uid || !product.destinations.shop || !product.active || product.moderationStatus === "blocked") {
              throw new ShopError("Produit promotionnel non autorisé.", 403);
            }
            const salePrice = effectivePrice(product);
            if (!(salePrice > 0 && salePrice < product.price)) {
              throw new ShopError("Aucune promotion active sur ce produit.");
            }
            const rawFavorites = await admin.read("msdn/v3/shop/favorites", jsonValueSchema);
            const favoriteRoot = rawFavorites && typeof rawFavorites === "object" && !Array.isArray(rawFavorites) ? rawFavorites : {};
            const recipients = Object.entries(favoriteRoot)
              .filter(([uid, value]) => uid !== user.uid && /^[A-Za-z0-9_-]{1,128}$/u.test(uid) && value !== null && typeof value === "object" && !Array.isArray(value) && Object.prototype.hasOwnProperty.call(value, productId) && (value as Record<string, unknown>)[productId] !== null && (value as Record<string, unknown>)[productId] !== false)
              .map(([uid]) => uid)
              .slice(0, 250);
            const now = Date.now();
            const title = "Promotion : " + product.title.slice(0, 100);
            const message = `Un produit que vous suivez est en promotion (${salePrice.toLocaleString("fr-FR")} FCFA) dans MS Digital Shop.`;
            const { pushNoticeToUid } = await import("@/lib/shop-push.server");
            await Promise.all(recipients.map(async (uid) => {
              const noticeId = `promo-${product.id}-${String(product.updatedAt ?? now)}`;
              const notice = { title, message, read: false, createdAt: now, productId: product.id, source: "promotion", url: `/shop/?produit=${encodeURIComponent(product.id)}` };
              await admin.patch(`msdn/v3/shop/notifications/${uid}/${noticeId}`, notice);
              try { await pushNoticeToUid(admin, uid, title, message, `/shop/?produit=${encodeURIComponent(product.id)}`); } catch { /* In-app notice stays available even without push credentials. */ }
            }));
            return Response.json({ ok: true, notified: recipients.length });
          }
          const id = def.once ? `${event}-${targetUid}` : crypto.randomUUID();
          const path = `msdn/v3/shop/notifications/${targetUid}/${id}`;
          if (def.once && (await admin.read(path, jsonValueSchema)) !== null) {
            return Response.json({ ok: true, skipped: true });
          }
          const createdAt = Date.now();
          const notice = { title: def.title, message: def.message, read: false, createdAt, url: "/shop/?vue=notifications", source: "shop" };
          await admin.patch(path, notice);
          const { pushNoticeToUid } = await import("@/lib/shop-push.server");
          await pushNoticeToUid(admin, targetUid, def.title, def.message, "/shop/?vue=notifications");
          // Security reset already sends a dedicated signed-link email. Promotions remain push-only
          // until a separate, explicit marketing-email opt-in is implemented.
          if (event !== "security_reset") {
            await admin.patch(`msdn/v3/notificationEmailQueue/${targetUid}/${id}`, {
              app: "MS CHOP", title: def.title, message: def.message,
              url: "/shop/?vue=notifications", eventId: id, status: "pending",
              attempts: 0, nextAttemptAt: createdAt, createdAt,
            }).catch(() => {});
          }
          return Response.json({ ok: true });
        }, "Notification non envoyée.");
      },
    },
  },
});
