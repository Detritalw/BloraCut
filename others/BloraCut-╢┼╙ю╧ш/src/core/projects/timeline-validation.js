import { BASIC_COLOR_EFFECT_TYPE, isNonEmptyString, isPlainObject, isValidSpeedRate } from '../speed-color/contracts.js';
import { validateBasicColorEffect } from '../speed-color/color.js';

export function validateTimeline(timeline, { assetsById, allowMissingAssets = false } = {}) {
  if (!timeline || typeof timeline !== 'object' || Array.isArray(timeline) || !Array.isArray(timeline.tracks)) return false;
  const trackIds = new Set();
  const clipIds = new Set();
  for (const track of timeline.tracks) {
    if (!track || typeof track !== 'object' || Array.isArray(track)
      || typeof track.trackId !== 'string' || !track.trackId || trackIds.has(track.trackId)
      || !['video', 'audio'].includes(track.kind) || !Array.isArray(track.clips)) return false;
    trackIds.add(track.trackId);
    for (const clip of track.clips) {
      if (!clip || typeof clip !== 'object' || Array.isArray(clip)
        || typeof clip.clipId !== 'string' || !clip.clipId || clipIds.has(clip.clipId)
        || typeof clip.assetId !== 'string' || !clip.assetId
        || !Number.isFinite(clip.sourceInSec) || clip.sourceInSec < 0
        || (clip.sourceOutSec != null && (!Number.isFinite(clip.sourceOutSec) || clip.sourceOutSec <= clip.sourceInSec))
        || !Number.isFinite(clip.timelineStartSec) || clip.timelineStartSec < 0
        || !isValidClipPlayback(clip)) return false;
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

export function hasFiniteClipExtent({ sourceInSec, sourceOutSec, timelineStartSec, speed }) {
  if (sourceOutSec == null) return true;
  const duration = (sourceOutSec - sourceInSec) / (speed?.rate ?? 1);
  return Number.isFinite(timelineStartSec + duration);
}

export function isPersistableTimelineNumber(value) {
  return Number.isFinite(value);
}

export function isValidTimelineSnapshot(timeline) {
  return validateTimeline(timeline, { allowMissingAssets: true });
}

export function isValidClipPlayback(clip) {
  if (clip.speed !== undefined && (!isPlainObject(clip.speed)
    || !isValidSpeedRate(clip.speed.rate))) return false;
  if (clip.effects !== undefined && !Array.isArray(clip.effects)) return false;
  return (clip.effects ?? []).every(isValidClipEffect);
}

export function isValidClipEffect(effect) {
  if (!isPlainObject(effect) || !isNonEmptyString(effect.effectId) || !isNonEmptyString(effect.type)) return false;
  if (effect.type !== BASIC_COLOR_EFFECT_TYPE) return false;
  return validateBasicColorEffect(effect).ok;
}

