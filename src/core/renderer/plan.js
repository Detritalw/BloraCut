import path from 'node:path';
import { RenderError } from './errors.js';

export function createRenderPlan({ project, trackId, mediaRoot, outputPath }) {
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
  const sources = ordered.map((clip) => {
    const asset = project.assets.find((item) => item.assetId === clip.assetId);
    if (!asset?.storageName || !['video', 'audio'].includes(asset.kind)) throw new RenderError('ASSET_NOT_RENDERABLE', 'All clips must reference imported video/audio assets.');
    if (asset.kind !== 'video') throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC renderer currently supports video clips only.');
    const resolvedAsset = path.resolve(mediaRoot, asset.storageName);
    if (path.dirname(resolvedAsset) !== mediaRoot) throw new RenderError('ASSET_NOT_RENDERABLE', 'Asset is outside managed media storage.');
    return { clip, file: path.join(mediaRoot, asset.storageName) };
  });
  const inputs = sources.flatMap((source) => ['-i', source.file]);
  const filters = sources.map((source, index) => {
    const start = source.clip.sourceInSec;
    const end = source.clip.sourceOutSec;
    return `[${index}:v:0]trim=start=${start}:end=${end},setpts=PTS-STARTPTS[v${index}];[${index}:a:0]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS[a${index}]`;
  }).join(';');
  const videoInputs = sources.map((_, index) => `[v${index}]`).join('');
  const audioInputs = sources.map((_, index) => `[a${index}]`).join('');
  const graph = `${filters};${videoInputs}concat=n=${sources.length}:v=1:a=0[vout];${audioInputs}concat=n=${sources.length}:v=0:a=1[aout]`;
  const args = ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, '-filter_complex', graph, '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', outputPath];
  return { args, ordered, expectedDuration: ordered.reduce((sum, clip) => sum + clip.sourceOutSec - clip.sourceInSec, 0) };
}
