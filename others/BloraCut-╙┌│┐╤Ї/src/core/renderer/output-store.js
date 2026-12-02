import { lstat, open } from 'node:fs/promises';
import path from 'node:path';

export function createRenderOutputStore(root) {
  const outputRoot = path.resolve(root);

  async function openResult(filename) {
    if (typeof filename !== 'string' || !filename || path.basename(filename) !== filename) return null;
    const resultPath = path.join(outputRoot, filename);
    const before = await lstat(resultPath).catch(() => null);
    if (!before?.isFile() || before.isSymbolicLink()) return null;
    const handle = await open(resultPath, 'r').catch(() => null);
    if (!handle) return null;
    const info = await handle.stat().catch(async () => { await handle.close(); return null; });
    if (!info?.isFile() || info.dev !== before.dev || info.ino !== before.ino) { await handle.close(); return null; }
    return { handle, stats: info };
  }

  return { outputRoot, openResult };
}
