import { isPersistableTimelineNumber } from '../../core/projects/timeline-validation.js';
import {
  validateEffectRemoveOperation, validateEffectSetOperation, validateSpeedSetOperation,
} from '../../core/speed-color/operations.js';

export function validateTimelineOperation(operation) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation) || typeof operation.op !== 'string') return '操作格式无效。';
  if (operation.op === 'track.add' && ['video', 'audio'].includes(operation.kind) && (operation.name === undefined || typeof operation.name === 'string')) return null;
  if (operation.op === 'clip.add' && isNonEmptyString(operation.trackId) && isNonEmptyString(operation.assetId)
    && isPersistableTimelineNumber(operation.sourceInSec ?? 0) && (operation.sourceOutSec == null || isPersistableTimelineNumber(operation.sourceOutSec))
    && isPersistableTimelineNumber(operation.timelineStartSec ?? 0) && (operation.sourceInSec ?? 0) >= 0
    && (operation.sourceOutSec == null || operation.sourceOutSec > (operation.sourceInSec ?? 0)) && (operation.timelineStartSec ?? 0) >= 0) return null;
  if (operation.op === 'clip.remove' && isNonEmptyString(operation.clipId)) return null;
  if (operation.op === 'clip.move' && isNonEmptyString(operation.clipId) && isPersistableTimelineNumber(operation.timelineStartSec) && operation.timelineStartSec >= 0) return null;
  if (operation.op === 'clip.speed.set') return validateSpeedSetOperation(operation) ? '操作不在允许范围内或参数无效。' : null;
  if (operation.op === 'effect.set') return validateEffectSetOperation(operation) ? '操作不在允许范围内或参数无效。' : null;
  if (operation.op === 'effect.remove') return validateEffectRemoveOperation(operation) ? '操作不在允许范围内或参数无效。' : null;
  return '操作不在允许范围内或参数无效。';
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

export function exceedsAssetDuration(operation, project) {
  if (operation?.op !== 'clip.add') return false;
  const asset = project?.assets.find((item) => item.assetId === operation.assetId);
  return asset?.durationSec !== undefined && operation.sourceOutSec !== undefined && operation.sourceOutSec > asset.durationSec;
}
