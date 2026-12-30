// CORS strict pour les routes API du Worker Membres.
// Les seules origines navigateur autorisées sont les deux applications MSDN
// officielles, l'origine courante du Worker et les origines HTTPS ajoutées
// explicitement dans MSDN_ALLOWED_ORIGINS (séparées par des virgules).

const OFFICIAL_ORIGINS = [
  "https://msdigitalnetwork.site",
  "https://www.msdigitalnetwork.site",
  "https://msdn-membres.msdigitalnetwork.workers.dev",
  "https://msdn-fondateur.msdigitalnetwork.workers.dev",
];

function normalizeOrigin(value) {
  const raw = String(value || "").trim();
  if (!raw || raw === "null") return "";
  try {
    const parsed = new URL(raw);
    // Un en-tête Origin doit être une origine, pas une URL avec chemin.
    if (parsed.origin !== raw || parsed.username || parsed.password) return "";
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

export function memberCorsPolicy(request, requestUrl, env = {}) {
  const rawOrigin = request.headers.get("Origin");
  if (!rawOrigin) return { allowed: true, origin: "", headers: {} };

  const origin = normalizeOrigin(rawOrigin);
  const configured = String(env.MSDN_ALLOWED_ORIGINS || "")
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean);
  const allowedOrigins = new Set([
    ...OFFICIAL_ORIGINS,
    normalizeOrigin(requestUrl.origin),
    ...configured,
  ].filter(Boolean));

  if (!origin || !allowedOrigins.has(origin)) {
    return { allowed: false, origin: "", headers: { "vary": "Origin" } };
  }

  return {
    allowed: true,
    origin,
    headers: {
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "Authorization, Content-Type, Accept",
      "access-control-allow-methods": "POST, GET, OPTIONS",
      "vary": "Origin",
    },
  };
}
