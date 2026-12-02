import path from 'node:path';
import { RenderError } from './errors.js';
import { audioClipTimelineDuration, isValidAudioClipSettings, originalAudioGain } from '../projects/audio-track.js';

// Builds BGM inputs/filters for the single render plan. The caller appends the
// returned filter parts after the video/original-audio concat label [aout].
export function buildAudioPlan({ project, videoTrack, mediaRoot, assetsById, firstInputIndex }) {
  const musicSources = [];
  const filterParts = [];
  const labels = [];
  const audioTracks = project.timeline.tracks.filter((track) => track.kind === 'audio');
  for (const track of audioTracks) {
    if (!Array.isArray(track.clips)) throw new RenderError('UNSUPPORTED_SEQUENCE', 'Audio track clips must be a list.');
    for (const clip of track.clips) {
      musicSources.push(createMusicSource({ clip, assetsById, mediaRoot, firstInputIndex, index: musicSources.length, filterParts, labels }));
    }
  }
  return {
    musicSources,
    filterParts,
    labels,
    originalFilter: `[aout]volume=${originalAudioGain(videoTrack)}[original]`,
  };
}

function createMusicSource({ clip, assetsById, mediaRoot, firstInputIndex, index, filterParts, labels }) {
  if (!clip || typeof clip !== 'object' || Array.isArray(clip)
    || !Number.isFinite(clip.sourceInSec) || !Number.isFinite(clip.sourceOutSec) || clip.sourceOutSec <= clip.sourceInSec
    || !Number.isFinite(clip.timelineStartSec) || clip.timelineStartSec < 0
    || !isValidAudioClipSettings(clip, 'audio')) {
    throw new RenderError('UNSUPPORTED_SEQUENCE', 'Audio clip settings are invalid or unsupported.');
  }
  if ((clip.effects !== undefined && clip.effects.length) || (clip.speed?.rate ?? 1) !== 1) {
    throw new RenderError('UNSUPPORTED_SEQUENCE', 'PoC audio mix supports 1× audio clips without effects only.');
  }
  const asset = assetsById.get(clip.assetId);
  if (!asset || typeof asset.storageName !== 'string' || !asset.storageName) {
    throw new RenderError('ASSET_NOT_RENDERABLE', 'All BGM clips must reference imported audio assets.');
  }
  if (asset.kind !== 'audio') throw new RenderError('ASSET_NOT_RENDERABLE', 'BGM clips must reference audio assets.');
  if (asset.durationSec !== undefined && (!Number.isFinite(asset.durationSec) || asset.durationSec <= 0
    || clip.sourceInSec >= asset.durationSec || clip.sourceOutSec > asset.durationSec)) {
    throw new RenderError('SOURCE_RANGE_EXCEEDED', 'BGM source range exceeds asset duration.');
  }
  const resolvedAsset = path.resolve(mediaRoot, asset.storageName);
  if (path.dirname(resolvedAsset) !== mediaRoot) throw new RenderError('ASSET_NOT_RENDERABLE', 'BGM asset is outside managed media storage.');
  const duration = audioClipTimelineDuration(clip);
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(clip.timelineStartSec + duration)) {
    throw new RenderError('UNSUPPORTED_SEQUENCE', 'BGM duration and position must be finite and positive.');
  }
  const part = buildMusicFilter({ clip, duration, index, inputIndex: firstInputIndex + index, sampleRate: audioSampleRate(asset) });
  filterParts.push(part);
  labels.push(`[bgm${index}]`);
  return { clip, asset, file: resolvedAsset, duration, inputIndex: firstInputIndex + index };
}

function buildMusicFilter({ clip, duration, index, inputIndex, sampleRate }) {
  const sourceInSec = clip.sourceInSec;
  const sourceOutSec = clip.sourceOutSec;
  const volume = clip.volume ?? 1;
  const fadeInSec = clip.fadeInSec ?? 0;
  const fadeOutSec = clip.fadeOutSec ?? 0;
  let filter = `[${inputIndex}:a:0]atrim=start=${sourceInSec}:end=${sourceOutSec},asetpts=PTS-STARTPTS`;
  if (clip.loop === true) {
    const samples = Math.max(1, Math.round((sourceOutSec - sourceInSec) * sampleRate));
    filter += `,aloop=loop=-1:size=${samples},atrim=duration=${duration},asetpts=PTS-STARTPTS`;
  }
  filter += `,volume=${volume}`;
  if (fadeInSec > 0) filter += `,afade=t=in:st=0:d=${fadeInSec}`;
  if (fadeOutSec > 0) filter += `,afade=t=out:st=${duration - fadeOutSec}:d=${fadeOutSec}`;
  if (clip.timelineStartSec > 0) filter += `,adelay=${Math.round(clip.timelineStartSec * 1000)}:all=1`;
  return `${filter}[bgm${index}]`;
}

function audioSampleRate(asset) {
  const stream = Array.isArray(asset.streams) ? asset.streams.find((item) => item.kind === 'audio' && Number.isFinite(item.sampleRate)) : null;
  return stream?.sampleRate ?? 48_000;
}