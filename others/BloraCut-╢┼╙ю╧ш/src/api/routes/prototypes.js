import * as speed from '../../core/group-prototypes/speed.js';
import * as color from '../../core/group-prototypes/color.js';
import * as music from '../../core/group-prototypes/music.js';
import * as keyframes from '../../core/group-prototypes/keyframes.js';

const groupPrototypes = { ...speed, ...color, ...music, ...keyframes };

const prototypeFunctions = new Set([
  'estimateConstantSpeedDuration',
  'suggestConstantSpeed',
  'factorAtempo',
  'normalizeSpeedRate',
  'computeSpeedPlan',
  'computeAtempoChain',
  'buildClipSpeedOperation',
  'normalizeColorDraft',
  'validateImageMetrics',
  'recommendLook',
  'normalizeBasicColor',
  'createBasicColorEffect',
  'validateBasicColorEffect',
  'effectsToBasicColor',
  'basicColorToCssFilter',
  'buildBasicColorOperation',
  'validateMusicDraft',
  'musicGainAtTime',
  'validateKeyframes',
  'evaluateLinearKeyframes',
  'evaluateCurveMapping',
]);

export function registerPrototypeRoute({ readJson, sendJson, sendError }) {
  return async (request, response, url) => {
    const match = url.pathname.match(/^\/api\/prototypes\/([a-zA-Z0-9]+)$/);
    if (!match || request.method !== 'POST') return false;
    const body = await readJson(request);
    if (!prototypeFunctions.has(match[1])) return sendError(response, 404, 'PROTOTYPE_NOT_FOUND', '未找到该实验函数。');
    const fn = groupPrototypes[match[1]];
    if (!body || typeof body !== 'object' || Array.isArray(body)) return sendError(response, 400, 'INVALID_PROTOTYPE_INPUT', '实验输入必须为 JSON 对象。');
    try {
      const args = Array.isArray(body.args) ? body.args : [body.input];
      return sendJson(response, 200, { prototype: match[1], result: fn(...args) });
    } catch {
      return sendError(response, 400, 'INVALID_PROTOTYPE_INPUT', '实验函数无法处理该输入。');
    }
  };
}
