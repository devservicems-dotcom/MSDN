// Règles de sécurité pour l'import et l'export d'archives.
export const ZIP_LIMITS = {
  maxArchiveBytes: 50 * 1024 * 1024,
  maxFiles: 2000,
  maxTextFileBytes: 1024 * 1024,
  maxBinaryFileBytes: 50 * 1024 * 1024,
  maxTotalBytes: 200 * 1024 * 1024,
};

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".output",
  ".turbo",
  ".cache",
  "__pycache__",
  ".venv",
  "venv",
  ".idea",
]);

/** Renvoie un chemin relatif sûr, ou null si l'entrée doit être rejetée. */
export function sanitizePath(raw: string): string | null {
  if (!raw || raw.includes("\0")) return null;
  let p = raw.replace(/\\/g, "/").trim();
  if (/^[a-zA-Z]:/.test(p) || p.startsWith("/") || p.startsWith("~")) return null;
  p = p.replace(/^(\.\/)+/, "");
  const parts = p.split("/").filter((s) => s !== "" && s !== ".");
  if (parts.length === 0 || parts.some((s) => s === "..")) return null;
  const out = parts.join("/");
  if (out.length > 300 || /[\u0000-\u001f]/.test(out)) return null;
  return out;
}

export function isIgnoredPath(path: string): boolean {
  return path.split("/").some((seg) => IGNORED_DIRS.has(seg)) || path.endsWith(".DS_Store");
}

/** Fichiers susceptibles de contenir des secrets : exclus des exports par défaut. */
export function isSecretPath(path: string): boolean {
  const name = (path.split("/").pop() ?? "").toLowerCase();
  if (name === ".env.example" || name === ".env.sample" || name === ".env.template") return false;
  if (name === ".env" || name.startsWith(".env.")) return true;
  if (/\.(pem|key|p12|pfx|jks|keystore|ppk)$/.test(name)) return true;
  if (/^id_(rsa|dsa|ecdsa|ed25519)/.test(name)) return true;
  if (
    [
      ".npmrc",
      ".netrc",
      ".pypirc",
      "credentials.json",
      "secrets.json",
      "secrets.yaml",
      "secrets.yml",
      ".dev.vars",
    ].includes(name)
  )
    return true;
  if (/service[-_]?account.*\.json$/.test(name)) return true;
  return false;
}

const TEXT_EXT =
  /\.(txt|md|mdx|json|jsonc|js|jsx|mjs|cjs|ts|tsx|css|scss|less|html|htm|xml|svg|yml|yaml|toml|ini|cfg|conf|env|example|sh|bash|zsh|ps1|bat|py|rb|php|java|kt|kts|gradle|swift|go|rs|c|h|cpp|hpp|cs|sql|csv|tsv|vue|svelte|astro|lock|gitignore|dockerfile|properties|tex|srt|vtt|glsl|proto)$/i;

export function isProbablyText(path: string, bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 4096);
  for (const b of head) if (b === 0) return false;
  if (TEXT_EXT.test(path)) return true;
  const name = path.split("/").pop() ?? "";
  if (!name.includes(".")) return true;
  let odd = 0;
  for (const b of head) if (b < 9 || (b > 13 && b < 32)) odd++;
  return head.length === 0 || odd / head.length < 0.02;
}

/** Si toutes les entrées partagent un même dossier racine, le retire. */
export function stripCommonRoot(paths: string[]): (p: string) => string {
  const firsts = new Set(paths.map((p) => p.split("/")[0]));
  const allNested = paths.every((p) => p.includes("/"));
  if (firsts.size === 1 && allNested) {
    const root = `${[...firsts][0] ?? ""}/`;
    return (p) => (p.startsWith(root) ? p.slice(root.length) : p);
  }
  return (p) => p;
}

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  pdf: "application/pdf",
  zip: "application/zip",
  json: "application/json",
  html: "text/html",
  css: "text/css",
  js: "text/javascript",
  md: "text/markdown",
};
export function guessMime(path: string, fallback = "application/octet-stream"): string {
  const ext = (path.split(".").pop() ?? "").toLowerCase();
  return MIME[ext] ?? fallback;
}
