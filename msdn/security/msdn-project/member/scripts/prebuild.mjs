import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const required = [
  "public/index.html",
  "public/utilisateur/index.html",
  "public/_headers",
  "src/worker.js",
  "wrangler.toml",
  "database.rules.json",
  "package.json",
  'server/_cloudflare-database.js',
  'server/vcf-shared-download.js',
  'scripts/test-cloudflare-database.mjs',
];
const missing = required.filter((file) => !existsSync(resolve(root, file)));
if (missing.length) {
  console.error(`Build MSDN interrompu : fichiers requis absents : ${missing.join(", ")}`);
  process.exit(1);
}

try {
  JSON.parse(readFileSync(resolve(root, "database.rules.json"), "utf8"));
  JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
} catch (error) {
  console.error(`Build MSDN interrompu : configuration JSON invalide (${error.message}).`);
  process.exit(1);
}

const cloudflare = readFileSync(resolve(root, "wrangler.toml"), "utf8");
if (!/directory\s*=\s*"\.\/public"/.test(cloudflare) || !/main\s*=\s*"src\/worker\.js"/.test(cloudflare)) {
  console.error('Build MSDN interrompu : la publication Cloudflare doit pointer vers public/ et src/worker.js et les actifs statiques public/.');
  process.exit(1);
}
const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
// .nvmrc est optionnel : les fichiers commençant par un point sont souvent ignorés par le glisser-déposer Cloudflare.
const nvmrcPath = resolve(root, ".nvmrc");
const nodeVersion = existsSync(nvmrcPath) ? readFileSync(nvmrcPath, "utf8").trim() : "22";
if (packageJson.engines?.node !== ">=22" || nodeVersion !== "22") {
  console.error("Build MSDN interrompu : package.json et wrangler.toml (et .nvmrc s'il existe) doivent cibler Node.js 22.");
  process.exit(1);
}

console.log("Pré-build MSDN OK : pages, Worker Cloudflare, actifs statiques, règles Firebase et configurations présents.");
