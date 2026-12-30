import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { serveGrowthAsset } from "../server";

const wrangler = readFileSync(join(process.cwd(), "wrangler.toml"), "utf8");
const server = readFileSync(join(process.cwd(), "src/server.ts"), "utf8");

afterEach(() => vi.unstubAllGlobals());

describe("Cloudflare static assets for Growth", () => {
  it("binds Nitro's public output as ASSETS and lets Cloudflare serve static files directly", () => {
    expect(wrangler).toMatch(/\[assets\][\s\S]*?directory\s*=\s*"\.output\/public"[\s\S]*?binding\s*=\s*"ASSETS"/);
    expect(wrangler).not.toMatch(/run_worker_first\s*=\s*true/);
  });

  it("routes prefixed CSS, JavaScript, icons and PWA files through that binding", () => {
    expect(server).toContain("const runtimeEnv = resolveRuntimeEnv(env);");
    expect(server).toContain("assets.fetch(");
    expect(server).toContain('url.pathname.startsWith(`${prefix}assets/`)');
    expect(server).toContain('url.pathname.startsWith(`${prefix}icons/`)');
  });

  it("serves a prefixed CSS request from Nitro's global binding when SSR omits env", async () => {
    const fetchAsset = vi.fn(async (_request: Request) =>
      new Response("body { color: white; }", { headers: { "Content-Type": "text/css" } }),
    );
    vi.stubGlobal("__env__", { ASSETS: { fetch: fetchAsset } });

    const response = await serveGrowthAsset(
      new Request("https://msdigitalnetwork.site/growth/assets/styles-test.css"),
      undefined,
    );

    expect(response?.status).toBe(200);
    expect(response?.headers.get("access-control-allow-origin")).toBe("https://msdigitalnetwork.site");
    expect(await response?.text()).toBe("body { color: white; }");
    expect(new URL(fetchAsset.mock.calls[0]![0].url).pathname).toBe("/assets/styles-test.css");
  });
});
