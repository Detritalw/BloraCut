import { audioClipTimelineDuration, isValidAudioClipSettings, isValidOriginalAudioSettings } from './audio-track.js';

export function validateTimeline(timeline, { assetsById, allowMissingAssets = false } = {}) {
  if (!timeline || typeof timeline !== 'object' || Array.isArray(timeline) || !Array.isArray(timeline.tracks)) return false;
  const trackIds = new Set();
  const clipIds = new Set();
  for (const track of timeline.tracks) {
    if (!track || typeof track !== 'object' || Array.isArray(track)
      || typeof track.trackId !== 'string' || !track.trackId || trackIds.has(track.trackId)
      || !['video', 'audio'].includes(track.kind) || !Array.isArray(track.clips)
      || !isValidOriginalAudioSettings(track)) return false;
    trackIds.add(track.trackId);
    for (const clip of track.clips) {
      if (!clip || typeof clip !== 'object' || Array.isArray(clip)
        || typeof clip.clipId !== 'string' || !clip.clipId || clipIds.has(clip.clipId)
        || typeof clip.assetId !== 'string' || !clip.assetId
        || !Number.isFinite(clip.sourceInSec) || clip.sourceInSec < 0
        || (clip.sourceOutSec != null && (!Number.isFinite(clip.sourceOutSec) || clip.sourceOutSec <= clip.sourceInSec))
        || !Number.isFinite(clip.timelineStartSec) || clip.timelineStartSec < 0
        || !isValidClipPlayback(clip) || !isValidAudioClipSettings(clip, track.kind)) return false;
      if (!hasFiniteClipExtent(clip)) return false;
      const asset = assetsById?.get(clip.assetId);
      if (!asset && !allowMissingAssets) return false;
      if (asset && asset.kind !== track.kind && !(track.kind === 'video' && asset.kind === 'image')) return false;
      if (asset?.durationSec !== undefined
        && (clip.sourceInSec >= asset.durationSec || (clip.sourceOutSec != null && clip.sourceOutSec > asset.durationSec))) return false;
      clipIds.add(clip.clipId);
    }
  }
  return true;
}

export function hasFiniteClipExtent(clip) {
  if (clip.loop === true && (clip.sourceOutSec == null || !Number.isFinite(clip.loopDurationSec))) return false;
  if (clip.sourceOutSec == null) return true;
  const duration = audioClipTimelineDuration(clip) ?? (clip.sourceOutSec - clip.sourceInSec) / (clip.speed?.rate ?? 1);
  return Number.isFinite(clip.timelineStartSec + duration);
}

export function isPersistableTimelineNumber(value) {
  return Number.isFinite(value);
}

export function isValidTimelineSnapshot(timeline) {
  return validateTimeline(timeline, { allowMissingAssets: true });
}

export function isValidClipPlayback(clip) {
  if (clip.speed !== undefined && (!clip.speed || typeof clip.speed !== 'object' || Array.isArray(clip.speed)
    || !Number.isFinite(clip.speed.rate) || clip.speed.rate <= 0)) return false;
  return clip.effects === undefined || Array.isArray(clip.effects);
}

