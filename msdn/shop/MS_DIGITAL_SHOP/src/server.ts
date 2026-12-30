import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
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

// Crawlers and AI assistants may read every public page; private API routes stay excluded.
const SHOP_BOTS = ["Googlebot", "Bingbot", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot", "Applebot-Extended", "meta-externalagent", "DuckDuckBot", "CCBot"];
const SHOP_PRIVATE = "Disallow: /shop/api/\nDisallow: /shop/admin\n";
const SHOP_ROBOTS = `User-agent: *\nAllow: /shop/\n${SHOP_PRIVATE}\n${SHOP_BOTS.map((bot) => `User-agent: ${bot}`).join("\n")}\nAllow: /shop/\n${SHOP_PRIVATE}\nSitemap: https://msdigitalnetwork.site/shop/sitemap.xml\nSitemap: https://msdigitalnetwork.site/sitemap.xml\n`;
// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const url = new URL(request.url);
    if (url.pathname === "/shop/robots.txt") {
      return new Response(SHOP_ROBOTS, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
    }
    const isRead = request.method === "GET" || request.method === "HEAD";
    // Search engines land on /shop?q=… (schema.org SearchAction): show the public, server-rendered results.
    const search = url.searchParams.get("q") ?? "";
    if (isRead && (url.pathname === "/shop" || url.pathname === "/shop/") && search.trim() !== "") {
      return new Response(null, { status: 302, headers: { location: `/shop/catalogue?q=${encodeURIComponent(search.trim().slice(0, 80))}` } });
    }
    if (isRead) {
      // Public pages for search engines and visitors: sitemap, products, departments, countries.
      try {
        const { publicPageResponse } = await import("./lib/public-catalogue.server");
        const page = await publicPageResponse(url.pathname);
        if (page !== null) return page;
      } catch (error) {
        console.error(error);
      }
    }
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
