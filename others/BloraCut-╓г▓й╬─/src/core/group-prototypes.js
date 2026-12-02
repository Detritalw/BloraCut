export { PROTOTYPE_VERSION as groupPrototypeVersion } from './group-prototypes/shared.js';
export { estimateConstantSpeedDuration, suggestConstantSpeed, factorAtempo } from './group-prototypes/speed.js';
export { normalizeColorDraft, validateImageMetrics, recommendLook } from './group-prototypes/color.js';
export { validateMusicDraft, musicGainAtTime } from './group-prototypes/music.js';
export { validateKeyframes, evaluateKeyframes, evaluateLinearKeyframes, evaluateCurveMapping } from './group-prototypes/keyframes.js';
export { listEffectDefinitions, getEffectDefinition, validateEffectDefinition, validateEffectRegistry } from './group-prototypes/effect-registry.js';
export { validateEffectInstance, normalizeEffectInstance, evaluateEffectParams, evaluateEffectStack, migrateEffectInstance } from './group-prototypes/effects.js';
export { describeEffectPanel } from './group-prototypes/effect-panel.js';
