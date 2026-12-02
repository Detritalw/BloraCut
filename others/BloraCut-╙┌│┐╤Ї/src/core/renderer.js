import { randomUUID } from 'node:crypto';
import { lstat, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createMediaService } from './media/service.js';
import { RenderError } from './renderer/errors.js';
import { createRenderPlan } from './renderer/plan.js';
import { createRenderProcessRunner } from './renderer/process.js';
import { createRenderOutputStore } from './renderer/output-store.js';

export { RenderError };

export function createRenderer({ mediaRoot = process.env.BLORACUT_MEDIA_DIR ?? path.resolve('data/media'), outputRoot = process.env.BLORACUT_RENDER_DIR ?? path.resolve('data/renders'), ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg', timeoutMs = 60_000, maxOutputBytes = 512 * 1024 * 1024, mediaService, processRunner } = {}) {
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0) throw new TypeError('maxOutputBytes must be a positive safe integer');
  const absoluteMediaRoot = path.resolve(mediaRoot);
  const outputStore = createRenderOutputStore(outputRoot);
  const absoluteOutputRoot = outputStore.outputRoot;
  const media = mediaService ?? createMediaService({ root: absoluteMediaRoot });
  const rendererProcess = processRunner ?? createRenderProcessRunner({ ffmpeg, timeoutMs });

  return {
    cancel(jobId) { return rendererProcess.cancel(jobId); },
    openResult: outputStore.openResult,
    async render({ jobId = `job_${randomUUID()}`, project, trackId, signal }) {
      const filename = `render-${jobId.replace(/[^a-zA-Z0-9_-]/g, '')}-${randomUUID()}.mp4`;
      const outputPath = path.join(absoluteOutputRoot, filename);
      const plan = createRenderPlan({ project, trackId, mediaRoot: absoluteMediaRoot, outputPath });
      await mkdir(absoluteOutputRoot, { recursive: true, mode: 0o700 });
      const openedSources = [];
      try {
        for (const source of [...plan.sources, ...(plan.musicSources ?? [])]) openedSources.push(await media.openAsset(source.asset.storageName));
      } finally {
        await Promise.all(openedSources.map(({ handle }) => handle.close()));
      }
      const cancel = () => { this.cancel(jobId); };
      if (signal?.aborted) throw new RenderError('RENDER_CANCELLED', '渲染已取消。');
      signal?.addEventListener('abort', cancel, { once: true });
      let outputIdentity;
      try {
        await rendererProcess.execute(jobId, plan.args, outputPath);
        const fileInfo = await lstat(outputPath);
        if (!fileInfo.isFile() || fileInfo.isSymbolicLink()) throw new RenderError('RENDER_OUTPUT_INVALID', '渲染结果不是普通文件。');
        outputIdentity = { dev: fileInfo.dev, ino: fileInfo.ino };
        if (fileInfo.size > maxOutputBytes) throw new RenderError('RENDER_OUTPUT_TOO_LARGE', '渲染结果超过 PoC 输出大小限制。');
        const metadata = await media.inspectFile(outputPath);
        const durationSec = metadata.durationSec;
        const expectedDuration = plan.expectedDuration;
        if (Math.abs(durationSec - expectedDuration) > Math.max(0.15, expectedDuration * 0.03)) throw new RenderError('RENDER_DURATION_MISMATCH', `输出时长 ${durationSec}s 与预期 ${expectedDuration}s 不一致。`);
        const limitations = ['single-video-track', '1x-speed', 'no-effects', 'h264-aac-poc'];
        if (plan.musicSources?.length) limitations.push('bgm-mix', 'original-audio-gain');
        return { jobId, projectId: project.projectId, revision: project.revision, filename, byteSize: fileInfo.size, durationSec, streams: metadata.streams, status: 'completed', renderer: 'ffmpeg-poc', limitations };
      } catch (error) {
        outputIdentity ??= await fileIdentity(outputPath);
        if (outputIdentity) {
          const current = await lstat(outputPath).catch(() => null);
          if (current?.isFile() && !current.isSymbolicLink() && current.dev === outputIdentity.dev && current.ino === outputIdentity.ino) {
            try {
              await rm(outputPath, { force: true });
            } catch (cleanupError) {
              if (error && typeof error === 'object') error.cleanupError = cleanupError.message;
              else throw new RenderError('RENDER_CLEANUP_FAILED', `渲染失败且输出清理失败：${cleanupError.message}`);
            }
          }
        }
        throw error;
      } finally { signal?.removeEventListener('abort', cancel); }
    },
  };
}

async function fileIdentity(filePath) {
  const info = await lstat(filePath).catch(() => null);
  return info?.isFile() && !info.isSymbolicLink() ? { dev: info.dev, ino: info.ino } : null;
}
