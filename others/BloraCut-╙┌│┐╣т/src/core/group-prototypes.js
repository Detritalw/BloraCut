export { PROTOTYPE_VERSION as groupPrototypeVersion } from './group-prototypes/shared.js';
export { estimateConstantSpeedDuration, suggestConstantSpeed, factorAtempo } from './group-prototypes/speed.js';
export { normalizeColorDraft, validateImageMetrics, recommendLook } from './group-prototypes/color.js';
export { validateMusicDraft, musicGainAtTime } from './group-prototypes/music.js';
export { validateKeyframes, validateEasing, evaluateKeyframes, evaluateLinearKeyframes, validateCurveMapping, evaluateCurveMapping } from './group-prototypes/keyframes.js';
export { EFFECT_REGISTRY, EFFECT_KEYFRAME_SUPPORT } from './group-prototypes/effect-registry.js';
export { getEffectDefinition, listEffectDefinitions, validateEffectDefinition, validateEffectRegistry } from './group-prototypes/effect-schema.js';
export { normalizeEffectInstance, evaluateEffectInstance, evaluateEffectStack, resolveEffectCapabilities } from './group-prototypes/effects.js';
export { migrateEffectsDocument } from './group-prototypes/effect-migration.js';
