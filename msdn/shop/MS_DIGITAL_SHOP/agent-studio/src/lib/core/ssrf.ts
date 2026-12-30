// Protection SSRF pour tous les appels sortants déclenchés par un utilisateur ou un agent.
export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function isPrivateIPv4(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home",
  ".corp",
  ".intranet",
  ".test",
  ".invalid",
  ".onion",
];

export function isBlockedHostname(hostRaw: string): boolean {
  const host = hostRaw.toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (host.startsWith("[") || host.includes(":")) return true; // littéraux IPv6 refusés
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return isPrivateIPv4(host);
  if (/^[0-9.]+$/.test(host) || /^0x/i.test(host)) return true; // formes numériques exotiques
  if (host === "localhost" || !host.includes(".")) return true;
  return BLOCKED_SUFFIXES.some((s) => host.endsWith(s));
}

export function hostAllowed(host: string, allowed: string[]): boolean {
  const h = host.toLowerCase();
  return allowed.some((a) => {
    const d = a.toLowerCase().trim().replace(/^\*\./, "");
    return d.length > 0 && (h === d || h.endsWith(`.${d}`));
  });
}

export interface SafeUrlOptions {
  allowedHosts?: string[];
}

export function assertSafeUrl(raw: string, opts: SafeUrlOptions = {}): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("URL invalide.");
  }
  if (url.protocol !== "https:")
    throw new UnsafeUrlError("Seules les URL https:// sont autorisées.");
  if (url.username || url.password)
    throw new UnsafeUrlError("Les identifiants dans l'URL sont interdits.");
  if (url.port && url.port !== "443" && url.port !== "8443")
    throw new UnsafeUrlError("Port non autorisé.");
  if (isBlockedHostname(url.hostname))
    throw new UnsafeUrlError("Adresse interne ou réservée refusée.");
  if (
    opts.allowedHosts &&
    opts.allowedHosts.length > 0 &&
    !hostAllowed(url.hostname, opts.allowedHosts)
  ) {
    throw new UnsafeUrlError(`Domaine non autorisé pour ce connecteur : ${url.hostname}`);
  }
  return url;
}

/** Vérification DNS (DoH) : refuse un nom public qui pointe vers une adresse privée. Au mieux. */
export async function resolvesToPrivate(host: string, fetchImpl: FetchLike): Promise<boolean> {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return isPrivateIPv4(host);
  try {
    const res = await fetchImpl(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
      {
        headers: { accept: "application/dns-json" },
      },
    );
    if (!res.ok) return false;
    const json = (await res.json()) as { Answer?: { type: number; data: string }[] };
    return (json.Answer ?? []).some((a) => a.type === 1 && isPrivateIPv4(a.data));
  } catch {
    return false;
  }
}

export interface SafeFetchOptions extends SafeUrlOptions {
  fetchImpl?: FetchLike;
  maxRedirects?: number;
  timeoutMs?: number;
  checkDns?: boolean;
  signal?: AbortSignal;
}

export async function safeFetch(
  raw: string,
  init: RequestInit = {},
  opts: SafeFetchOptions = {},
): Promise<Response> {
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((i, n) => fetch(i, n));
  const maxRedirects = opts.maxRedirects ?? 3;
  let current = raw;
  let headers = new Headers(init.headers);
  let originHost = "";
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const url = assertSafeUrl(
      current,
      opts.allowedHosts ? { allowedHosts: opts.allowedHosts } : {},
    );
    if (opts.checkDns !== false && (await resolvesToPrivate(url.hostname, fetchImpl))) {
      throw new UnsafeUrlError("Ce nom de domaine pointe vers une adresse interne.");
    }
    if (hop === 0) originHost = url.hostname;
    else if (url.hostname !== originHost) {
      headers = new Headers(headers);
      headers.delete("authorization");
      headers.delete("x-api-key");
      headers.delete("cookie");
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30000);
    const onAbort = () => ctrl.abort();
    opts.signal?.addEventListener("abort", onAbort);
    let res: Response;
    try {
      res = await fetchImpl(url.toString(), {
        ...init,
        headers,
        redirect: "manual",
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return res;
      current = new URL(loc, url).toString();
      if (res.status === 303) init = { ...init, method: "GET", body: null };
      continue;
    }
    return res;
  }
  throw new UnsafeUrlError("Trop de redirections.");
}

export async function readLimitedText(
  res: Response,
  maxBytes = 2_000_000,
): Promise<{ text: string; truncated: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) return { text: "", truncated: false };
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.length > maxBytes) {
      chunks.push(value.slice(0, maxBytes - total));
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
    total += value.length;
  }
  const size = chunks.reduce((n, c) => n + c.length, 0);
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.length;
  }
  return { text: new TextDecoder().decode(all), truncated };
}
