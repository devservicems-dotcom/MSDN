import { shopPath } from "@/lib/shop-api-client";

function sessionId(): string {
  const key = "msdn-shop-analytics-session";
  try {
    const existing = window.localStorage.getItem(key);
    if (existing && /^[A-Za-z0-9_-]{16,80}$/u.test(existing)) return existing;
    const created = crypto.randomUUID().replaceAll("-", "");
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    return crypto.randomUUID().replaceAll("-", "");
  }
}

export function trackShopView(type: "store" | "product", id: string): void {
  if (typeof window === "undefined" || !id) return;
  void fetch(shopPath("/api/public/shop-traffic"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, id, session: sessionId() }),
    keepalive: true,
  }).catch(() => undefined);
}
