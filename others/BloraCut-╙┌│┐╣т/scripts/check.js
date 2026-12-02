// Syntax gate for every source/test module (module-map rule 4: keep in sync
// when adding files — this script discovers them automatically).
import { readFile, readdir } from 'node:fs/promises';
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

async function collectWebMarkup(directory = 'src/web') {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectWebMarkup(full));
    else if (entry.name.endsWith('.css') || entry.name.endsWith('.html')) files.push(full);
  }
  return files;
}

const files = [...await collect('src'), ...await collect('test'), ...await collect('scripts')].sort();
const webMarkup = await collectWebMarkup();
let failed = 0;
const maxSourceLines = 200;
const maxJavaScriptLineLength = 800;
const maxWebMarkupLineLength = 500;
for (const file of files) {
  const source = await readFile(file, 'utf8');
  const lineCount = source.length === 0 ? 0 : source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
  if (lineCount > maxSourceLines) {
    const owner = file.startsWith(`src${path.sep}`) ? 'source' : file.startsWith(`test${path.sep}`) ? 'test' : 'script';
    failed += 1;
    console.error(`${file}: ${lineCount} lines exceeds ${maxSourceLines}-line ${owner} module limit`);
  }
  const longLines = source.split('\n').map((line, index) => ({ number: index + 1, length: line.length }))
    .filter(({ length }) => length > maxJavaScriptLineLength);
  if (longLines.length) {
    failed += 1;
    console.error(`${file}: lines ${longLines.map(({ number, length }) => `${number} (${length})`).join(', ')} exceed ${maxJavaScriptLineLength} characters`);
  }
}
for (const file of webMarkup) {
  const source = await readFile(file, 'utf8');
  const lineCount = source.length === 0 ? 0 : source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
  if (lineCount > maxSourceLines) {
    failed += 1;
    console.error(`${file}: ${lineCount} lines exceeds ${maxSourceLines}-line browser markup module limit`);
  }
  const oversizedLines = source.split('\n').map((line, index) => ({ number: index + 1, length: line.length })).filter(({ length }) => length > maxWebMarkupLineLength);
  if (oversizedLines.length) {
    failed += 1;
    console.error(`${file}: lines ${oversizedLines.map(({ number, length }) => `${number} (${length})`).join(', ')} exceed ${maxWebMarkupLineLength} characters`);
  }
}
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) { failed += 1; console.error(`${file}\n${result.stderr}`); }
}
console.log(`syntax check: ${files.length} files, ${failed} failed`);
process.exit(failed ? 1 : 0);
