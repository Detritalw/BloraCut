import { $ } from '../lib/query.js';

const EFFECT_DEMOS = {
  opacity: {
    effectId: 'fx_opacity',
    type: 'opacity',
    params: { opacity: 0.6 },
    keyframes: { opacity: [{ time: 0, value: 0 }, { time: 2, value: 1 }] },
  },
  gaussianBlur: { effectId: 'fx_blur', type: 'gaussianBlur', params: { radius: 12, quality: 'high' } },
  transform2D: {
    effectId: 'fx_transform',
    type: 'transform2D',
    params: { x: 0, y: 0, scale: 1, rotation: 0, edgeMode: 'clamp' },
    keyframes: { rotation: [{ time: 0, value: 0 }, { time: 2, value: 90 }] },
  },
  crossDissolve: { effectId: 'fx_transition', type: 'crossDissolve', params: { progress: 0, easing: 'easeInOut' } },
};

export function mountPrototypeDemos({ api, getProject, report, select = $ }) {
  async function runPrototype(name, payload, target = '#prototypeResult') {
    try {
      const body = payload && typeof payload === 'object' && ('args' in payload || 'input' in payload) ? payload : { input: payload };
      const { result } = await api(`/api/prototypes/${name}`, { method: 'POST', body: JSON.stringify(body) });
      select(target).textContent = JSON.stringify(result, null, 2);
    } catch (error) { report(error); }
  }

  function bind(selector, handler) { select(selector).addEventListener('click', handler); }
  function selectedEffect() { return EFFECT_DEMOS[select('#effectType').value] ?? EFFECT_DEMOS.opacity; }

  bind('#runSpeed', () => {
    const clip = getProject()?.timeline.tracks.flatMap((track) => track.clips).find((item) => item.sourceOutSec !== null);
    if (!clip) return report(new Error('需要先有一个已裁切片段作为估算输入'));
    runPrototype('suggestConstantSpeed', { sourceDurationSec: clip.sourceOutSec - clip.sourceInSec, targetDurationSec: Number(select('#speedTarget').value), minRate: 0.25, maxRate: 4 });
  });
  bind('#runLook', () => runPrototype('recommendLook', { brightness: Number(select('#colorBrightness').value), saturation: 0.2, contrast: 0.7, temperature: 0 }));
  bind('#runMusic', () => runPrototype('validateMusicDraft', { sourceInSec: 0, sourceOutSec: 10, timelineStartSec: 0, loop: false, volume: Number(select('#musicVolume').value), fadeInSec: 1, fadeOutSec: 1, originalAudioGain: 1 }));
  bind('#runKeyframe', () => runPrototype('evaluateLinearKeyframes', { args: [[{ time: 0, value: 0 }, { time: 2, value: 1 }], Number(select('#keyframeTime').value)] }));
  bind('#runEffectPanel', () => runPrototype('describeEffectPanel', {
    args: [selectedEffect().type, { instance: selectedEffect(), time: Number(select('#effectTime').value) }],
  }, '#effectPrototypeResult'));
  bind('#runEffectEvaluation', () => runPrototype('evaluateEffectParams', {
    args: [selectedEffect(), Number(select('#effectTime').value)],
  }, '#effectPrototypeResult'));
  bind('#migrateEffect', () => runPrototype('migrateEffectInstance', {
    input: { id: 'fx_legacy', type: 'opacity', params: { opacity: 0.4 } },
  }, '#effectPrototypeResult'));

  return { runPrototype };
}