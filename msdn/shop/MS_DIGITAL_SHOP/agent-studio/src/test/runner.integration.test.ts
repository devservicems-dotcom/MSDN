// @vitest-environment node
// Test d'intégration réel : démarre le runner, exécute des commandes, rend une vidéo MP4 avec FFmpeg, prend une capture.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, execSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runnerCall, RunnerError, workspaceId, type RunnerTarget } from "@/lib/core/runner-client";
import { runLoop, type AgentEvent } from "@/lib/core/engine";
import type { ChatMessage, LlmResult, ToolCall } from "@/lib/core/llm";

const PORT = 18787;
const TOKEN = "jeton-de-test-0123456789abcdef";
const root = mkdtempSync(path.join(tmpdir(), "ms-runner-test-"));
const target: RunnerTarget = {
  baseUrl: `http://127.0.0.1:${PORT}`,
  token: TOKEN,
  unsafeAllowAnyHost: true,
};
const wsA = workspaceId("user-aaaaaaaa", "projet-1");
const wsB = workspaceId("user-bbbbbbbb", "projet-1");
const has = (bin: string) => {
  try {
    execSync(`command -v ${bin}`, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const hasFfmpeg = has("ffmpeg");
const hasChrome = has("chromium") || has("chromium-browser") || has("google-chrome");
let proc: ChildProcess;

beforeAll(async () => {
  proc = spawn("node", [path.resolve("runner/server.mjs")], {
    env: {
      ...process.env,
      PORT: String(PORT),
      RUNNER_TOKEN: TOKEN,
      RUNNER_ROOT: root,
      HOST_SECRET: "ne-doit-pas-fuiter",
    },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    try {
      await runnerCall(target, "/health");
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("le runner n'a pas démarré");
}, 20000);
afterAll(() => {
  proc.kill("SIGKILL");
  rmSync(root, { recursive: true, force: true });
});

describe("runner : terminal isolé", () => {
  it("refuse un jeton invalide", async () => {
    await expect(
      runnerCall({ ...target, token: "mauvais-jeton-0123456789abcdef" }, "/health"),
    ).rejects.toMatchObject({ status: 401 });
  });
  it("annonce ses capacités réelles", async () => {
    const h = await runnerCall<{
      capabilities: { exec: boolean; ffmpeg: boolean; browser: boolean };
    }>(target, "/health");
    expect(h.capabilities.exec).toBe(true);
    expect(h.capabilities.ffmpeg).toBe(hasFfmpeg);
    expect(h.capabilities.browser).toBe(hasChrome);
  });
  it("exécute une commande et renvoie code de sortie, sortie et erreurs", async () => {
    const ok = await runnerCall<{ exitCode: number; stdout: string }>(target, "/v1/exec", {
      workspace: wsA,
      command: "echo bonjour && node -e 'console.log(6*7)'",
    });
    expect(ok).toMatchObject({ exitCode: 0, stdout: "bonjour\n42\n" });
    const ko = await runnerCall<{ exitCode: number; stderr: string }>(target, "/v1/exec", {
      workspace: wsA,
      command: "echo oups >&2; exit 3",
    });
    expect(ko).toMatchObject({ exitCode: 3, stderr: "oups\n" });
  });
  it("arrête une commande qui dépasse le délai", async () => {
    const r = await runnerCall<{ exitCode: number; timedOut: boolean }>(target, "/v1/exec", {
      workspace: wsA,
      command: "sleep 30",
      timeoutMs: 1000,
    });
    expect(r).toMatchObject({ timedOut: true, exitCode: 124 });
  });
  it("ne transmet pas les variables d'environnement de l'hôte aux commandes", async () => {
    const r = await runnerCall<{ stdout: string }>(target, "/v1/exec", {
      workspace: wsA,
      command: 'echo "[$HOST_SECRET][$RUNNER_TOKEN]"',
    });
    expect(r.stdout.trim()).toBe("[][]");
  });
  it("sépare les espaces de travail et refuse toute sortie du dossier", async () => {
    await runnerCall(target, "/v1/files/put", {
      workspace: wsA,
      files: [{ path: "src/secret.txt", content: "données de A", encoding: "utf8" }],
    });
    const listB = await runnerCall<{ files: unknown[] }>(target, "/v1/files/list", {
      workspace: wsB,
    });
    expect(listB.files).toHaveLength(0);
    await expect(
      runnerCall(target, "/v1/files/get", { workspace: wsB, path: `../${wsA}/src/secret.txt` }),
    ).rejects.toBeInstanceOf(RunnerError);
    await expect(
      runnerCall(target, "/v1/files/put", {
        workspace: wsB,
        files: [{ path: "../../evasion.txt", content: "x" }],
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      runnerCall(target, "/v1/files/get", { workspace: "../..", path: "etc/passwd" }),
    ).rejects.toMatchObject({ status: 400 });
    await runnerCall(target, "/v1/exec", {
      workspace: wsB,
      command: `ln -s ${root}/${wsA}/src/secret.txt lien.txt`,
    });
    await expect(
      runnerCall(target, "/v1/files/get", { workspace: wsB, path: "lien.txt" }),
    ).rejects.toMatchObject({ status: 400 });
    const back = await runnerCall<{ contentBase64: string }>(target, "/v1/files/get", {
      workspace: wsA,
      path: "src/secret.txt",
    });
    expect(Buffer.from(back.contentBase64, "base64").toString()).toBe("données de A");
  });
  it("lance, suit et arrête une tâche en arrière-plan", async () => {
    const { jobId } = await runnerCall<{ jobId: string }>(target, "/v1/exec", {
      workspace: wsA,
      command: "echo debut; sleep 30",
      background: true,
    });
    await new Promise((r) => setTimeout(r, 400));
    expect(await runnerCall(target, `/v1/jobs/${jobId}?workspace=${wsA}`)).toMatchObject({
      status: "running",
      stdout: "debut\n",
    });
    await expect(runnerCall(target, `/v1/jobs/${jobId}?workspace=${wsB}`)).rejects.toMatchObject({
      status: 404,
    });
    expect(await runnerCall(target, `/v1/jobs/${jobId}/stop`, { workspace: wsA })).toMatchObject({
      status: "stopped",
    });
  });
});

describe.runIf(hasFfmpeg)("pipeline vidéo de test (FFmpeg réel)", () => {
  it("un agent synchronise une voix off importée, rend un MP4 et le vérifie", async () => {
    // Voix off « importée » : un WAV de 3 s déposé dans l'espace de travail comme le ferait runner_push_files.
    const wav = execSync(
      "ffmpeg -loglevel error -f lavfi -i sine=frequency=440:duration=3 -ac 1 -ar 22050 -f wav -",
      { maxBuffer: 10_000_000 },
    );
    await runnerCall(target, "/v1/files/put", {
      workspace: wsA,
      files: [{ path: "voix-off.wav", content: wav.toString("base64"), encoding: "base64" }],
    });
    const script: LlmResult[] = [
      {
        content: "",
        usage: { prompt: 0, completion: 0 },
        toolCalls: [
          tc("1", {
            command: "ffprobe -v error -show_entries format=duration -of csv=p=0 voix-off.wav",
          }),
        ],
      },
      {
        content: "",
        usage: { prompt: 0, completion: 0 },
        toolCalls: [
          tc("2", {
            command:
              'ffmpeg -y -loglevel error -f lavfi -i "testsrc2=size=640x360:rate=25" -i voix-off.wav -vf "drawbox=x=0:y=300:w=iw:h=60:color=black@0.6:t=fill" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest -movflags +faststart sortie.mp4',
          }),
        ],
      },
      {
        content: "",
        usage: { prompt: 0, completion: 0 },
        toolCalls: [
          tc("3", {
            command:
              "ffprobe -v error -show_entries stream=codec_type,codec_name -show_entries format=duration -of json sortie.mp4",
          }),
        ],
      },
      { content: "Vidéo rendue et vérifiée.", usage: { prompt: 0, completion: 0 }, toolCalls: [] },
    ];
    let i = 0;
    const events: AgentEvent[] = [];
    const messages: ChatMessage[] = [
      { role: "user", content: "Monte une vidéo avec ma voix off." },
    ];
    const result = await runLoop(messages, [], {
      taskId: "t",
      maxIterations: 8,
      toolLabel: (n) => n,
      needsConfirmation: () => null,
      isAborted: () => false,
      saveState: async () => undefined,
      emit: (e) => events.push(e),
      callModel: async () =>
        script[i++] ?? { content: "fin", toolCalls: [], usage: { prompt: 0, completion: 0 } },
      execTool: async (call) => {
        const a = JSON.parse(call.function.arguments) as { command: string };
        const r = await runnerCall<{ exitCode: number; stdout: string; stderr: string }>(
          target,
          "/v1/exec",
          { workspace: wsA, command: a.command, timeoutMs: 60000 },
        );
        return { ok: r.exitCode === 0, output: `code ${r.exitCode}\n${r.stdout}\n${r.stderr}` };
      },
    });
    expect(result.status).toBe("success");
    expect(
      events.filter((e) => e.type === "tool_end").every((e) => e.type === "tool_end" && e.ok),
    ).toBe(true);
    const tools = messages.filter((m) => m.role === "tool").map((m) => String(m.content));
    expect(Number(tools[0]?.split("\n")[1])).toBeCloseTo(3, 0);
    const probe = JSON.parse(tools[2]?.slice(tools[2].indexOf("{")) ?? "{}") as {
      streams: { codec_type: string; codec_name: string }[];
      format: { duration: string };
    };
    expect(probe.streams.map((s) => `${s.codec_type}:${s.codec_name}`).sort()).toEqual([
      "audio:aac",
      "video:h264",
    ]);
    expect(Number(probe.format.duration)).toBeGreaterThan(2.8);
    expect(Number(probe.format.duration)).toBeLessThan(3.3);
    const mp4 = await runnerCall<{ size: number; contentBase64: string }>(target, "/v1/files/get", {
      workspace: wsA,
      path: "sortie.mp4",
    });
    expect(mp4.size).toBeGreaterThan(5000);
    expect(Buffer.from(mp4.contentBase64, "base64").subarray(4, 8).toString()).toBe("ftyp");
  }, 90000);
});

describe.runIf(hasChrome)("navigateur distant (capture réelle)", () => {
  it("sert un projet de test, le capture et renvoie un PNG", async () => {
    await runnerCall(target, "/v1/files/put", {
      workspace: wsA,
      files: [
        {
          path: "site/index.html",
          content:
            "<html><body style='background:#0b1b4d;color:#fff'><h1>MS AGENT STUDIO</h1><script>console.error('erreur de test')</script></body></html>",
        },
      ],
    });
    const { jobId } = await runnerCall<{ jobId: string }>(target, "/v1/exec", {
      workspace: wsA,
      command: "cd site && python3 -m http.server 18999",
      background: true,
    });
    await new Promise((r) => setTimeout(r, 1200));
    const shot = await runnerCall<{ pngBase64: string; width: number }>(
      target,
      "/v1/browser/screenshot",
      { workspace: wsA, url: "http://127.0.0.1:18999/", width: 800, height: 600 },
    );
    await runnerCall(target, `/v1/jobs/${jobId}/stop`, { workspace: wsA });
    const png = Buffer.from(shot.pngBase64, "base64");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.length).toBeGreaterThan(1000);
    await expect(
      runnerCall(target, "/v1/browser/screenshot", { workspace: wsA, url: "file:///etc/passwd" }),
    ).rejects.toMatchObject({ status: 400 });
  }, 90000);
});

function tc(id: string, args: object): ToolCall {
  return {
    id,
    type: "function",
    function: { name: "terminal_exec", arguments: JSON.stringify(args) },
  };
}
