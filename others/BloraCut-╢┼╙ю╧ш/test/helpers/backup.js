import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export async function withBackupFixture(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-backup-'));
  const dataRoot = path.join(root, 'data');
  const mediaRoot = path.join(root, 'media');
  const renderRoot = path.join(root, 'renders');
  const outputParent = path.join(root, 'backups');
  await Promise.all([mkdir(dataRoot), mkdir(mediaRoot), mkdir(renderRoot), mkdir(outputParent)]);
  const storageName = `ast_${randomUUID()}.mp4`;
  const mediaPath = path.join(mediaRoot, storageName);
  const mediaBytes = Buffer.from('synthetic-video-payload');
  await writeFile(mediaPath, mediaBytes);
  const store = {
    schemaVersion: 1,
    projects: [{ projectId: 'prj_one', name: 'One', revision: 2, assets: [
      { assetId: storageName.slice(0, -4), kind: 'video', displayName: 'video.mp4', status: 'ready', storageName },
      { assetId: 'ast_meta-only', kind: 'video', displayName: 'external metadata', status: 'registered' },
    ], timeline: { tracks: [] } }],
    jobs: [],
  };
  const dataFile = path.join(dataRoot, 'projects.json');
  await writeFile(dataFile, JSON.stringify(store));
  await writeFile(path.join(renderRoot, 'render-result.mp4'), 'render excluded');
  try {
    await run({ root, dataRoot, mediaRoot, renderRoot, outputParent, dataFile, storageName, mediaPath, mediaBytes });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export function backupOptions(fixture, destination) {
  return { dataFile: fixture.dataFile, mediaRoot: fixture.mediaRoot, renderRoot: fixture.renderRoot, destination };
}
