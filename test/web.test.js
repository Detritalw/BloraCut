import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const root = fileURLToPath(new URL('..', import.meta.url));

test('workbench inline module parses as JavaScript', async () => {
  const html = await readFile(path.join(root, 'src/web/index.html'), 'utf8');
  const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(match, 'inline module script exists');
  const temporary = path.join(os.tmpdir(), `bloracut-inline-${randomUUID()}.mjs`);
  try {
    await writeFile(temporary, match[1], { flag: 'wx' });
    const checked = spawnSync(process.execPath, ['--check', temporary], { encoding: 'utf8' });
    assert.equal(checked.status, 0, checked.stderr || checked.stdout);
  } finally { await rm(temporary, { force: true }); }
});
