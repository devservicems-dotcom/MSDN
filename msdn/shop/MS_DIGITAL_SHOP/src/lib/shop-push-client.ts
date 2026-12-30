// Alertes du téléphone (boutique) : affichage système et abonnement de l'appareil.
// Le fichier /shop/sw.js gère les notifications et la consultation hors connexion.
import { z } from "zod";

import { postShop, shopPath } from "./shop-api-client";

const WORKER_URL = "/shop/sw.js";
const WORKER_SCOPE = "/shop/";

// Jamais dans les aperçus d'édition ni dans un cadre intégré : uniquement sur le site publié.
function workerAllowed(): boolean {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return false;
  }
  if (!import.meta.env.PROD || window.self !== window.top) {
    return false;
  }
  const host = window.location.hostname.toLowerCase();
  return !/(^|\.)(lovable\.app|lovableproject\.com|lovableproject-dev\.com|gpt-eng\.com|gptengineer\.run|lovable\.dev)$/u.test(
    host,
  );
}

async function worker(): Promise<ServiceWorkerRegistration | null> {
  if (!workerAllowed()) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration(WORKER_SCOPE);
    if (existing !== undefined && existing.active?.scriptURL.endsWith(WORKER_URL) === true) {
      return existing;
    }
    await navigator.serviceWorker.register(WORKER_URL, { scope: WORKER_SCOPE });
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

/** Affiche l'alerte dans la barre de notifications du téléphone (titre, texte, icône de la boutique). */
export async function showSystemNotice(title: string, body: string): Promise<void> {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") {
      return;
    }
    const options = {
      body,
      icon: "/shop/icons/icon-192.png",
      badge: "/shop/icons/badge-96.png",
      tag: "msds-notice",
      data: { url: "/shop/?vue=notifications" },
    };
    const registration = await worker();
    if (registration !== null) {
      await registration.showNotification(title, options);
      return;
    }
    const alert = new Notification(title, options);
    alert.addEventListener("click", () => {
      window.focus();
    });
  } catch {
    // Android refuse `new Notification` sans service worker : le message à l'écran suffit alors.
  }
}

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/gu, "+").replace(/_/gu, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export type PushSync = "enabled" | "local_only" | "refused" | "unsupported";

const configSchema = z.object({ publicKey: z.string() });

/**
 * Relie cet appareil au compte connecté pour recevoir les alertes même quand la boutique est fermée.
 * "local_only" : les alertes s'affichent seulement quand la boutique est ouverte.
 */
export async function syncPushSubscription(): Promise<PushSync> {
  if (typeof Notification === "undefined") {
    return "unsupported";
  }
  if (Notification.permission !== "granted") {
    return "refused";
  }
  const registration = await worker();
  if (registration === null || !("PushManager" in window)) {
    return "local_only";
  }
  try {
    const response = await fetch(shopPath("/api/public/shop-push"), { cache: "no-store" });
    const payload: unknown = await response.json();
    const config = configSchema.safeParse(payload);
    if (!config.success || config.data.publicKey === "") {
      return "local_only";
    }
    const publicKey = config.data.publicKey;
    let subscription = await registration.pushManager.getSubscription();
    if (subscription !== null && window.localStorage.getItem("msds_push_key") !== publicKey) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    });
    const saved = await postShop(
      "/api/public/shop-push",
      JSON.stringify({ subscription: subscription.toJSON() }),
      z.object({ ok: z.boolean() }),
    );
    if (!saved.sent || !saved.ok) {
      return "local_only";
    }
    window.localStorage.setItem("msds_push_key", publicKey);
    return "enabled";
  } catch {
    return "local_only";
  }
}
