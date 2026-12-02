import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const webRoot = path.join(fileURLToPath(new URL('..', import.meta.url)), 'src/web');

async function listWebModules(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listWebModules(full));
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

test('all browser modules parse as JavaScript', async () => {
  const modules = await listWebModules(webRoot);
  assert.ok(modules.length >= 8, `expected split web modules, found ${modules.length}`);
  for (const module of modules) {
    const checked = spawnSync(process.execPath, ['--check', module], { encoding: 'utf8' });
    assert.equal(checked.status, 0, `${module}: ${checked.stderr || checked.stdout}`);
  }
});
