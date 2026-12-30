import fs from 'node:fs';
import path from 'node:path';
// Portable : « npm i -g typescript » ou TYPESCRIPT_PATH=/chemin/vers/typescript.js ; racine = dossier msdn_work.
import { createRequire } from 'node:module';
const ts = createRequire(import.meta.url)(process.env.TYPESCRIPT_PATH || 'typescript');
const root = process.argv[2] || new URL('..', import.meta.url).pathname;
const skip = new Set(['node_modules','.git','.wrangler','dist','build','.output']);
const counts = { js: 0, ts: 0, json: 0, errors: [] };
function walk(dir) {
  for (const ent of fs.readdirSync(dir, {withFileTypes:true})) {
    if (ent.isDirectory()) { if (!skip.has(ent.name)) walk(path.join(dir,ent.name)); continue; }
    const file = path.join(dir, ent.name);
    const ext = path.extname(ent.name).toLowerCase();
    if (ext === '.json' || ext === '.jsonc') {
      counts.json++;
      const source = fs.readFileSync(file,'utf8');
      if (ext === '.json') {
        try { JSON.parse(source); } catch(e) { counts.errors.push(`${file}: JSON ${e.message}`); }
      } else {
        const parsed = ts.parseConfigFileTextToJson(file, source);
        if (parsed.error) counts.errors.push(`${file}: JSONC ${ts.flattenDiagnosticMessageText(parsed.error.messageText,' ')}`);
      }
    }
    if (['.js','.mjs','.cjs','.ts','.tsx'].includes(ext)) {
      const isTs = ext === '.ts' || ext === '.tsx';
      if (isTs) counts.ts++; else counts.js++;
      const scriptKind = ext === '.tsx' ? ts.ScriptKind.TSX : ext === '.ts' ? ts.ScriptKind.TS : ts.ScriptKind.JS;
      const source = fs.readFileSync(file,'utf8');
      const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind);
      for (const d of sf.parseDiagnostics ?? []) {
        counts.errors.push(`${file}: ${ts.flattenDiagnosticMessageText(d.messageText,' ')}`);
      }
    }
  }
}
walk(root);
console.log(JSON.stringify(counts, null, 2));
if (counts.errors.length) process.exitCode = 1;
