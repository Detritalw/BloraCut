import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createMediaService } from './media/service.js';
import { RenderError } from './renderer/errors.js';
import { createRenderPlan } from './renderer/plan.js';
import { createRenderProcessRunner } from './renderer/process.js';
import { createRenderOutputStore } from './renderer/output-store.js';

export { RenderError };

export function createRenderer({ mediaRoot = process.env.BLORACUT_MEDIA_DIR ?? path.resolve('data/media'), outputRoot = process.env.BLORACUT_RENDER_DIR ?? path.resolve('data/renders'), ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg', timeoutMs = 60_000, maxOutputBytes = 512 * 1024 * 1024 } = {}) {
  const absoluteMediaRoot = path.resolve(mediaRoot);
  const outputStore = createRenderOutputStore(outputRoot);
  const absoluteOutputRoot = outputStore.outputRoot;
  const media = createMediaService({ root: absoluteMediaRoot });
  const processRunner = createRenderProcessRunner({ ffmpeg, timeoutMs });

  return {
    cancel(jobId) { return processRunner.cancel(jobId); },
    openResult: outputStore.openResult,
    async render({ jobId = `job_${randomUUID()}`, project, trackId, signal }) {
      const filename = `render-${jobId.replace(/[^a-zA-Z0-9_-]/g, '')}-${randomUUID()}.mp4`;
      const outputPath = path.join(absoluteOutputRoot, filename);
      const plan = createRenderPlan({ project, trackId, mediaRoot: absoluteMediaRoot, outputPath });
      await mkdir(absoluteOutputRoot, { recursive: true, mode: 0o700 });
      for (const clip of plan.ordered) {
        const asset = project.assets.find((item) => item.assetId === clip.assetId);
        const opened = await media.openAsset(asset.storageName);
        await opened.handle.close();
      }
      const cancel = () => { this.cancel(jobId); };
      if (signal?.aborted) throw new RenderError('RENDER_CANCELLED', '渲染已取消。');
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        await processRunner.execute(jobId, plan.args, outputPath);
        const fileInfo = await stat(outputPath);
        if (fileInfo.size > maxOutputBytes) throw new RenderError('RENDER_OUTPUT_TOO_LARGE', '渲染结果超过 PoC 输出大小限制。');
        const metadata = await media.inspectFile(outputPath);
        const durationSec = metadata.durationSec;
        const expectedDuration = plan.expectedDuration;
        if (Math.abs(durationSec - expectedDuration) > Math.max(0.15, expectedDuration * 0.03)) throw new RenderError('RENDER_DURATION_MISMATCH', `输出时长 ${durationSec}s 与预期 ${expectedDuration}s 不一致。`);
        return { jobId, projectId: project.projectId, revision: project.revision, filename, byteSize: fileInfo.size, durationSec, streams: metadata.streams, status: 'completed', renderer: 'ffmpeg-poc', limitations: ['single-video-track', '1x-speed', 'no-effects', 'h264-aac-poc'] };
      } catch (error) {
        await rm(outputPath, { force: true }).catch(() => {});
        throw error;
      } finally { signal?.removeEventListener('abort', cancel); }
    },
  };
}
