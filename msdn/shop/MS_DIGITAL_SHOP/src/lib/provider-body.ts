// Lecture tolérante d'une réponse de fournisseur de paiement. Le serveur peut précéder le JSON
// d'une marque d'ordre d'octets ou d'un avertissement, ou l'encoder deux fois : une lecture
// stricte donnait alors une réponse vide, sans référence ni page de code OTP.

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function tryParse(value: string): unknown {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed;
  } catch {
    return undefined;
  }
}

function looksLikeJson(value: string): boolean {
  return value.length > 1 && value.length < 20_000 && /^[{[]/u.test(value) && /[}\]]$/u.test(value);
}

// A field such as dataTransaction sometimes arrives as JSON text instead of an object.
function expand(value: unknown, depth: number): unknown {
  if (depth > 4) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => expand(item, depth + 1));
  }
  if (!isRecord(value)) {
    return value;
  }
  const result: JsonRecord = {};
  for (const [key, item] of Object.entries(value)) {
    const trimmed = typeof item === "string" ? item.trim() : "";
    const nested = looksLikeJson(trimmed) ? tryParse(trimmed) : undefined;
    result[key] =
      typeof nested === "object" && nested !== null
        ? expand(nested, depth + 1)
        : expand(item, depth + 1);
  }
  return result;
}

function asRecord(value: unknown): JsonRecord | undefined {
  let current = value;
  for (let i = 0; i < 2 && typeof current === "string"; i += 1) {
    current = tryParse(current);
  }
  if (!isRecord(current)) {
    return undefined;
  }
  const expanded = expand(current, 0);
  return isRecord(expanded) ? expanded : undefined;
}

/** The JSON object a provider sent, or undefined when the body holds none. */
export function parseProviderBody(raw: string): Record<string, unknown> | undefined {
  const body = raw.replace(/^\uFEFF+/u, "").trim();
  if (body === "") {
    return undefined;
  }
  const direct = asRecord(tryParse(body));
  if (direct !== undefined) {
    return direct;
  }
  const end = body.lastIndexOf("}");
  let start = body.indexOf("{");
  for (let tries = 0; start !== -1 && start < end && tries < 25; tries += 1) {
    const found = asRecord(tryParse(body.slice(start, end + 1)));
    if (found !== undefined && Object.keys(found).length > 0) {
      return found;
    }
    start = body.indexOf("{", start + 1);
  }
  return undefined;
}

/** A provider reference is only ever sent back as a value, so encoded identifiers are accepted. */
export function usableProviderReference(value: string): boolean {
  return /^[A-Za-z0-9:_./+=#@|-]{1,200}$/u.test(value) && !/^https?:/iu.test(value);
}

/**
 * Nettoie le lien de la page OTP renvoyé par KomiPay : barres échappées, &amp;, lien sans
 * protocole ou relatif. Un lien komipay.com en http est repassé en https.
 */
export function normalizeProviderUrl(value: string): string {
  let raw = value
    .trim()
    .replaceAll("\\/", "/")
    .replaceAll(/&amp;/giu, "&")
    .replaceAll(/^["'<\s]+|["'>\s]+$/gu, "");
  if (raw === "" || /[\s<>"]/u.test(raw)) {
    return "";
  }
  if (raw.startsWith("//")) {
    raw = `https:${raw}`;
  } else if (raw.startsWith("/")) {
    raw = `https://www.komipay.com${raw}`;
  } else if (/^(?:www\.)?komipay\.com\b/iu.test(raw)) {
    raw = `https://${raw}`;
  } else if (/^http:\/\/(?:[a-z0-9-]+\.)*komipay\.com(?:\/|$|\?)/iu.test(raw)) {
    raw = raw.replace(/^http:/iu, "https:");
  }
  return raw;
}

/** Un lien https://…komipay.com cité dans un texte, par exemple dans le message de KomiPay. */
export function providerUrlInText(value: string): string {
  const found = /https:\/\/(?:[a-z0-9-]+\.)*komipay\.com\/[^\s"'<>\\]+/iu.exec(
    value.replaceAll("\\/", "/"),
  );
  return found === null ? "" : found[0].replace(/[.,;)]+$/u, "");
}
