#!/usr/bin/env node
// MS AGENT STUDIO — Runner : environnement d'exécution distant (terminal, fichiers, FFmpeg, navigateur).
// À lancer DANS UN CONTENEUR dédié (voir Dockerfile et README). Aucune dépendance npm.
import http from "node:http";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import fssync from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";

const PORT = Number(process.env.PORT || 8787);
const TOKEN = process.env.RUNNER_TOKEN || "";
const ROOT = path.resolve(process.env.RUNNER_ROOT || path.join(os.tmpdir(), "ms-runner"));
const MAX_OUTPUT = Number(process.env.RUNNER_MAX_OUTPUT || 200_000);
const MAX_TIMEOUT_MS = Number(process.env.RUNNER_MAX_TIMEOUT_MS || 120_000);
const MAX_JOB_MS = Number(process.env.RUNNER_MAX_JOB_MS || 30 * 60_000);
const MAX_BODY = Number(process.env.RUNNER_MAX_BODY || 40 * 1024 * 1024);
const MAX_WORKSPACE_BYTES = Number(
  process.env.RUNNER_MAX_WORKSPACE_BYTES || 2 * 1024 * 1024 * 1024,
);
const MAX_JOBS = Number(process.env.RUNNER_MAX_JOBS || 4);
const VERSION = "1.0.0";

if (TOKEN.length < 24) {
  console.error("RUNNER_TOKEN manquant ou trop court (24 caractères minimum). Arrêt.");
  process.exit(1);
}
fssync.mkdirSync(ROOT, { recursive: true });

function which(bin) {
  try {
    return execFileSync("sh", ["-c", `command -v ${bin}`], { encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}
function version(bin, args = ["--version"]) {
  try {
    return execFileSync(bin, args, { encoding: "utf8", timeout: 5000 }).split("\n")[0].trim();
  } catch {
    return null;
  }
}
const CHROME =
  process.env.RUNNER_CHROME ||
  which("chromium") ||
  which("chromium-browser") ||
  which("google-chrome");
let playwright = null;
try {
  playwright = await import("playwright-core");
} catch {
  playwright = null;
}
const CAPS = {
  exec: true,
  interact: Boolean(CHROME && playwright),
  ffmpeg: Boolean(which("ffmpeg")),
  browser: Boolean(CHROME),
  node: version("node"),
  python: version("python3"),
  version: VERSION,
};

const jobs = new Map();

function safeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function wsDir(id) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{8,120}$/.test(id))
    throw httpError(400, "Identifiant d'espace de travail invalide.");
  return path.join(ROOT, id);
}
/** Résout un chemin à l'intérieur de l'espace de travail ; refuse toute sortie (.., liens symboliques). */
async function inside(dir, rel) {
  if (typeof rel !== "string" || !rel || rel.includes("\0") || path.isAbsolute(rel))
    throw httpError(400, "Chemin invalide.");
  const full = path.resolve(dir, rel);
  if (full !== dir && !full.startsWith(dir + path.sep))
    throw httpError(400, "Chemin hors de l'espace de travail.");
  let probe = full;
  for (;;) {
    try {
      const real = await fs.realpath(probe);
      const realDir = await fs.realpath(dir);
      if (real !== realDir && !real.startsWith(realDir + path.sep))
        throw httpError(400, "Chemin hors de l'espace de travail (lien symbolique).");
      break;
    } catch (e) {
      if (e.status) throw e;
      const parent = path.dirname(probe);
      if (parent === probe) break;
      probe = parent;
    }
  }
  return full;
}
function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
async function dirSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries = [];
    try {
      entries = await fs.readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) stack.push(p);
      else {
        try {
          total += (await fs.stat(p)).size;
        } catch {
          /* ignore */
        }
      }
    }
  }
  return total;
}
function cleanEnv(dir) {
  // Aucun secret de l'hôte n'est transmis aux commandes.
  const env = {
    PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
    HOME: dir,
    TMPDIR: path.join(dir, ".tmp"),
    LANG: "C.UTF-8",
    CI: "1",
    NO_COLOR: "1",
  };
  // Termux (Android) : les programmes (python3, ffmpeg, grep…) ne fonctionnent que dans
  // l'environnement de Termux. On transmet donc ces variables système, qui ne sont pas des secrets.
  const prefix = process.env.PREFIX;
  if (prefix && prefix.includes("com.termux")) {
    env.PREFIX = prefix;
    const bin = path.join(prefix, "bin");
    if (!env.PATH.split(":").includes(bin)) env.PATH = `${bin}:${env.PATH}`;
    for (const k of [
      "LD_PRELOAD",
      "LD_LIBRARY_PATH",
      "ANDROID_ROOT",
      "ANDROID_DATA",
      "TERMUX_VERSION",
      "SHELL",
    ]) {
      if (process.env[k]) env[k] = process.env[k];
    }
  }
  return env;
}
function capture(child, limit) {
  const state = { stdout: "", stderr: "", truncated: false };
  const add = (key) => (chunk) => {
    if (state[key].length < limit)
      state[key] += chunk.toString("utf8").slice(0, limit - state[key].length);
    else state.truncated = true;
  };
  child.stdout.on("data", add("stdout"));
  child.stderr.on("data", add("stderr"));
  return state;
}
function killTree(child) {
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      /* déjà terminé */
    }
  }
}
async function startCommand(dir, command) {
  await fs.mkdir(path.join(dir, ".tmp"), { recursive: true });
  return spawn("bash", ["-c", command], {
    cwd: dir,
    env: cleanEnv(dir),
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function handle(req, url, body) {
  const route = `${req.method} ${url.pathname}`;
  if (route === "GET /health") return { ok: true, capabilities: CAPS };

  if (route === "POST /v1/exec") {
    const dir = wsDir(body.workspace);
    await fs.mkdir(dir, { recursive: true });
    if (typeof body.command !== "string" || !body.command.trim() || body.command.length > 8000)
      throw httpError(400, "Commande invalide.");
    if ((await dirSize(dir)) > MAX_WORKSPACE_BYTES)
      throw httpError(413, "Quota de stockage de l'espace de travail dépassé.");
    if (body.background === true) {
      const running = [...jobs.values()].filter((j) => j.status === "running").length;
      if (running >= MAX_JOBS) throw httpError(429, "Trop de tâches en arrière-plan.");
      const child = await startCommand(dir, body.command);
      const id = crypto.randomBytes(8).toString("hex");
      const job = {
        id,
        workspace: body.workspace,
        status: "running",
        exitCode: null,
        out: capture(child, MAX_OUTPUT),
        child,
        startedAt: Date.now(),
      };
      job.timer = setTimeout(() => {
        job.status = "timeout";
        killTree(child);
      }, MAX_JOB_MS);
      child.on("close", (code) => {
        clearTimeout(job.timer);
        if (job.status === "running") job.status = "exited";
        job.exitCode = code;
      });
      jobs.set(id, job);
      return { jobId: id };
    }
    const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(1000, Number(body.timeoutMs) || 60000));
    const child = await startCommand(dir, body.command);
    const out = capture(child, MAX_OUTPUT);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    const exitCode = await new Promise((resolve) =>
      child.on("close", (code) => resolve(code ?? -1)),
    );
    clearTimeout(timer);
    return {
      exitCode: timedOut ? 124 : exitCode,
      stdout: out.stdout,
      stderr: out.stderr,
      truncated: out.truncated,
      timedOut,
    };
  }

  const jobMatch = /^\/v1\/jobs\/([a-f0-9]{16})(\/stop)?$/.exec(url.pathname);
  if (jobMatch) {
    const job = jobs.get(jobMatch[1]);
    const ws = body.workspace ?? url.searchParams.get("workspace");
    if (!job || job.workspace !== ws) throw httpError(404, "Tâche introuvable.");
    if (jobMatch[2] && req.method === "POST" && job.status === "running") {
      job.status = "stopped";
      killTree(job.child);
    }
    return {
      status: job.status,
      exitCode: job.exitCode,
      stdout: job.out.stdout.slice(-20000),
      stderr: job.out.stderr.slice(-20000),
    };
  }

  if (route === "POST /v1/files/put") {
    const dir = wsDir(body.workspace);
    await fs.mkdir(dir, { recursive: true });
    if (!Array.isArray(body.files) || body.files.length > 500)
      throw httpError(400, "Liste de fichiers invalide.");
    if ((await dirSize(dir)) > MAX_WORKSPACE_BYTES)
      throw httpError(413, "Quota de stockage de l'espace de travail dépassé.");
    let written = 0;
    for (const f of body.files) {
      const full = await inside(dir, f.path);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(
        full,
        f.encoding === "base64" ? Buffer.from(String(f.content), "base64") : String(f.content),
      );
      written++;
    }
    return { written };
  }
  if (route === "POST /v1/files/get") {
    const dir = wsDir(body.workspace);
    const full = await inside(dir, body.path);
    const stat = await fs.stat(full).catch(() => null);
    if (!stat || !stat.isFile()) throw httpError(404, "Fichier introuvable.");
    if (stat.size > 25 * 1024 * 1024)
      throw httpError(413, "Fichier trop volumineux (25 Mo maximum).");
    return { size: stat.size, contentBase64: (await fs.readFile(full)).toString("base64") };
  }
  if (route === "POST /v1/files/list") {
    const dir = wsDir(body.workspace);
    const files = [];
    const walk = async (d) => {
      const entries = await fs.readdir(d, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        if (files.length >= 2000) return;
        if (
          e.name === "node_modules" ||
          e.name === ".tmp" ||
          e.name === ".git" ||
          e.isSymbolicLink()
        )
          continue;
        const p = path.join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else files.push({ path: path.relative(dir, p), size: (await fs.stat(p)).size });
      }
    };
    await walk(dir);
    return { files };
  }
  if (route === "POST /v1/workspace/delete") {
    const dir = wsDir(body.workspace);
    for (const j of jobs.values())
      if (j.workspace === body.workspace && j.status === "running") killTree(j.child);
    await fs.rm(dir, { recursive: true, force: true });
    return { deleted: true };
  }

  if (route === "POST /v1/browser/screenshot") {
    if (!CHROME) throw httpError(501, "Aucun navigateur n'est installé sur ce runner.");
    const dir = wsDir(body.workspace);
    await fs.mkdir(path.join(dir, ".tmp"), { recursive: true });
    let target;
    try {
      target = new URL(String(body.url));
    } catch {
      throw httpError(400, "URL invalide.");
    }
    if (!["http:", "https:"].includes(target.protocol))
      throw httpError(400, "Seules les URL http(s) sont autorisées.");
    const w = Math.min(2560, Math.max(320, Number(body.width) || 1280));
    const h = Math.min(4000, Math.max(320, Number(body.height) || 800));
    const shot = path.join(dir, ".tmp", `shot-${crypto.randomBytes(6).toString("hex")}.png`);
    const profile = path.join(dir, ".tmp", `chrome-${crypto.randomBytes(6).toString("hex")}`);
    const args = [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      "--no-first-run",
      `--user-data-dir=${profile}`,
      `--window-size=${w},${h}`,
      "--virtual-time-budget=6000",
      "--enable-logging=stderr",
      "--v=0",
      `--screenshot=${shot}`,
      target.toString(),
    ];
    const child = spawn(CHROME, args, {
      cwd: dir,
      env: cleanEnv(dir),
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const out = capture(child, 60000);
    const timer = setTimeout(() => killTree(child), 45000);
    await new Promise((resolve) => child.on("close", resolve));
    clearTimeout(timer);
    const png = await fs.readFile(shot).catch(() => null);
    await fs.rm(shot, { force: true });
    await fs.rm(profile, { recursive: true, force: true });
    if (!png) throw httpError(502, `La capture a échoué. ${out.stderr.slice(-500)}`);
    const consoleLines = out.stderr
      .split("\n")
      .filter((l) => /CONSOLE|Uncaught|ERROR:.*console/i.test(l))
      .slice(0, 40)
      .join("\n");
    return { pngBase64: png.toString("base64"), width: w, height: h, console: consoleLines };
  }

  if (route === "POST /v1/browser/run") {
    if (!CHROME || !playwright)
      throw httpError(
        501,
        "Navigation interactive indisponible : playwright-core n'est pas installé sur ce runner (reconstruisez l'image Docker).",
      );
    const dir = wsDir(body.workspace);
    await fs.mkdir(path.join(dir, ".tmp"), { recursive: true });
    const steps = Array.isArray(body.steps) ? body.steps.slice(0, 40) : [];
    if (!steps.length) throw httpError(400, "Aucune étape.");
    const w = Math.min(2560, Math.max(320, Number(body.width) || 1280));
    const h = Math.min(4000, Math.max(320, Number(body.height) || 800));
    const browser = await playwright.chromium.launch({
      executablePath: CHROME,
      headless: true,
      args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    });
    const log = [];
    const consoleLines = [];
    let png = null;
    let pageText = "";
    try {
      const page = await (
        await browser.newContext({ viewport: { width: w, height: h } })
      ).newPage();
      page.setDefaultTimeout(10000);
      page.on("console", (m) => {
        if (["error", "warning"].includes(m.type()) && consoleLines.length < 40)
          consoleLines.push(`[${m.type()}] ${m.text().slice(0, 300)}`);
      });
      page.on("pageerror", (e) => {
        if (consoleLines.length < 40)
          consoleLines.push(`[pageerror] ${String(e.message).slice(0, 300)}`);
      });
      for (const [i, st] of steps.entries()) {
        const a = String(st.action || "");
        try {
          if (a === "goto") {
            const u = new URL(String(st.url));
            if (!["http:", "https:"].includes(u.protocol)) throw new Error("URL non autorisée");
            await page.goto(u.toString(), { waitUntil: "load", timeout: 30000 });
          } else if (a === "click") await page.click(String(st.selector), { timeout: 8000 });
          else if (a === "click_text")
            await page.getByText(String(st.text)).first().click({ timeout: 8000 });
          else if (a === "type")
            await page.fill(String(st.selector), String(st.text ?? ""), { timeout: 8000 });
          else if (a === "press") await page.keyboard.press(String(st.key));
          else if (a === "scroll") await page.mouse.wheel(0, Number(st.dy) || 600);
          else if (a === "wait") await page.waitForTimeout(Math.min(10000, Number(st.ms) || 1000));
          else if (a === "wait_for")
            await page.waitForSelector(String(st.selector), { timeout: 10000 });
          else if (a === "text") pageText = (await page.innerText("body")).slice(0, 12000);
          else if (a === "screenshot") png = await page.screenshot({ fullPage: st.full === true });
          else throw new Error(`action inconnue : ${a}`);
          log.push(`${i + 1}. ${a} ✓`);
        } catch (e) {
          log.push(`${i + 1}. ${a} ✗ ${String(e.message).split("\n")[0].slice(0, 200)}`);
          break;
        }
      }
      if (!png) png = await page.screenshot();
      if (!pageText) pageText = (await page.innerText("body").catch(() => "")).slice(0, 6000);
    } finally {
      await browser.close().catch(() => {});
    }
    return {
      pngBase64: png.toString("base64"),
      text: pageText,
      log: log.join("\n"),
      console: consoleLines.join("\n"),
    };
  }
  throw httpError(404, "Route inconnue.");
}

const server = http.createServer(async (req, res) => {
  const send = (status, obj) => {
    const data = JSON.stringify(obj);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    res.end(data);
  };
  try {
    const auth = req.headers.authorization || "";
    if (!auth.startsWith("Bearer ") || !safeEqual(auth.slice(7), TOKEN))
      return send(401, { error: "Jeton invalide." });
    const url = new URL(req.url || "/", "http://runner");
    let body = {};
    if (req.method === "POST") {
      const chunks = [];
      let size = 0;
      for await (const c of req) {
        size += c.length;
        if (size > MAX_BODY) return send(413, { error: "Requête trop volumineuse." });
        chunks.push(c);
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      body = raw ? JSON.parse(raw) : {};
      if (typeof body !== "object" || body === null) return send(400, { error: "JSON invalide." });
    }
    send(200, await handle(req, url, body));
  } catch (e) {
    send(e.status || 500, { error: e.status ? e.message : "Erreur interne du runner." });
    if (!e.status) console.error("[runner]", e.message);
  }
});
server.listen(PORT, process.env.RUNNER_HOST || "0.0.0.0", () =>
  console.log(
    `[runner] v${VERSION} sur :${PORT} · racine ${ROOT} · ffmpeg=${CAPS.ffmpeg} navigateur=${CAPS.browser}`,
  ),
);

// Nettoyage des tâches terminées depuis plus d'une heure.
setInterval(() => {
  for (const [id, j] of jobs)
    if (j.status !== "running" && Date.now() - j.startedAt > 3600_000) jobs.delete(id);
}, 600_000).unref();
