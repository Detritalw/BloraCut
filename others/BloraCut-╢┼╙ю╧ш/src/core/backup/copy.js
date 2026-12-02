import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { lstat, open, rm } from 'node:fs/promises';
import { finished } from 'node:stream/promises';
import { BackupError } from './errors.js';

export async function openRegularFile(filePath, displayPath) {
  const linkInfo = await lstat(filePath).catch(() => null);
  if (!linkInfo) throw new BackupError('SOURCE_MISSING', '备份源文件不存在。', { member: displayPath });
  if (linkInfo.isSymbolicLink() || !linkInfo.isFile()) throw new BackupError('UNSAFE_SOURCE_TYPE', '备份只支持普通文件，拒绝符号链接或特殊文件。', { member: displayPath });
  const handle = await open(filePath, 'r');
  const opened = await handle.stat();
  if (!opened.isFile() || opened.dev !== linkInfo.dev || opened.ino !== linkInfo.ino) {
    await handle.close();
    throw new BackupError('SOURCE_CHANGED', '备份源在打开前发生变化。', { member: displayPath });
  }
  return { handle, stat: opened };
}

export async function copyAndHash(source, destination, relativePath, limits, total, expectedSourceStat) {
  const { handle, stat: before } = await openRegularFile(source, relativePath);
  if (expectedSourceStat && (before.dev !== expectedSourceStat.dev || before.ino !== expectedSourceStat.ino || before.size !== expectedSourceStat.size || before.mtimeMs !== expectedSourceStat.mtimeMs)) {
    await handle.close();
    throw new BackupError('SOURCE_CHANGED', '备份前源文件已发生变化。', { member: relativePath });
  }
  if (before.size > limits.maxFileBytes || total.value + before.size > limits.maxTotalBytes) {
    await handle.close();
    throw new BackupError('BACKUP_SIZE_LIMIT', '备份文件或总容量超出限制。', { member: relativePath });
  }
  const hash = createHash('sha256');
  let bytes = 0;
  const output = createWriteStream(destination, { flags: 'wx', mode: 0o600 });
  const writeCompletion = finished(output);
  writeCompletion.catch(() => {});
  function waitForDrain() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => { output.off('drain', onDrain); };
      const finish = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve();
      };
      const onDrain = () => finish();
      output.once('drain', onDrain);
      writeCompletion.then(() => finish(), finish);
    });
  }
  try {
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      bytes += chunk.length;
      if (bytes > limits.maxFileBytes || total.value + bytes > limits.maxTotalBytes) throw new BackupError('BACKUP_SIZE_LIMIT', '备份文件或总容量超出限制。', { member: relativePath });
      hash.update(chunk);
      if (!output.write(chunk)) await waitForDrain();
    }
    output.end();
    await writeCompletion;
    const afterHandle = await handle.stat();
    const afterPath = await lstat(source);
    if (bytes !== before.size || afterHandle.dev !== before.dev || afterHandle.ino !== before.ino || afterHandle.size !== before.size || afterHandle.mtimeMs !== before.mtimeMs || afterPath.isSymbolicLink() || afterPath.dev !== before.dev || afterPath.ino !== before.ino || afterPath.size !== before.size || afterPath.mtimeMs !== before.mtimeMs) throw new BackupError('SOURCE_CHANGED', '备份期间源文件发生变化。', { member: relativePath });
    total.value += bytes;
    return { path: relativePath, size: bytes, sha256: hash.digest('hex') };
  } catch (error) {
    const closeCompletion = output.closed ? Promise.resolve() : new Promise((resolve) => output.once('close', resolve));
    output.destroy();
    await closeCompletion;
    await rm(destination, { force: true }).catch(() => {});
    throw error;
  } finally { await handle.close().catch(() => {}); }
}
