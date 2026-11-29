// Syntax gate for every source/test module (module-map rule 4: keep in sync
// when adding files — this script discovers them automatically).
import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

async function collect(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(full));
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

const files = [...await collect('src'), ...await collect('test'), ...await collect('scripts')].sort();
let failed = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) { failed += 1; console.error(`${file}\n${result.stderr}`); }
}
console.log(`syntax check: ${files.length} files, ${failed} failed`);
process.exit(failed ? 1 : 0);
