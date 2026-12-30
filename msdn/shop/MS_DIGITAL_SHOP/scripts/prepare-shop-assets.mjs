import { cp, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

// Cloudflare serves assets by URL path. The app lives at /shop, so mirror the built public
// files under <public>/shop without moving the root files. The build writes its public files
// to dist/client or to .output/public depending on the environment: both are handled.
const candidates = [join(process.cwd(), "dist", "client"), join(process.cwd(), ".output", "public")];
let prepared = 0;
for (const publicDir of candidates) {
  const entries = await readdir(publicDir, { withFileTypes: true }).catch(() => []);
  const files = entries.filter((entry) => entry.name !== "shop");
  if (files.length === 0) {
    continue;
  }
  const shopDir = join(publicDir, "shop");
  await mkdir(shopDir, { recursive: true });
  await Promise.all(
    files.map((entry) =>
      cp(join(publicDir, entry.name), join(shopDir, entry.name), { recursive: true, force: true }),
    ),
  );
  prepared += 1;
  console.log(`MS Digital Shop assets prepared under ${publicDir}/shop`);
}
if (prepared === 0) {
  console.error("Aucun dossier public construit (dist/client ou .output/public) : lancez d'abord vite build.");
  process.exit(1);
}
