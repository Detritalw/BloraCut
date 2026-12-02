import { isNonEmptyString, isPlainObject, isValidSpeedRate } from './contracts.js';
import { validateBasicColorEffect } from './color.js';

export const SPEED_COLOR_OPERATIONS = Object.freeze(['clip.speed.set', 'effect.set', 'effect.remove']);

export function isSpeedColorOperation(operation) {
  return Boolean(operation) && SPEED_COLOR_OPERATIONS.includes(operation.op);
}

export function validateSpeedSetOperation(operation) {
  if (!operation || !isNonEmptyString(operation.clipId)) return 'INVALID_SPEED';
  const speed = operation.speed;
  if (!isPlainObject(speed) || speed.type !== 'constant' || !isValidSpeedRate(speed.rate)) return 'INVALID_SPEED';
  if (Object.keys(speed).some((key) => !['type', 'rate'].includes(key))) return 'INVALID_SPEED';
  return null;
}

export function normalizeSpeedSetOperation(operation) {
  if (validateSpeedSetOperation(operation)) return null;
  return {
    op: 'clip.speed.set',
    clipId: operation.clipId,
    speed: { type: 'constant', rate: operation.speed.rate },
  };
}

export function validateEffectSetOperation(operation) {
  if (!operation || !isNonEmptyString(operation.clipId) || !isPlainObject(operation.effect)) return 'INVALID_EFFECT';
  const validated = validateBasicColorEffect(operation.effect);
  if (!validated.ok) return validated.error.code === 'INVALID_EFFECT' ? 'INVALID_EFFECT' : 'INVALID_EFFECT_PARAMETER';
  return null;
}

export function normalizeEffectSetOperation(operation) {
  if (validateEffectSetOperation(operation)) return null;
  return { op: 'effect.set', clipId: operation.clipId, effect: validateBasicColorEffect(operation.effect).effect };
}

export function validateEffectRemoveOperation(operation) {
  if (!operation || !isNonEmptyString(operation.clipId) || !isNonEmptyString(operation.effectId)) return 'INVALID_EFFECT';
  return null;
}