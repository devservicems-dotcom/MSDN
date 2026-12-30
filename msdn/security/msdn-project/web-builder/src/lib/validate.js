// Protection contre les déploiements malveillants et les fichiers invalides.
import { ApiError } from "./util.js";

export const CONTENT_TYPES = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8", webmanifest: "application/manifest+json; charset=utf-8",
  map: "application/json; charset=utf-8", txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8", xml: "application/xml; charset=utf-8", svg: "image/svg+xml",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  avif: "image/avif", ico: "image/x-icon", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf",
  otf: "font/otf", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", mp4: "video/mp4",
  webm: "video/webm", pdf: "application/pdf", wasm: "application/wasm",
};

export const TEXT_EXTENSIONS = new Set(["html", "htm", "css", "js", "mjs", "json", "webmanifest", "map", "txt", "md", "csv", "xml", "svg"]);

export function extensionOf(path) {
  const name = path.split("/").pop() || "";
  return name.includes(".") ? name.split(".").pop().toLowerCase() : "";
}

export function cleanPath(input) {
  let p = String(input ?? "").trim().replace(/^\/+/, "").replace(/^\.\//, "");
  if (!p || p.length > 240 || p.includes("\\") || /[\u0000-\u001f\u007f<>:"|?*#%]/.test(p)) {
    throw new ApiError(400, `Nom de fichier invalide : « ${String(input).slice(0, 80)} ».`, "BAD_PATH");
  }
  const parts = p.split("/");
  if (parts.some((s) => !s || s === "." || s === ".." || s.length > 100 || (s.startsWith(".") && s !== ".well-known"))) {
    throw new ApiError(400, `Chemin refusé : « ${p} » (fichiers cachés et « .. » interdits).`, "BAD_PATH");
  }
  if (!CONTENT_TYPES[extensionOf(p)]) {
    throw new ApiError(400, `Type de fichier non autorisé : « ${p} ». Seuls les fichiers web (HTML, CSS, JS, images, polices, médias, PDF) sont acceptés.`, "BAD_TYPE");
  }
  // « msdn-env.js » est généré par la plateforme à partir des variables publiques.
  if (p.toLowerCase() === "msdn-env.js") throw new ApiError(400, "msdn-env.js est généré automatiquement par la plateforme.", "RESERVED");
  return p;
}

const MINERS = /coinhive|cryptonight|coinimp|webminepool|crypto-?loot|deepminer|minero\.cc/i;
const EXTERNAL_FORM = /<form\b[^>]*\baction\s*=\s*["']?\s*(?:https?:)?\/\//i;
const PASSWORD_FIELD = /<input\b[^>]*\btype\s*=\s*["']?password/i;
const BRAND_PHISHING = /(MS\s*Digital\s*Network|MSDN\s*(?:Membres|Fondateur)|Mobile\s*Money|MyNITA|AmanaTa|Orange\s*Money|Wave)/i;
const PIN_FIELD = /<input\b[^>]*(?:name|id|placeholder)\s*=\s*["'][^"']*(?:\bpin\b|code\s*secret|otp)/i;

/** Retourne les raisons de blocage (vide = fichier accepté). */
export const SECRET_KEY_RE = /sk_(live|test)_[A-Za-z0-9]{16,}|sk-(proj|ant)-[\w-]{20,}|ghp_[A-Za-z0-9]{36}|github_pat_\w{30,}|sb_secret_[\w-]{16,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|cm9sZSI6InNlcnZpY2Vfcm9sZ/;

export function scanText(path, text) {
  const reasons = [];
  if (SECRET_KEY_RE.test(text)) reasons.push(`${path} : clé secrète détectée. Retirez-la du site et remplacez-la chez le fournisseur.`);
  if (MINERS.test(text)) reasons.push(`${path} : script de minage de cryptomonnaie détecté.`);
  if (/html?$/.test(extensionOf(path))) {
    if (PASSWORD_FIELD.test(text) && EXTERNAL_FORM.test(text)) {
      reasons.push(`${path} : un formulaire envoie un mot de passe vers un autre site (hameçonnage possible).`);
    }
    if ((PASSWORD_FIELD.test(text) || PIN_FIELD.test(text)) && BRAND_PHISHING.test(text) && EXTERNAL_FORM.test(text) === false && /<form/i.test(text)) {
      reasons.push(`${path} : page demandant un code secret au nom de MSDN ou d’un service Mobile Money (imitation interdite).`);
    }
  }
  return reasons;
}
