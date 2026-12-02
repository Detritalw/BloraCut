import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createProjectStore } from '../../src/core/projects.js';

export async function withProjectStore(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-store-test-'));
  const filePath = path.join(directory, 'data.json');
  try {
    const store = createProjectStore({ filePath });
    await store.ready();
    await run(store, filePath);
  } finally { await rm(directory, { recursive: true, force: true }); }
}
