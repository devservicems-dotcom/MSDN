import { cp, mkdir, copyFile, access } from "node:fs/promises";

// Le build écrit ses fichiers publics dans dist/client (version actuelle de l'outillage)
// ou dans .output/public (ancienne version). Les deux emplacements sont pris en charge.
const candidates = ["dist/client", ".output/public"];
let prepared = 0;
for (const root of candidates) {
  try {
    await access(`${root}/assets`);
  } catch {
    continue;
  }
  await mkdir(`${root}/growth`, { recursive: true });
  await cp(`${root}/assets`, `${root}/growth/assets`, { recursive: true });
  await cp(`${root}/icons`, `${root}/growth/icons`, { recursive: true });
  for (const file of ["favicon.svg", "manifest.webmanifest", "sw.js"]) {
    await copyFile(`${root}/${file}`, `${root}/growth/${file}`);
  }
  prepared += 1;
  console.log(`Prepared same-origin Growth assets under ${root}/growth`);
}
if (prepared === 0) {
  console.error("Aucun dossier public construit (dist/client ou .output/public) : lancez d'abord vite build.");
  process.exit(1);
}
