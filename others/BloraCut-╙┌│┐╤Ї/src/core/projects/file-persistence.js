import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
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
    const serialized = JSON.stringify(state, null, 2);
    if (serialized === undefined) throw new Error('项目数据无法序列化');
    const validation = migrateProjectStore(JSON.parse(serialized));
    if (validation.migrated) throw new Error('保存项目数据必须使用当前 schemaVersion');
    await mkdir(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, serialized, { mode: 0o600, flag: 'wx' });
      await rename(temporary, filePath);
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
  }

  return { load, save };
}
