import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { migrateProjectStore, recoverInterruptedJobs } from './persistence.js';

export function createProjectFilePersistence(filePath) {
  async function load() {
    await mkdir(path.dirname(filePath), { recursive: true });
    try {
      const parsed = JSON.parse(await readFile(filePath, 'utf8'));
      const loaded = migrateProjectStore(parsed);
      const state = loaded.state;
      const recovered = recoverInterruptedJobs(state);
      return { state, changed: loaded.migrated || recovered };
    } catch (error) {
      if (error.code === 'ENOENT') return { state: { schemaVersion: 1, projects: [], jobs: [] }, changed: false };
      throw new Error(`无法读取项目数据：${error.message}`, { cause: error });
    }
  }

  async function save(state) {
    await mkdir(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(state, null, 2), { mode: 0o600, flag: 'wx' });
    await rename(temporary, filePath);
  }

  return { load, save };
}
