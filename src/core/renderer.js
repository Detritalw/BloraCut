import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createMediaService } from './media.js';

export class RenderError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function createRenderer({ mediaRoot = process.env.BLORACUT_MEDIA_DIR ?? path.resolve('data/media'), outputRoot = process.env.BLORACUT_RENDER_DIR ?? path.resolve('data/renders'), ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg', timeoutMs = 60_000, maxOutputBytes = 512 * 1024 * 1024 } = {}) {
  const absoluteMediaRoot = path.resolve(mediaRoot);
  const absoluteOutputRoot = path.resolve(outputRoot);
  const active = new Map();
  const media = createMediaService({ root: absoluteMediaRoot });

  function execute(jobId, args, outputPath) {
    return new Promise((resolve, reject) => {
      const child = spawn(ffmpeg, args, { shell: false, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      active.set(jobId, child);
      let stderr = '';
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
      child.once('error', (error) => { clearTimeout(timer); active.delete(jobId); reject(new RenderError('RENDER_START_FAILED', error.message)); });
      child.once('close', (code, signal) => {
        clearTimeout(timer);
        active.delete(jobId);
        if (signal === 'SIGTERM' || signal === 'SIGKILL') return reject(new RenderError(timedOut ? 'RENDER_TIMEOUT' : 'RENDER_CANCELLED', timedOut ? '渲染超时。' : '渲染已取消。'));
        if (code !== 0) return reject(new RenderError('RENDER_FAILED', stderr.slice(-1200)));
        resolve(outputPath);
      });
    });
  }

  return {
    outputRoot: absoluteOutputRoot,
    cancel(jobId) { const child = active.get(jobId); if (!child) return false; child.kill('SIGTERM'); const timer = setTimeout(() => child.kill('SIGKILL'), 2500); timer.unref(); return true; },
    async render({ jobId = `job_${randomUUID()}`, project, trackId, signal }) {
      if (!project || !Number.isSafeInteger(project.revision)) throw new RenderError('INVALID_RENDER_INPUT', 'Render input requires a project revision.');
      const track = project.timeline?.tracks?.find((item) => item.trackId === trackId);
      if (!track || track.kind !== 'video' || track.clips.length === 0) throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC renderer requires a non-empty single video track.');
      const clips = track.clips;
      if (clips.some((clip) => !Number.isFinite(clip.sourceInSec) || !Number.isFinite(clip.sourceOutSec) || clip.sourceOutSec <= clip.sourceInSec || !Number.isFinite(clip.timelineStartSec) || clip.timelineStartSec < 0 || (clip.speed?.rate ?? 1) !== 1 || clip.effects?.length)) throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC supports constant 1× clips without effects only.');
      const ordered = [...clips].sort((a, b) => a.timelineStartSec - b.timelineStartSec);
      let expectedStart = 0;
      for (const clip of ordered) {
        if (Math.abs(clip.timelineStartSec - expectedStart) > 0.001) throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC requires clips to be contiguous without timeline gaps or overlaps.');
        expectedStart += clip.sourceOutSec - clip.sourceInSec;
      }
      if (ordered.some((clip) => clip.sourceOutSec > (project.assets.find((asset) => asset.assetId === clip.assetId)?.durationSec ?? Infinity))) throw new RenderError('SOURCE_RANGE_EXCEEDED', 'Clip source range exceeds asset duration.');
      const sources = [];
      for (const clip of ordered) {
        const asset = project.assets.find((item) => item.assetId === clip.assetId);
        if (!asset?.storageName || !['video', 'audio'].includes(asset.kind)) throw new RenderError('ASSET_NOT_RENDERABLE', 'All clips must reference imported video/audio assets.');
        if (asset.kind !== 'video') throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC renderer currently supports video clips only.');
        const opened = await media.openAsset(asset.storageName);
        await opened.handle.close();
        if (path.dirname(path.resolve(absoluteMediaRoot, asset.storageName)) !== absoluteMediaRoot) throw new RenderError('ASSET_NOT_RENDERABLE', 'Asset is outside managed media storage.');
        sources.push({ clip, file: path.join(absoluteMediaRoot, asset.storageName) });
      }
      const inputs = [];
      for (const source of sources) inputs.push('-i', source.file);
      const filters = sources.map((source, index) => {
        const start = source.clip.sourceInSec;
        const end = source.clip.sourceOutSec;
        return `[${index}:v:0]trim=start=${start}:end=${end},setpts=PTS-STARTPTS[v${index}];[${index}:a:0]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS[a${index}]`;
      }).join(';');
      const videoInputs = sources.map((_, index) => `[v${index}]`).join('');
      const audioInputs = sources.map((_, index) => `[a${index}]`).join('');
      const graph = `${filters};${videoInputs}concat=n=${sources.length}:v=1:a=0[vout];${audioInputs}concat=n=${sources.length}:v=0:a=1[aout]`;
      await mkdir(absoluteOutputRoot, { recursive: true, mode: 0o700 });
      const filename = `render-${jobId.replace(/[^a-zA-Z0-9_-]/g, '')}-${randomUUID()}.mp4`;
      const outputPath = path.join(absoluteOutputRoot, filename);
      const args = ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, '-filter_complex', graph, '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', outputPath];
      const cancel = () => { this.cancel(jobId); };
      if (signal?.aborted) throw new RenderError('RENDER_CANCELLED', '渲染已取消。');
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        await execute(jobId, args, outputPath);
        const fileInfo = await stat(outputPath);
        if (fileInfo.size > maxOutputBytes) throw new RenderError('RENDER_OUTPUT_TOO_LARGE', '渲染结果超过 PoC 输出大小限制。');
        const metadata = await media.inspectFile(outputPath);
        const durationSec = metadata.durationSec;
        const expectedDuration = ordered.reduce((sum, clip) => sum + clip.sourceOutSec - clip.sourceInSec, 0);
        if (Math.abs(durationSec - expectedDuration) > Math.max(0.15, expectedDuration * 0.03)) throw new RenderError('RENDER_DURATION_MISMATCH', `输出时长 ${durationSec}s 与预期 ${expectedDuration}s 不一致。`);
        return { jobId, projectId: project.projectId, revision: project.revision, filename, byteSize: fileInfo.size, durationSec, streams: metadata.streams, status: 'completed', renderer: 'ffmpeg-poc', limitations: ['single-video-track', '1x-speed', 'no-effects', 'h264-aac-poc'] };
      } catch (error) {
        await rm(outputPath, { force: true }).catch(() => {});
        throw error;
      } finally { signal?.removeEventListener('abort', cancel); }
    },
  };
}
