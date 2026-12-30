// Alertes du téléphone pour la boutique : abonnements des appareils et envoi d'une alerte à un compte.
// Variables du Worker : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (secret), VAPID_SUBJECT (mailto:…).
// Sans elles, les notifications restent visibles dans la boutique mais aucune alerte téléphone n'est envoyée.
import { z } from "zod";

import type { FirebaseAdmin } from "./firebase-admin.server";
import { noticePushPayload } from "./notice-logic";
import { sendWebPush, type VapidKeys } from "./shop-webpush.server";

const SUBSCRIPTIONS = "msdn/v3/shop/pushSubscriptions";

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().max(2100),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/u),
    auth: z.string().regex(/^[A-Za-z0-9_-]{20,30}$/u),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

const storedSchema = z.record(z.string(), pushSubscriptionSchema.loose());

export function vapidKeys(): VapidKeys | null {
  const publicKey = (process.env["VAPID_PUBLIC_KEY"] ?? "").trim();
  const privateKey = (process.env["VAPID_PRIVATE_KEY"] ?? "").trim();
  const subject = (process.env["VAPID_SUBJECT"] ?? "").trim();
  if (
    !/^[A-Za-z0-9_-]{80,100}$/u.test(publicKey) ||
    !/^[A-Za-z0-9_-]{40,50}$/u.test(privateKey) ||
    !/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/u.test(subject)
  ) {
    return null;
  }
  return { publicKey, privateKey, subject };
}

async function endpointId(endpoint: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)),
  );
  return Array.from(digest.slice(0, 20), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function savePushSubscription(
  admin: FirebaseAdmin,
  uid: string,
  subscription: PushSubscriptionInput,
): Promise<void> {
  if (new URL(subscription.endpoint).protocol !== "https:") {
    throw new Error("Abonnement invalide");
  }
  const id = await endpointId(subscription.endpoint);
  await admin.patch(`${SUBSCRIPTIONS}/${uid}/${id}`, {
    endpoint: subscription.endpoint,
    keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
    createdAt: Date.now(),
  });
}

/** Envoie l'alerte à tous les appareils du compte. Ne lève jamais d'erreur : une alerte manquée ne bloque rien. */
export async function pushNoticeToUid(
  admin: FirebaseAdmin,
  uid: string,
  title: string,
  message: string,
  url = "/shop/?vue=notifications",
): Promise<number> {
  try {
    const vapid = vapidKeys();
    if (vapid === null || !/^[A-Za-z0-9_-]{1,128}$/u.test(uid)) {
      return 0;
    }
    const devices = await admin.read(`${SUBSCRIPTIONS}/${uid}`, storedSchema);
    if (devices === null) {
      return 0;
    }
    const payload = JSON.stringify(noticePushPayload(title, message, url));
    let sent = 0;
    const expired: Record<string, null> = {};
    await Promise.all(
      Object.entries(devices).map(async ([id, device]) => {
        try {
          const status = await sendWebPush(device, payload, vapid);
          if (status >= 200 && status < 300) {
            sent += 1;
          } else if (status === 404 || status === 410) {
            expired[id] = null;
          }
        } catch {
          // Appareil injoignable pour le moment : les autres appareils reçoivent quand même l'alerte.
        }
      }),
    );
    if (Object.keys(expired).length > 0) {
      await admin.patch(`${SUBSCRIPTIONS}/${uid}`, expired);
    }
    return sent;
  } catch {
    return 0;
  }
}
