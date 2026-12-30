import { build } from "esbuild";
import { resolve } from "node:path";

const root = process.cwd();
if (Number(process.versions.node.split(".")[0]) < 22) {
  console.error("Build MSDN interrompu : Node.js 22 ou supérieur est requis.");
  process.exit(1);
}

for (const entry of ["src/worker.js"]) {
  try {
    // write: false -> vérifie seulement que le bundling réussit, sans rien écrire sur le disque
    await build({
      entryPoints: [resolve(root, entry)],
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      outdir: resolve(root, ".bundle-check-unused"),
      write: false,
      logLevel: "silent",
    });
  } catch (error) {
    console.error(error?.message || error);
    console.error(`Build MSDN interrompu : bundling Cloudflare impossible pour ${entry}.`);
    process.exit(1);
  }
}
console.log("Analyse des imports du Worker Cloudflare OK : src/worker.js et ses imports locaux.");
