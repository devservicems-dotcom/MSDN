const SITEKEY = "0x4AAAAAAF6ShsQSx8PeHJBQ";
const ALLOWED_HOSTS = new Set([
  "msdn-fondateur.msdigitalnetwork.workers.dev",
  "msdn-membres.msdigitalnetwork.workers.dev"
]);
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});

export async function config(request) {
  if (request.method !== "GET") return json({ ok: false }, 405);
  const hostname = new URL(request.url).hostname;
  if (!ALLOWED_HOSTS.has(hostname)) return json({ ok: false }, 403);
  return json({ ok: true, enabled: Boolean(globalThis.process?.env?.TURNSTILE_SECRET), sitekey: SITEKEY, mode: "managed" });
}

export async function verify(request) {
  if (request.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  const url = new URL(request.url);
  if (!ALLOWED_HOSTS.has(url.hostname)) return json({ ok: false }, 403);
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).hostname !== url.hostname) return json({ ok: false }, 403);
  const secret = globalThis.process?.env?.TURNSTILE_SECRET;
  if (!secret) return json({ ok: false, code: "TURNSTILE_NOT_CONFIGURED", message: "La protection anti-robot n'est pas encore configurée." }, 503);
  const body = await request.json().catch(() => ({}));
  const token = String(body.token || "");
  const action = String(body.action || "");
  if (!token || token.length > 2048 || !["login", "signup"].includes(action)) return json({ ok: false }, 400);
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        secret,
        response: token,
        remoteip: request.headers.get("CF-Connecting-IP") || ""
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) return json({ ok: false, message: "Vérification indisponible." }, 502);
    const result = await response.json();
    if (!result.success || result.action !== action || result.hostname !== url.hostname) {
      return json({ ok: false, message: "Vérification humaine refusée. Réessaie." }, 403);
    }
    return json({ ok: true, action, hostname: result.hostname });
  } catch {
    return json({ ok: false, message: "Vérification humaine indisponible." }, 502);
  }
}
