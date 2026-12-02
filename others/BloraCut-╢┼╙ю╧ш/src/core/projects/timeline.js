import { randomUUID } from 'node:crypto';
import { canAdvanceRevision } from './revision.js';
import { hasFiniteClipExtent, isPersistableTimelineNumber } from './timeline-validation.js';
import {
  normalizeEffectSetOperation, normalizeSpeedSetOperation,
  validateEffectRemoveOperation, validateEffectSetOperation, validateSpeedSetOperation,
} from '../speed-color/operations.js';
import { isNeutralBasicColor } from '../speed-color/contracts.js';

export function createTimelineOperations({ getProject, mutate, clone }) {
  return {
    applyOperation(projectId, baseRevision, operation) {
      return mutate(() => {
        const project = getProject(projectId);
        if (!project) return { error: 'NOT_FOUND' };
        if (project.revision !== baseRevision) return { error: 'REVISION_CONFLICT', project };
        return applyTimelineOperation(project, operation, clone);
      });
    },
  };
}

export function isAssetReferenced(project, assetId) {
  return project.timeline.tracks.some((track) => track.clips.some((clip) => clip.assetId === assetId));
}

export function applyTimelineOperation(project, operation, clone, now = new Date().toISOString()) {
  if (!canAdvanceRevision(project.revision)) return { error: 'REVISION_EXHAUSTED' };
  if (!operation || typeof operation !== 'object' || Array.isArray(operation) || typeof operation.op !== 'string') return { error: 'INVALID_OPERATION' };
  if (operation.op === 'track.add' && (!['video', 'audio'].includes(operation.kind) || (operation.name !== undefined && typeof operation.name !== 'string'))) return { error: 'INVALID_TRACK_KIND' };
  if (operation.op === 'clip.add' && !isValidClipAddition(operation)) return { error: 'INVALID_CLIP_RANGE' };
  if (operation.op === 'clip.move' && (!isPersistableTimelineNumber(operation.timelineStartSec) || operation.timelineStartSec < 0)) {
    return { error: 'INVALID_TIMELINE_POSITION' };
  }
  if (operation.op === 'clip.speed.set') {
    const issue = validateSpeedSetOperation(operation);
    if (issue) return { error: issue };
  }
  if (operation.op === 'effect.set') {
    const issue = validateEffectSetOperation(operation);
    if (issue) return { error: issue };
  }
  if (operation.op === 'effect.remove') {
    const issue = validateEffectRemoveOperation(operation);
    if (issue) return { error: issue };
  }

  const before = clone(project.timeline);
  let operationError = null;
  if (operation.op === 'track.add') {
    project.timeline.tracks.push({ trackId: `trk_${randomUUID()}`, kind: operation.kind, name: operation.name?.trim() || `${operation.kind} ${project.timeline.tracks.length + 1}`, clips: [] });
  } else if (operation.op === 'clip.add') {
    const track = project.timeline.tracks.find((item) => item.trackId === operation.trackId);
    const asset = project.assets.find((item) => item.assetId === operation.assetId);
    if (!track) operationError = 'TRACK_NOT_FOUND';
    else if (!asset) operationError = 'ASSET_NOT_FOUND';
    else if (track.kind !== asset.kind && !(track.kind === 'video' && asset.kind === 'image')) operationError = 'ASSET_TRACK_KIND_MISMATCH';
    else if (asset.durationSec !== undefined && ((operation.sourceInSec ?? 0) >= asset.durationSec || (operation.sourceOutSec ?? asset.durationSec) > asset.durationSec)) operationError = 'SOURCE_RANGE_EXCEEDED';
    else {
      const clip = {
        clipId: `clip_${randomUUID()}`,
        assetId: operation.assetId,
        sourceInSec: operation.sourceInSec ?? 0,
        sourceOutSec: operation.sourceOutSec ?? asset.durationSec ?? null,
        timelineStartSec: operation.timelineStartSec ?? 0,
        speed: { type: 'constant', rate: 1 },
        effects: [],
      };
      if (!hasFiniteClipExtent(clip)) operationError = 'INVALID_TIMELINE_POSITION';
      else track.clips.push(clip);
    }
  } else if (operation.op === 'clip.remove') {
    const track = project.timeline.tracks.find((item) => item.clips.some((clip) => clip.clipId === operation.clipId));
    if (!track) operationError = 'CLIP_NOT_FOUND';
    else track.clips = track.clips.filter((clip) => clip.clipId !== operation.clipId);
  } else if (operation.op === 'clip.move') {
    const clip = project.timeline.tracks.flatMap((track) => track.clips).find((item) => item.clipId === operation.clipId);
    if (!clip) operationError = 'CLIP_NOT_FOUND';
    else if (!hasFiniteClipExtent({ ...clip, timelineStartSec: operation.timelineStartSec })) operationError = 'INVALID_TIMELINE_POSITION';
    else clip.timelineStartSec = operation.timelineStartSec;
  } else if (operation.op === 'clip.speed.set') {
    const clip = findClip(project, operation.clipId);
    const normalized = normalizeSpeedSetOperation(operation);
    if (!clip) operationError = 'CLIP_NOT_FOUND';
    else if (!normalized) operationError = 'INVALID_SPEED';
    else if (!hasFiniteClipExtent({ ...clip, speed: normalized.speed })) operationError = 'INVALID_TIMELINE_POSITION';
    else clip.speed = normalized.speed;
  } else if (operation.op === 'effect.set') {
    const clip = findClip(project, operation.clipId);
    const normalized = normalizeEffectSetOperation(operation);
    if (!clip) operationError = 'CLIP_NOT_FOUND';
    else if (!normalized) operationError = 'INVALID_EFFECT';
    else {
      const effects = Array.isArray(clip.effects) ? clip.effects : [];
      if (isNeutralBasicColor(normalized.effect.params)) {
        clip.effects = effects.filter((effect) => effect?.effectId !== normalized.effect.effectId);
      } else {
        const index = effects.findIndex((effect) => effect?.effectId === normalized.effect.effectId);
        if (index >= 0) effects[index] = normalized.effect;
        else effects.push(normalized.effect);
        clip.effects = effects;
      }
    }
  } else if (operation.op === 'effect.remove') {
    const clip = findClip(project, operation.clipId);
    if (!clip) operationError = 'CLIP_NOT_FOUND';
    else if (Array.isArray(clip.effects)) clip.effects = clip.effects.filter((effect) => effect?.effectId !== operation.effectId);
  } else operationError = 'UNSUPPORTED_OPERATION';
  if (operationError) return { error: operationError };
  project.history.push(before); project.redoStack = []; project.revision += 1; project.updatedAt = now;
  project.auditLog ??= [];
  project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'timeline.operation', operation: clone(operation), revision: project.revision, at: project.updatedAt });
  return { project };
}

function findClip(project, clipId) {
  return project.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.clipId === clipId);
}

function isValidClipAddition(operation) {
  const sourceInSec = operation.sourceInSec ?? 0;
  const timelineStartSec = operation.timelineStartSec ?? 0;
  return typeof operation.trackId === 'string'
    && typeof operation.assetId === 'string'
    && isPersistableTimelineNumber(sourceInSec)
    && sourceInSec >= 0
    && (operation.sourceOutSec == null || (isPersistableTimelineNumber(operation.sourceOutSec) && operation.sourceOutSec > sourceInSec))
    && isPersistableTimelineNumber(timelineStartSec)
    && timelineStartSec >= 0;
}
