import { randomUUID } from 'node:crypto';

// Audio-track contract helpers shared by timeline domain, persistence and the
// renderer. Fields are intentionally flat on Track/Clip so they survive the
// current schemaVersion:1 prototype round-trip without a new project shape.
//
// BGM clip: { volume: 0..1, fadeInSec, fadeOutSec, loop, loopDurationSec? }
// Video track: { originalAudioGain: 0..1, originalAudioMuted: boolean }
export const AUDIO_GAIN_MIN = 0;
export const AUDIO_GAIN_MAX = 1;

export function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isGain(value) {
  return isFiniteNumber(value) && value >= AUDIO_GAIN_MIN && value <= AUDIO_GAIN_MAX;
}

export function isNonNegativeFinite(value) {
  return isFiniteNumber(value) && value >= 0;
}

export function hasAudioClipFields(clip) {
  return clip && (clip.volume !== undefined || clip.fadeInSec !== undefined || clip.fadeOutSec !== undefined
    || clip.loop !== undefined || clip.loopDurationSec !== undefined);
}

export function audioClipTimelineDuration(clip) {
  if (!clip || clip.sourceOutSec == null) return null;
  if (clip.loop === true) return clip.loopDurationSec;
  return (clip.sourceOutSec - clip.sourceInSec) / (clip.speed?.rate ?? 1);
}

export function isValidAudioClipSettings(clip, trackKind) {
  if (!hasAudioClipFields(clip)) return true;
  if (trackKind !== 'audio') return false;
  const volume = clip.volume ?? 1;
  const fadeInSec = clip.fadeInSec ?? 0;
  const fadeOutSec = clip.fadeOutSec ?? 0;
  const loop = clip.loop ?? false;
  if (!isGain(volume) || !isNonNegativeFinite(fadeInSec) || !isNonNegativeFinite(fadeOutSec)
    || typeof loop !== 'boolean') return false;
  if (clip.loop !== undefined && typeof clip.loop !== 'boolean') return false;
  if (clip.loopDurationSec !== undefined) {
    if (loop !== true || !isFiniteNumber(clip.loopDurationSec) || clip.loopDurationSec <= 0) return false;
  }
  if (loop === true && (!isFiniteNumber(clip.loopDurationSec) || clip.loopDurationSec <= 0)) return false;
  if (loop === true && (clip.speed?.rate ?? 1) !== 1) return false;
  const duration = audioClipTimelineDuration(clip);
  if (!isFiniteNumber(duration) || duration <= 0) return false;
  return fadeInSec + fadeOutSec <= duration;
}

export function isValidOriginalAudioSettings(track) {
  if (!track || typeof track !== 'object') return false;
  const hasFields = track.originalAudioGain !== undefined || track.originalAudioMuted !== undefined;
  if (!hasFields) return true;
  if (track.kind !== 'video') return false;
  if (track.originalAudioGain !== undefined && !isGain(track.originalAudioGain)) return false;
  return track.originalAudioMuted === undefined || typeof track.originalAudioMuted === 'boolean';
}

export function originalAudioGain(track) {
  if (!track) return 1;
  return track.originalAudioMuted === true ? 0 : track.originalAudioGain ?? 1;
}

// Applies audio.* operations to the timeline. Returns null on success or an
// error code string. The caller owns revision/audit/history bookkeeping.
export function applyAudioOperation(project, operation) {
  if (operation.op === 'audio.music.set') return setMusicClip(project, operation);
  if (operation.op === 'audio.original.set') return setOriginalAudio(project, operation);
  return 'UNSUPPORTED_OPERATION';
}

function setMusicClip(project, operation) {
  const sourceInSec = operation.sourceInSec;
  const sourceOutSec = operation.sourceOutSec;
  const timelineStartSec = operation.timelineStartSec;
  const volume = operation.volume ?? 1;
  const fadeInSec = operation.fadeInSec ?? 0;
  const fadeOutSec = operation.fadeOutSec ?? 0;
  const loop = operation.loop ?? false;
  if (!isNonNegativeFinite(sourceInSec) || !isFiniteNumber(sourceOutSec) || sourceOutSec <= sourceInSec
    || !isNonNegativeFinite(timelineStartSec) || !isGain(volume)
    || !isNonNegativeFinite(fadeInSec) || !isNonNegativeFinite(fadeOutSec) || typeof loop !== 'boolean') {
    return 'INVALID_AUDIO_SETTINGS';
  }
  if (loop === true && (!isFiniteNumber(operation.loopDurationSec) || operation.loopDurationSec <= 0)) {
    return 'INVALID_AUDIO_SETTINGS';
  }
  if (loop !== true && operation.loopDurationSec !== undefined) return 'INVALID_AUDIO_SETTINGS';
  if (fadeInSec + fadeOutSec > (loop ? operation.loopDurationSec : sourceOutSec - sourceInSec)) return 'INVALID_AUDIO_SETTINGS';
  const asset = project.assets.find((item) => item.assetId === operation.assetId);
  if (!asset) return 'ASSET_NOT_FOUND';
  if (asset.kind !== 'audio') return 'ASSET_TRACK_KIND_MISMATCH';
  if (asset.durationSec !== undefined && (sourceInSec >= asset.durationSec || sourceOutSec > asset.durationSec)) return 'SOURCE_RANGE_EXCEEDED';
  const track = resolveMusicTrack(project, operation.trackId);
  if (typeof track === 'string') return track;
  const clip = {
    clipId: `clip_${randomUUID()}`,
    assetId: asset.assetId,
    sourceInSec,
    sourceOutSec,
    timelineStartSec,
    speed: { type: 'constant', rate: 1 },
    effects: [],
    volume,
    fadeInSec,
    fadeOutSec,
    loop,
    ...(loop ? { loopDurationSec: operation.loopDurationSec } : {}),
  };
  track.clips = [clip];
  return null;
}

function resolveMusicTrack(project, trackId) {
  if (trackId !== undefined) {
    const track = project.timeline.tracks.find((item) => item.trackId === trackId);
    if (!track) return 'TRACK_NOT_FOUND';
    return track.kind === 'audio' ? track : 'TRACK_KIND_MISMATCH';
  }
  const existing = project.timeline.tracks.find((item) => item.kind === 'audio' && item.name === '配乐');
  if (existing) return existing;
  const track = { trackId: `trk_${randomUUID()}`, kind: 'audio', name: '配乐', clips: [] };
  project.timeline.tracks.push(track);
  return track;
}

function setOriginalAudio(project, operation) {
  if (typeof operation.trackId !== 'string' || !operation.trackId || !isGain(operation.gain)
    || typeof operation.muted !== 'boolean') return 'INVALID_ORIGINAL_AUDIO';
  const track = project.timeline.tracks.find((item) => item.trackId === operation.trackId);
  if (!track) return 'TRACK_NOT_FOUND';
  if (track.kind !== 'video') return 'INVALID_ORIGINAL_AUDIO';
  track.originalAudioGain = operation.gain;
  track.originalAudioMuted = operation.muted;
  return null;
}