import path from 'node:path';
import { RenderError } from './errors.js';
import { isValidClipPlayback } from '../projects/timeline-validation.js';
import { buildAudioPlan } from './audio-plan.js';

export function createRenderPlan({ project, trackId, mediaRoot, outputPath }) {
  if (!project || !Number.isSafeInteger(project.revision) || !Array.isArray(project.assets)
    || !project.timeline || typeof project.timeline !== 'object' || Array.isArray(project.timeline)
    || typeof mediaRoot !== 'string' || !mediaRoot
    || typeof outputPath !== 'string' || !outputPath) throw new RenderError('INVALID_RENDER_INPUT', 'Render input requires a valid project, media root and output path.');
  if (path.extname(outputPath).toLowerCase() !== '.mp4' || !path.basename(outputPath)) {
    throw new RenderError('INVALID_RENDER_INPUT', 'Render output must be an MP4 file path.');
  }
  if (!Array.isArray(project.timeline.tracks)) throw new RenderError('UNSUPPORTED_SEQUENCE', 'Timeline tracks must be a list.');
  if (typeof trackId !== 'string' || !trackId) throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC renderer requires a non-empty video track ID.');
  const matchingTracks = project.timeline.tracks.filter((item) => item?.trackId === trackId);
  if (matchingTracks.length > 1) throw new RenderError('UNSUPPORTED_SEQUENCE', 'Timeline contains an ambiguous track ID.');
  const track = matchingTracks[0];
  if (!track || track.kind !== 'video' || !Array.isArray(track.clips) || track.clips.length === 0) throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC renderer requires a non-empty single video track.');
  const absoluteMediaRoot = path.resolve(mediaRoot);
  const assetsById = new Map(project.assets.filter((asset) => asset && typeof asset === 'object').map((asset) => [asset.assetId, asset]));
  const clips = track.clips;
  if (clips.some((clip) => !clip || typeof clip !== 'object' || !Number.isFinite(clip.sourceInSec) || !Number.isFinite(clip.sourceOutSec)
    || !Number.isFinite(clip.sourceOutSec - clip.sourceInSec) || clip.sourceOutSec <= clip.sourceInSec
    || !Number.isFinite(clip.timelineStartSec) || clip.timelineStartSec < 0 || !isValidClipPlayback(clip)
    || (clip.speed?.rate ?? 1) !== 1 || (clip.effects !== undefined && clip.effects.length))) throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC supports constant 1× clips without effects only.');
  const ordered = [...clips].sort((a, b) => a.timelineStartSec - b.timelineStartSec);
  let expectedStart = 0;
  for (const clip of ordered) {
    if (Math.abs(clip.timelineStartSec - expectedStart) > 0.001) throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC requires clips to be contiguous without timeline gaps or overlaps.');
    expectedStart += clip.sourceOutSec - clip.sourceInSec;
  }
  const sources = ordered.map((clip) => {
    const asset = assetsById.get(clip.assetId);
    if (!asset || typeof asset.storageName !== 'string' || !asset.storageName || !['video', 'audio'].includes(asset.kind)) throw new RenderError('ASSET_NOT_RENDERABLE', 'All clips must reference imported video/audio assets.');
    if (asset.kind !== 'video') throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC renderer currently supports video clips only.');
    if (asset.durationSec !== undefined && (!Number.isFinite(asset.durationSec) || asset.durationSec <= 0)) throw new RenderError('ASSET_NOT_RENDERABLE', 'Asset duration metadata is invalid.');
    if (asset.durationSec !== undefined && (clip.sourceInSec >= asset.durationSec || clip.sourceOutSec > asset.durationSec)) throw new RenderError('SOURCE_RANGE_EXCEEDED', 'Clip source range exceeds asset duration.');
    const resolvedAsset = path.resolve(absoluteMediaRoot, asset.storageName);
    if (path.dirname(resolvedAsset) !== absoluteMediaRoot) throw new RenderError('ASSET_NOT_RENDERABLE', 'Asset is outside managed media storage.');
    return { clip, asset, file: resolvedAsset };
  });
  const audioPlan = buildAudioPlan({ project, videoTrack: track, mediaRoot: absoluteMediaRoot, assetsById, firstInputIndex: sources.length });
  const inputs = [...sources.flatMap((source) => ['-i', source.file]), ...audioPlan.musicSources.flatMap((source) => ['-i', source.file])];
  const filters = sources.map((source, index) => {
    const start = source.clip.sourceInSec;
    const end = source.clip.sourceOutSec;
    return `[${index}:v:0]trim=start=${start}:end=${end},setpts=PTS-STARTPTS[v${index}];[${index}:a:0]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS[a${index}]`;
  }).join(';');
  const videoInputs = sources.map((_, index) => `[v${index}]`).join('');
  const audioInputs = sources.map((_, index) => `[a${index}]`).join('');
  const musicFilter = audioPlan.musicSources.length
    ? `;${audioPlan.filterParts.join(';')};[original]${audioPlan.labels.join('')}amix=inputs=${audioPlan.musicSources.length + 1}:duration=first:dropout_transition=0:normalize=0[amix]`
    : '';
  const graph = `${filters};${videoInputs}concat=n=${sources.length}:v=1:a=0[vout];${audioInputs}concat=n=${sources.length}:v=0:a=1[aout];${audioPlan.originalFilter}${musicFilter}`;
  const audioOutput = audioPlan.musicSources.length ? '[amix]' : '[original]';
  const args = ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, '-filter_complex', graph, '-map', '[vout]', '-map', audioOutput, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', outputPath];
  return { args, ordered, sources, musicSources: audioPlan.musicSources, expectedDuration: ordered.reduce((sum, clip) => sum + clip.sourceOutSec - clip.sourceInSec, 0) };
}
