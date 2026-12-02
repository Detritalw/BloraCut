export { PROTOTYPE_VERSION as groupPrototypeVersion } from './group-prototypes/shared.js';
export { estimateConstantSpeedDuration, suggestConstantSpeed, factorAtempo, normalizeSpeedRate, computeSpeedPlan, computeAtempoChain, buildClipSpeedOperation } from './group-prototypes/speed.js';
export { normalizeColorDraft, validateImageMetrics, recommendLook, normalizeBasicColor, createBasicColorEffect, validateBasicColorEffect, effectsToBasicColor, basicColorToCssFilter, buildBasicColorOperation } from './group-prototypes/color.js';
export { validateMusicDraft, musicGainAtTime } from './group-prototypes/music.js';
export { validateKeyframes, evaluateLinearKeyframes, evaluateCurveMapping } from './group-prototypes/keyframes.js';
