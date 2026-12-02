import { isPersistableTimelineNumber } from '../../core/projects/timeline-validation.js';

export function validateTimelineOperation(operation) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation) || typeof operation.op !== 'string') return '操作格式无效。';
  if (operation.op === 'track.add' && ['video', 'audio'].includes(operation.kind) && (operation.name === undefined || typeof operation.name === 'string')) return null;
  if (operation.op === 'clip.add' && isNonEmptyString(operation.trackId) && isNonEmptyString(operation.assetId)
    && isPersistableTimelineNumber(operation.sourceInSec ?? 0) && (operation.sourceOutSec == null || isPersistableTimelineNumber(operation.sourceOutSec))
    && isPersistableTimelineNumber(operation.timelineStartSec ?? 0) && (operation.sourceInSec ?? 0) >= 0
    && (operation.sourceOutSec == null || operation.sourceOutSec > (operation.sourceInSec ?? 0)) && (operation.timelineStartSec ?? 0) >= 0) return null;
  if (operation.op === 'clip.remove' && isNonEmptyString(operation.clipId)) return null;
  if (operation.op === 'clip.move' && isNonEmptyString(operation.clipId) && isPersistableTimelineNumber(operation.timelineStartSec) && operation.timelineStartSec >= 0) return null;
  if (operation.op === 'audio.music.set' && isValidMusicOperation(operation)) return null;
  if (operation.op === 'audio.original.set' && isNonEmptyString(operation.trackId)
    && isGainNumber(operation.gain) && typeof operation.muted === 'boolean') return null;
  return '操作不在允许范围内或参数无效。';
}

function isValidMusicOperation(operation) {
  if (!isNonEmptyString(operation.assetId) || (operation.trackId !== undefined && !isNonEmptyString(operation.trackId))) return false;
  if (!isNonNegativeNumber(operation.sourceInSec) || !isPersistableTimelineNumber(operation.sourceOutSec)
    || operation.sourceOutSec <= operation.sourceInSec || !isNonNegativeNumber(operation.timelineStartSec)) return false;
  for (const field of ['volume', 'fadeInSec', 'fadeOutSec']) {
    if (operation[field] !== undefined && !isNonNegativeNumber(operation[field])) return false;
  }
  if (operation.volume !== undefined && !isGainNumber(operation.volume)) return false;
  if (operation.loop !== undefined && typeof operation.loop !== 'boolean') return false;
  if (operation.loopDurationSec !== undefined
    && (operation.loop !== true || !isPositiveNumber(operation.loopDurationSec))) return false;
  return operation.loop !== true || isPositiveNumber(operation.loopDurationSec);
}

function isGainNumber(value) {
  return isNonNegativeNumber(value) && value <= 1;
}

function isNonNegativeNumber(value) {
  return isPersistableTimelineNumber(value) && value >= 0;
}

function isPositiveNumber(value) {
  return isPersistableTimelineNumber(value) && value > 0;
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

export function exceedsAssetDuration(operation, project) {
  if (operation?.op !== 'clip.add' && operation?.op !== 'audio.music.set') return false;
  const asset = project?.assets.find((item) => item.assetId === operation.assetId);
  return asset?.durationSec !== undefined && operation.sourceOutSec !== undefined && operation.sourceOutSec > asset.durationSec;
}
