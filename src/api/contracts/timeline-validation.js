export function validateTimelineOperation(operation) {
  if (!operation || typeof operation !== 'object' || typeof operation.op !== 'string') return '操作格式无效。';
  if (operation.op === 'track.add' && ['video', 'audio'].includes(operation.kind)) return null;
  if (operation.op === 'clip.add' && typeof operation.trackId === 'string' && typeof operation.assetId === 'string'
    && Number.isFinite(operation.sourceInSec ?? 0) && (operation.sourceOutSec == null || Number.isFinite(operation.sourceOutSec))
    && Number.isFinite(operation.timelineStartSec ?? 0) && (operation.sourceInSec ?? 0) >= 0
    && (operation.sourceOutSec == null || operation.sourceOutSec > (operation.sourceInSec ?? 0)) && (operation.timelineStartSec ?? 0) >= 0) return null;
  if (operation.op === 'clip.remove' && typeof operation.clipId === 'string') return null;
  if (operation.op === 'clip.move' && typeof operation.clipId === 'string' && Number.isFinite(operation.timelineStartSec) && operation.timelineStartSec >= 0) return null;
  return '操作不在允许范围内或参数无效。';
}

export function exceedsAssetDuration(operation, project) {
  if (operation?.op !== 'clip.add') return false;
  const asset = project?.assets.find((item) => item.assetId === operation.assetId);
  return asset?.durationSec !== undefined && operation.sourceOutSec !== undefined && operation.sourceOutSec > asset.durationSec;
}
