import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, '..');
const errors = [];
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const full = path.join(dir, entry.name);
  if (entry.isDirectory()) return ['node_modules', '.git', '.wrangler'].includes(entry.name) ? [] : walk(full);
  return [full];
});
const files = walk(project);
const jsFiles = files.filter(file => /\.(?:mjs|js|cjs)$/.test(file));
for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) errors.push(`Syntaxe invalide: ${path.relative(project, file)}\n${result.stderr || result.stdout}`);
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(/(?:from\s*|import\s*\()(['"])(\.\.?\/[^'"]+)\1/g)) {
    const spec = match[2];
    const cleanSpec = spec.split(/[?#]/, 1)[0];
    const target = path.resolve(path.dirname(file), cleanSpec);
    if (!fs.existsSync(target)) errors.push(`Import local introuvable: ${path.relative(project, file)} -> ${spec}`);
  }
}
for (const file of files.filter(file => /\.(?:json|webmanifest)$/.test(file))) {
  try { JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { errors.push(`JSON invalide: ${path.relative(project, file)} (${error.message})`); }
}
const worker = path.join(project, 'src', 'worker.js');
if (!fs.existsSync(worker)) errors.push('Point d’entrée src/worker.js absent.');
else {
  const source = fs.readFileSync(worker, 'utf8');
  if (!source.includes("'chariow-sales-sync'")) errors.push('Route API REST Chariow absente du Worker.');
  if (!source.includes("'my-chariow'")) errors.push('Route boutique Chariow absente du Worker.');
}
if (errors.length) {
  console.error(errors.join('\n\n'));
  process.exit(1);
}
console.log(`Audit intégrité OK : ${jsFiles.length} fichiers JavaScript vérifiés, imports locaux résolus, JSON valides et routes Chariow présentes.`);
