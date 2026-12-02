import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = path.join(root, 'src/cli/backup.js');

function run(args, env) { return spawnSync(process.execPath, [cli, ...args], { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 10_000 }); }

test('backup CLI creates, verifies and previews a bundle without restore command', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bloracut-backup-cli-'));
  try {
    const dataDir = path.join(dir, 'state'); const mediaDir = path.join(dir, 'assets'); const renderDir = path.join(dir, 'render'); const destination = path.join(dir, 'backup');
    await Promise.all([mkdir(dataDir), mkdir(mediaDir), mkdir(renderDir)]);
    await writeFile(path.join(dataDir, 'projects.json'), JSON.stringify({ schemaVersion: 1, projects: [{ projectId: 'prj_cli', name: 'CLI', revision: 0, assets: [{ assetId: 'ast_meta', kind: 'video', displayName: 'metadata', status: 'registered' }], timeline: { tracks: [] } }], jobs: [] }));
    const env = { BLORACUT_DATA_FILE: path.join(dataDir, 'projects.json'), BLORACUT_MEDIA_DIR: mediaDir, BLORACUT_RENDER_DIR: renderDir };
    const created = run(['create', destination], env);
    assert.equal(created.status, 0, created.stderr);
    const verified = run(['verify', destination], env);
    assert.equal(verified.status, 0, verified.stderr);
    assert.equal(JSON.parse(verified.stdout).ok, true);
    const preview = run(['preview', destination], env);
    assert.equal(preview.status, 0, preview.stderr);
    assert.equal(JSON.parse(preview.stdout).preview.projects[0].projectId, 'prj_cli');
    const refused = run(['create', destination], env);
    assert.equal(refused.status, 1);
    const restore = run(['restore', destination], env);
    assert.equal(restore.status, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
