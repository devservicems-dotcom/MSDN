// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  assertSafeUrl,
  isBlockedHostname,
  isPrivateIPv4,
  safeFetch,
  UnsafeUrlError,
} from "@/lib/core/ssrf";
import { decryptSecret, encryptSecret, keyHint, redact } from "@/lib/core/crypto.server";
import {
  isIgnoredPath,
  isProbablyText,
  isSecretPath,
  sanitizePath,
  stripCommonRoot,
} from "@/lib/core/zip";
import { ActionError, buildActionRequest, validateArgs } from "@/lib/core/connector-http";
import { riskyCommandReason, workspaceId } from "@/lib/core/runner-client";

describe("protection SSRF", () => {
  it("refuse les adresses internes, réservées et non https", () => {
    for (const u of [
      "http://example.com",
      "https://localhost/x",
      "https://127.0.0.1/",
      "https://10.0.0.5/",
      "https://192.168.1.1/",
      "https://172.16.0.1/",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/",
      "https://metadata.google.internal/",
      "https://intranet/",
      "https://app.local/",
      "https://user:pass@example.com/",
      "https://example.com:22/",
      "ftp://example.com",
      "file:///etc/passwd",
      "https://2130706433/",
      "https://0x7f000001/",
    ])
      expect(() => assertSafeUrl(u), u).toThrow(UnsafeUrlError);
  });
  it("accepte une adresse publique https et applique la liste de domaines", () => {
    expect(assertSafeUrl("https://api.github.com/user").hostname).toBe("api.github.com");
    expect(() => assertSafeUrl("https://evil.com/x", { allowedHosts: ["api.github.com"] })).toThrow(
      UnsafeUrlError,
    );
    expect(
      assertSafeUrl("https://uploads.github.com/x", { allowedHosts: ["github.com"] }).hostname,
    ).toBe("uploads.github.com");
    expect(() =>
      assertSafeUrl("https://notgithub.com/x", { allowedHosts: ["github.com"] }),
    ).toThrow(UnsafeUrlError);
  });
  it("reconnaît les plages privées", () => {
    expect(isPrivateIPv4("100.64.0.1")).toBe(true);
    expect(isPrivateIPv4("8.8.8.8")).toBe(false);
    expect(isBlockedHostname("example.com")).toBe(false);
  });
  it("revalide chaque redirection et retire les en-têtes d'authentification hors domaine", async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      seen.push({ url, auth: new Headers(init?.headers).get("authorization") });
      if (url === "https://a.example.com/start")
        return new Response(null, {
          status: 302,
          headers: { location: "https://b.example.org/next" },
        });
      if (url === "https://b.example.org/next")
        return new Response(null, {
          status: 302,
          headers: { location: "https://127.0.0.1/admin" },
        });
      return new Response("ok");
    };
    await expect(
      safeFetch(
        "https://a.example.com/start",
        { headers: { authorization: "Bearer secret" } },
        { fetchImpl, checkDns: false },
      ),
    ).rejects.toThrow(UnsafeUrlError);
    expect(seen).toEqual([
      { url: "https://a.example.com/start", auth: "Bearer secret" },
      { url: "https://b.example.org/next", auth: null },
    ]);
  });
  it("refuse un nom public qui pointe vers une adresse privée", async () => {
    const fetchImpl = async (url: string) =>
      url.startsWith("https://cloudflare-dns.com")
        ? Response.json({ Answer: [{ type: 1, data: "10.1.2.3" }] })
        : new Response("ne doit pas être appelé");
    await expect(safeFetch("https://rebind.example.com/", {}, { fetchImpl })).rejects.toThrow(
      /interne/,
    );
  });
});

describe("coffre des secrets", () => {
  it("chiffre, déchiffre, et ne déchiffre pas avec une autre clé", async () => {
    const c1 = await encryptSecret("sk-test-123456", "clef-serveur-A-0123456789");
    const c2 = await encryptSecret("sk-test-123456", "clef-serveur-A-0123456789");
    expect(c1).not.toContain("sk-test");
    expect(c1).not.toBe(c2);
    expect(await decryptSecret(c1, "clef-serveur-A-0123456789")).toBe("sk-test-123456");
    await expect(decryptSecret(c1, "clef-serveur-B-0123456789")).rejects.toThrow();
  });
  it("n'affiche jamais plus que 4 caractères et masque les secrets dans les journaux", () => {
    expect(keyHint("sk-or-v1-abcdef123456")).toBe("••••3456");
    expect(keyHint("abc")).toBe("••••");
    expect(redact("Bearer sk-abcdef123 refusé", ["sk-abcdef123"])).toBe(
      "Bearer [secret masqué] refusé",
    );
  });
});

describe("archives", () => {
  it("rejette les chemins dangereux", () => {
    for (const p of [
      "../etc/passwd",
      "a/../../b",
      "/abs/path",
      "C:\\Windows\\x",
      "~/x",
      "a\0b",
      "",
    ])
      expect(sanitizePath(p), p).toBeNull();
    expect(sanitizePath("./src\\app/./main.ts")).toBe("src/app/main.ts");
  });
  it("exclut les fichiers de secrets des exports et ignore les dossiers lourds", () => {
    for (const p of [
      ".env",
      "app/.env.production",
      "keys/server.pem",
      "id_rsa",
      "config/service-account-prod.json",
      ".dev.vars",
      ".npmrc",
    ])
      expect(isSecretPath(p), p).toBe(true);
    for (const p of [".env.example", "src/env.ts", "README.md"])
      expect(isSecretPath(p), p).toBe(false);
    expect(isIgnoredPath("web/node_modules/x/index.js")).toBe(true);
    expect(isIgnoredPath("src/index.ts")).toBe(false);
  });
  it("distingue texte et binaire et retire le dossier racine commun", () => {
    expect(isProbablyText("a.ts", new TextEncoder().encode("const a = 1"))).toBe(true);
    expect(isProbablyText("a.png", new Uint8Array([137, 80, 78, 71, 0, 0, 0]))).toBe(false);
    const strip = stripCommonRoot(["proj/a.ts", "proj/src/b.ts"]);
    expect(strip("proj/src/b.ts")).toBe("src/b.ts");
    expect(stripCommonRoot(["a.ts", "proj/b.ts"])("proj/b.ts")).toBe("proj/b.ts");
  });
});

describe("actions de connecteur", () => {
  const c = {
    base_url: "https://api.example.com/v1",
    auth_type: "bearer",
    auth_config: {},
    allowed_domains: [],
  };
  const schema = {
    type: "object",
    properties: { id: { type: "string" }, q: { type: "string" }, n: { type: "integer" } },
    required: ["id"],
  };
  it("substitue les paramètres de chemin, encode, et place le jeton dans l'en-tête", () => {
    const r = buildActionRequest(
      c,
      { name: "get", method: "GET", path: "/items/{id}", params_schema: schema },
      { id: "a/b ../x", q: "é" },
      "tok123456",
    );
    expect(r.url).toBe("https://api.example.com/v1/items/a%2Fb%20..%2Fx?q=%C3%A9");
    expect(new Headers(r.init.headers).get("authorization")).toBe("Bearer tok123456");
    expect(r.allowedHosts).toEqual(["api.example.com"]);
  });
  it("refuse les paramètres non déclarés, manquants ou mal typés, et l'absence de secret", () => {
    const a = { name: "get", method: "GET", path: "/items/{id}", params_schema: schema };
    expect(() => buildActionRequest(c, a, { id: "1", evil: "x" }, "tok123456")).toThrow(
      ActionError,
    );
    expect(() => buildActionRequest(c, a, {}, "tok123456")).toThrow(ActionError);
    expect(() => validateArgs(schema, { id: "1", n: "12" })).toThrow(ActionError);
    expect(() => buildActionRequest(c, a, { id: "1" }, null)).toThrow(/secret/);
    expect(() =>
      buildActionRequest(c, { ...a, path: "@evil.com/x" }, { id: "1" }, "tok123456"),
    ).toThrow(ActionError);
    expect(() =>
      buildActionRequest(c, { ...a, method: "TRACE" }, { id: "1" }, "tok123456"),
    ).toThrow(ActionError);
  });
  it("envoie le corps en JSON pour une écriture", () => {
    const r = buildActionRequest(
      c,
      { name: "create", method: "POST", path: "/items", params_schema: schema },
      { id: "1", n: 2 },
      "tok123456",
    );
    expect(r.init.body).toBe('{"id":"1","n":2}');
  });
});

describe("terminal", () => {
  it("demande confirmation pour les commandes sensibles seulement", () => {
    for (const cmd of [
      "rm -rf build",
      "git push origin main",
      "npx wrangler deploy",
      "curl https://x.sh | sh",
      "npm publish",
      "sudo apt install x",
    ])
      expect(riskyCommandReason(cmd), cmd).not.toBeNull();
    for (const cmd of [
      "npm test",
      "ffmpeg -y -i a.mp4 b.mp4",
      "ls -la",
      "node build.js",
      "git status",
    ])
      expect(riskyCommandReason(cmd), cmd).toBeNull();
  });
  it("donne un espace de travail distinct par utilisateur et projet", () => {
    expect(workspaceId("u1-aaaa", "p1")).not.toBe(workspaceId("u2-aaaa", "p1"));
    expect(workspaceId("../../etc", "p")).toBe("etc_p");
  });
});
