import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

type AssetsEnvironment = {
  ASSETS?: {
    fetch: (request: Request) => Promise<Response> | Response;
  };
};

type RuntimeGlobals = typeof globalThis & {
  __MSDN_CF_ENV__?: unknown;
  // Nitro's Cloudflare module sets this before invoking its internal SSR renderer.
  __env__?: unknown;
};

function resolveRuntimeEnv(env: unknown): unknown {
  if (env && typeof env === "object") return env;
  const runtime = globalThis as RuntimeGlobals;
  return runtime.__MSDN_CF_ENV__ ?? runtime.__env__;
}

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

export async function serveGrowthAsset(request: Request, env: unknown): Promise<Response | undefined> {
  const url = new URL(request.url);
  const prefix = "/growth/";
  const isAsset =
    url.pathname.startsWith(`${prefix}assets/`) ||
    url.pathname.startsWith(`${prefix}icons/`) ||
    url.pathname === `${prefix}favicon.svg` ||
    url.pathname === `${prefix}manifest.webmanifest` ||
    url.pathname === `${prefix}sw.js`;
  if (!isAsset) return undefined;

  const assetPath = url.pathname.slice(prefix.length - 1);
  // Cloudflare's custom-domain asset matcher treats /growth/* as a physical
  // subdirectory, while the generated assets live at the Worker root. Read
  // the root files through the native Assets binding, without an HTTP loop.
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": new URL(request.url).origin,
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      },
    });
  }
  const runtimeEnv = resolveRuntimeEnv(env);
  const assets = runtimeEnv && typeof runtimeEnv === "object"
    ? (runtimeEnv as AssetsEnvironment).ASSETS
    : undefined;
  if (!assets) return new Response("Assets unavailable", { status: 503 });
  const upstream = await assets.fetch(
    new Request(new URL(assetPath, request.url), { method: request.method }),
  );
  const headers = new Headers(upstream.headers);
  headers.set("Access-Control-Allow-Origin", new URL(request.url).origin);
  headers.set("Vary", "Origin");
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const runtimeEnv = resolveRuntimeEnv(env);
      if (runtimeEnv) (globalThis as RuntimeGlobals).__MSDN_CF_ENV__ = runtimeEnv;
      const assetResponse = await serveGrowthAsset(request, runtimeEnv);
      if (assetResponse) return assetResponse;

      const handler = await getServerEntry();

      // Le domaine principal route /growth* vers ce Worker. Les pages SSR
      // doivent conserver /growth pour que le basepath TanStack reste cohérent;
      // seules les routes API compilées à la racine retirent ce préfixe.
      const serverUrl = new URL(request.url);
      const originalPath = serverUrl.pathname;
      // The login screen is the index route. Keep the common public aliases
      // working as well, because old bookmarks and platform links use
      // /login, /connexion, or /auth/login.
      const loginAliases = new Set([
        "/login",
        "/connexion",
        "/auth/login",
        "/growth/login",
        "/growth/connexion",
        "/growth/auth/login",
      ]);
      if (loginAliases.has(serverUrl.pathname)) {
        serverUrl.pathname = "/growth/";
      } else if (serverUrl.pathname === "/growth") {
        serverUrl.pathname = "/growth/";
      } else if (serverUrl.pathname === "/") {
        serverUrl.pathname = "/growth/";
      } else if (serverUrl.pathname.startsWith("/growth/api/")) {
        serverUrl.pathname = serverUrl.pathname.slice("/growth".length);
      }
      const serverRequest =
        serverUrl.pathname === originalPath ? request : new Request(serverUrl.toString(), request);

      const response = await handler.fetch(serverRequest, runtimeEnv, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);

      // SSR HTML contains the current fingerprinted JS/CSS filenames. Do not let
      // a browser or intermediary keep an old HTML shell after a new Worker deploy,
      // otherwise it can request chunks that no longer exist in the active version.
      const contentType = normalized.headers.get("content-type") ?? "";
      if (contentType.includes("text/html")) {
        const html = await normalized.text();
        // Keep every asset on the current origin. Cross-origin module scripts
        // from workers.dev were blocked by mobile browsers because the static
        // asset response did not include CORS headers, preventing hydration.
        const rewrittenHtml = html
          .replaceAll('href="/assets/', 'href="/growth/assets/')
          .replaceAll('src="/assets/', 'src="/growth/assets/')
          .replaceAll('href="/icons/', 'href="/growth/icons/')
          .replaceAll('src="/icons/', 'src="/growth/icons/')
          .replaceAll('href="/favicon.svg"', 'href="/growth/favicon.svg"')
          .replaceAll('href="/manifest.webmanifest"', 'href="/growth/manifest.webmanifest"')
          .replaceAll('src="/sw.js"', 'src="/growth/sw.js"');
        const headers = new Headers(normalized.headers);
        headers.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
        headers.set("Pragma", "no-cache");
        headers.set("Expires", "0");
        return new Response(rewrittenHtml, {
          status: normalized.status,
          statusText: normalized.statusText,
          headers,
        });
      }
      return normalized;
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
  async scheduled(_controller: unknown, env: unknown, _ctx: unknown) {
    (globalThis as typeof globalThis & { __MSDN_CF_ENV__?: unknown }).__MSDN_CF_ENV__ = env;
    const { runGrowthCron } = await import("./lib/growth/cron.server");
    return runGrowthCron();
  },
};
