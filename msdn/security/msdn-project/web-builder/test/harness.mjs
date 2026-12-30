// Environnement local complet (Workers + D1 + R2) pour les tests. Les services externes
// (clés Google, profil Firebase, Worker Membres) sont simulés : aucun appel réel.
import { Miniflare, Response } from "miniflare";
import { readFileSync, readdirSync } from "node:fs";
import { webcrypto as crypto } from "node:crypto";

const root = new URL("../", import.meta.url).pathname;
const b64 = (v) => Buffer.from(v).toString("base64url");

export async function createHarness({ port } = {}) {
  const keys = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", keys.publicKey)), kid: "test-key", alg: "RS256", use: "sig" };
  const profiles = {};
  const memberEvents = [];

  const outbound = async (request) => {
    const url = new URL(request.url);
    if (url.hostname === "www.googleapis.com" && url.pathname.includes("/jwk/")) return new Response(JSON.stringify({ keys: [jwk] }));
    if (url.hostname.endsWith("firebaseio.com")) {
      const uid = url.pathname.split("/").pop().replace(".json", "");
      return new Response(JSON.stringify(profiles[uid] || {}));
    }
    return new Response("blocked in tests", { status: 599 });
  };
  const member = async (request) => {
    memberEvents.push(await request.json());
    return new Response("{}");
  };

  const shared = {
    modules: true,
    modulesRules: [{ type: "ESModule", include: ["**/*.js"] }],
    compatibilityDate: "2025-09-01",
    d1Databases: { DB: "wb-db" },
    r2Buckets: { FILES: "wb-files" },
    serviceBindings: { MEMBER: member },
    outboundService: outbound,
    modulesRoot: root,
  };
  const vars = {
    FIREBASE_PROJECT_ID: "ms-digital-network",
    FIREBASE_DATABASE_URL: "https://test-default-rtdb.firebaseio.com",
    SITES_BASE_URL: "https://sites.test",
    SECRETS_KEY: "test-secret-key-0123456789-abcdefghij",
    MSDN_WORKER_INTERNAL_TOKEN: "internal-token-0123456789-abcdefghij-xyz",
  };
  const assetsAsService = async (request) => {
    const path = new URL(request.url).pathname;
    const file = path === "/" ? "index.html" : path.slice(1);
    try {
      const type = file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html; charset=utf-8";
      return new Response(readFileSync(`${root}public/${file}`), { headers: { "content-type": type } });
    } catch {
      return new Response("not found", { status: 404 });
    }
  };

  const mf = new Miniflare({
    ...(port ? { port } : {}),
    workers: [
      { ...shared, name: "platform", scriptPath: `${root}src/worker.js`, bindings: vars, serviceBindings: { MEMBER: member, ASSETS: assetsAsService } },
      { ...shared, name: "sites", scriptPath: `${root}src/sites.js`, bindings: vars },
    ],
  });
  await mf.ready;

  const db = await mf.getD1Database("DB", "platform");
  for (const file of readdirSync(`${root}migrations`).sort()) {
    const sql = readFileSync(`${root}migrations/${file}`, "utf8").replace(/--.*$/gm, "");
    for (const statement of sql.split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(statement).run();
  }

  async function token(uid, extra = {}) {
    const now = Math.floor(Date.now() / 1000);
    const header = b64(JSON.stringify({ alg: "RS256", kid: "test-key", typ: "JWT" }));
    const payload = b64(JSON.stringify({ aud: "ms-digital-network", iss: "https://securetoken.google.com/ms-digital-network", sub: uid, email: `${uid}@test.ne`, email_verified: true, name: uid, iat: now - 10, exp: now + 3600, ...extra }));
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keys.privateKey, new TextEncoder().encode(`${header}.${payload}`));
    return `${header}.${payload}.${b64(new Uint8Array(sig))}`;
  }

  const platform = await mf.getWorker("platform");
  const sites = await mf.getWorker("sites");

  async function call(path, { method = "GET", auth, body, raw, headers = {} } = {}) {
    const res = await platform.fetch(`https://msdigitalnetwork.site/builder${path}`, {
      method,
      headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      redirect: "manual",
    });
    const text = await res.text();
    let data = text;
    try { data = JSON.parse(text); } catch { /* texte */ }
    return { status: res.status, data, headers: res.headers };
  }

  const site = (path, headers = {}) => sites.fetch(`https://sites.test${path}`, { headers: { accept: "text/html", "user-agent": "Mozilla/5.0 (Android) Chrome", ...headers }, redirect: "manual" });

  return { mf, db, token, call, site, profiles, memberEvents, dispose: () => mf.dispose() };
}
