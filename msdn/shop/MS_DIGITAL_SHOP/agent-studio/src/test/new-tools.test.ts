// @vitest-environment node
// Teste les outils ajoutés : livraison ZIP, génération d'image/vidéo, navigation interactive (vrai runner + vrai navigateur si disponible).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import { unzipSync } from "fflate";

vi.mock("@/lib/vault.server", () => ({
  getSecret: async () => "sk-test-key-123456",
  putSecret: async () => undefined,
  deleteSecret: async () => undefined,
}));
import { buildToolset, type RuntimeCtx } from "@/lib/agent-runtime.server";
import { runnerCall } from "@/lib/core/runner-client";

type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>, blobs: Map<string, Uint8Array>) {
  const q = (name: string) => {
    let op = "select";
    let vals: Row[] = [];
    const f: ((r: Row) => boolean)[] = [];
    const b: any = {
      select: () => b,
      insert: (v: any) => {
        op = "insert";
        vals = [].concat(v);
        return b;
      },
      upsert: (v: any) => {
        op = "upsert";
        vals = [].concat(v);
        return b;
      },
      eq: (c: string, v: unknown) => {
        f.push((r) => r[c] === v);
        return b;
      },
      not: () => b,
      like: () => b,
      ilike: () => b,
      order: () => b,
      limit: () => b,
      maybeSingle: async () => {
        const r = await b;
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: null };
      },
      then: (ok: any, ko: any) =>
        Promise.resolve()
          .then(() => {
            const t = (tables[name] ??= []);
            if (op === "select")
              return { data: t.filter((r) => f.every((x) => x(r))), error: null };
            for (const v of vals) {
              const i = t.findIndex(
                (r) => r["path"] && r["path"] === v["path"] && r["project_id"] === v["project_id"],
              );
              if (i >= 0) t[i] = { ...t[i], ...v };
              else t.push(v);
            }
            return { data: vals, error: null };
          })
          .then(ok, ko),
    };
    return b;
  };
  return {
    from: q,
    storage: {
      from: () => ({
        upload: async (p: string, bytes: Uint8Array) => {
          blobs.set(p, bytes);
          return { data: { path: p }, error: null };
        },
        download: async (p: string) =>
          blobs.has(p)
            ? { data: new Blob([blobs.get(p)! as BlobPart]), error: null }
            : { data: null, error: { message: "absent" } },
        createSignedUrl: async (p: string) => ({
          data: { signedUrl: `https://x.test/${p}` },
          error: null,
        }),
        remove: async () => ({ data: [], error: null }),
      }),
    },
  } as any;
}
const baseAgent = (tools: string[]) =>
  ({ id: "a1", tools, permissions: {}, memory_enabled: false }) as any;
const call = (name: string, args: unknown) => ({
  id: "c",
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) },
});

describe("deliver_zip", () => {
  it("assemble les fichiers, exclut les secrets et renvoie un lien", async () => {
    const blobs = new Map<string, Uint8Array>();
    const tables: Record<string, Row[]> = {
      project_files: [
        {
          project_id: "p1",
          path: "index.html",
          content: "<h1>ok</h1>",
          storage_path: null,
          size: 11,
        },
        { project_id: "p1", path: ".env", content: "SECRET=1", storage_path: null, size: 8 },
        {
          project_id: "p1",
          path: "img/a.png",
          content: null,
          storage_path: "u/p1/img/a.png",
          size: 3,
        },
      ],
    };
    blobs.set("u/p1/img/a.png", new Uint8Array([1, 2, 3]));
    const ts = await buildToolset({
      db: fakeDb(tables, blobs),
      userId: "u",
      agent: baseAgent(["files"]),
      projectId: "p1",
      taskId: "t",
      runner: null,
      connectors: [],
      onPlan: async () => undefined,
    });
    const r = await ts.exec(call("deliver_zip", { name: "Mon Projet" }));
    expect(r.ok).toBe(true);
    expect(r.output).toContain("https://x.test/");
    const key = [...blobs.keys()].find((k) => k.includes("livraisons/Mon-Projet"))!;
    const files = Object.keys(unzipSync(blobs.get(key)!));
    expect(files.sort()).toEqual(["img/a.png", "index.html"]);
  });
});

describe("generate_media", () => {
  const mkCtx = (tables: Record<string, Row[]>, blobs: Map<string, Uint8Array>): RuntimeCtx => ({
    db: fakeDb(tables, blobs),
    userId: "u",
    agent: baseAgent(["media"]),
    projectId: "p1",
    taskId: "t",
    runner: null,
    connectors: [],
    onPlan: async () => undefined,
  });
  const tables = (): Record<string, Row[]> => ({
    user_settings: [{ free_only: false }],
    provider_connections: [
      {
        id: "c1",
        provider: "openai",
        name: "OpenAI",
        enabled: true,
        billing_mode: "paid",
        base_url: null,
      },
    ],
    provider_models: [
      {
        id: "m1",
        model_id: "gpt-image-1",
        connection_id: "c1",
        capabilities: ["image_gen"],
        is_free: null,
        available: true,
      },
      {
        id: "m2",
        model_id: "sora-2",
        connection_id: "c1",
        capabilities: ["video_gen"],
        is_free: null,
        available: true,
      },
    ],
  });
  const realFetch = globalThis.fetch;
  afterAll(() => {
    globalThis.fetch = realFetch;
  });

  it("génère une image et l'enregistre", async () => {
    const png = Buffer.from("PNGDATA").toString("base64");
    const seen: string[] = [];
    globalThis.fetch = (async (u: any, init: any) => {
      const url = String(u);
      seen.push(url);
      if (url.includes("cloudflare-dns"))
        return Response.json({ Answer: [{ type: 1, data: "104.18.0.1" }] });
      expect(init.headers.get("authorization")).toBe("Bearer sk-test-key-123456");
      return Response.json({ data: [{ b64_json: png }] });
    }) as any;
    const blobs = new Map<string, Uint8Array>();
    const ts = await buildToolset(mkCtx(tables(), blobs));
    const r = await ts.exec(call("generate_media", { kind: "image", prompt: "un chat" }));
    expect(r.ok).toBe(true);
    expect(seen.some((s) => s === "https://api.openai.com/v1/images/generations")).toBe(true);
    expect([...blobs.keys()][0]).toMatch(/medias\/image-.*\.png$/);
    expect(r.imageUrl).toBeTruthy();
  });

  it("génère une vidéo (création, suivi, téléchargement)", async () => {
    let polls = 0;
    globalThis.fetch = (async (u: any, init: any) => {
      const url = String(u);
      if (url.includes("cloudflare-dns"))
        return Response.json({ Answer: [{ type: 1, data: "104.18.0.1" }] });
      if (url.endsWith("/videos") && init.method === "POST")
        return Response.json({ id: "vid_1", status: "queued" });
      if (url.endsWith("/videos/vid_1/content"))
        return new Response(new Uint8Array([0, 0, 0, 24]), {
          headers: { "content-type": "video/mp4" },
        });
      if (url.endsWith("/videos/vid_1"))
        return Response.json({ id: "vid_1", status: ++polls >= 1 ? "completed" : "in_progress" });
      return new Response("?", { status: 404 });
    }) as any;
    const blobs = new Map<string, Uint8Array>();
    const ts = await buildToolset(mkCtx(tables(), blobs));
    const r = await ts.exec(
      call("generate_media", { kind: "video", prompt: "logo animé", seconds: 4 }),
    );
    expect(r.ok).toBe(true);
    expect([...blobs.keys()][0]).toMatch(/medias\/video-.*\.mp4$/);
  });

  it("explique clairement quand le mode gratuit bloque", async () => {
    const t = tables();
    t["user_settings"] = [{ free_only: true }];
    const ts = await buildToolset(mkCtx(t, new Map()));
    const r = await ts.exec(call("generate_media", { kind: "image", prompt: "x" }));
    expect(r.ok).toBe(false);
    expect(r.output).toContain("gratuit uniquement");
  });
});

const CHROME = process.env["TEST_CHROME"] ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";
describe.skipIf(!existsSync(CHROME))("navigation interactive (vrai navigateur)", () => {
  const PORT = 18799,
    WEB = 18798,
    TOKEN = "jeton-de-test-0123456789abcdef";
  const root = mkdtempSync(path.join(tmpdir(), "ms-nav-"));
  let proc: ChildProcess;
  let web: http.Server;
  beforeAll(async () => {
    web = http
      .createServer((_q, s) => {
        s.setHeader("content-type", "text/html");
        s.end(
          `<input id=n><button id=b onclick="document.getElementById('o').textContent='Bonjour '+document.getElementById('n').value">Go</button><p id=o>vide</p><script>console.error('boom')</script>`,
        );
      })
      .listen(WEB);
    proc = spawn("node", [path.resolve("runner/server.mjs")], {
      env: {
        ...process.env,
        PORT: String(PORT),
        RUNNER_TOKEN: TOKEN,
        RUNNER_ROOT: root,
        RUNNER_CHROME: CHROME,
      },
      stdio: "ignore",
    });
    for (let i = 0; i < 50; i++) {
      try {
        await runnerCall(
          { baseUrl: `http://127.0.0.1:${PORT}`, token: TOKEN, unsafeAllowAnyHost: true },
          "/health",
        );
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  }, 20000);
  afterAll(() => {
    proc?.kill("SIGKILL");
    web?.close();
    rmSync(root, { recursive: true, force: true });
  });
  it("clique, écrit, lit le texte et capture", async () => {
    const t = { baseUrl: `http://127.0.0.1:${PORT}`, token: TOKEN, unsafeAllowAnyHost: true };
    const h = await runnerCall<any>(t, "/health");
    expect(h.capabilities.interact).toBe(true);
    const res = await runnerCall<any>(t, "/v1/browser/run", {
      workspace: "ws-test-0001",
      steps: [
        { action: "goto", url: `http://127.0.0.1:${WEB}/` },
        { action: "type", selector: "#n", text: "Awa" },
        { action: "click", selector: "#b" },
        { action: "text" },
        { action: "screenshot" },
      ],
    });
    expect(res.log).not.toContain("✗");
    expect(res.text).toContain("Bonjour Awa");
    expect(res.console).toContain("boom");
    expect(Buffer.from(res.pngBase64, "base64").subarray(1, 4).toString()).toBe("PNG");
    const bad = await runnerCall<any>(t, "/v1/browser/run", {
      workspace: "ws-test-0001",
      steps: [
        { action: "goto", url: `http://127.0.0.1:${WEB}/` },
        { action: "click", selector: "#nexiste-pas" },
      ],
    });
    expect(bad.log).toContain("✗");
  }, 60000);
});
