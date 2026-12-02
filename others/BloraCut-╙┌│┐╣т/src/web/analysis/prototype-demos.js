import { $ } from '../lib/query.js';

export function mountPrototypeDemos({ api, getProject, report, select = $ }) {
  async function runPrototype(name, input, args) {
    try {
      const payload = args ? { args } : { input };
      const { result } = await api(`/api/prototypes/${name}`, { method: 'POST', body: JSON.stringify(payload) });
      select('#prototypeResult').textContent = JSON.stringify(result, null, 2);
    } catch (error) { report(error); }
  }

  function bind(selector, handler) { select(selector).addEventListener('click', handler); }

  bind('#runSpeed', () => {
    const clip = getProject()?.timeline.tracks.flatMap((track) => track.clips).find((item) => item.sourceOutSec !== null);
    if (!clip) return report(new Error('需要先有一个已裁切片段作为估算输入'));
    runPrototype('suggestConstantSpeed', { sourceDurationSec: clip.sourceOutSec - clip.sourceInSec, targetDurationSec: Number(select('#speedTarget').value), minRate: 0.25, maxRate: 4 });
  });
  bind('#runLook', () => runPrototype('recommendLook', { brightness: Number(select('#colorBrightness').value), saturation: 0.2, contrast: 0.7, temperature: 0 }));
  bind('#runMusic', () => runPrototype('validateMusicDraft', { sourceInSec: 0, sourceOutSec: 10, timelineStartSec: 0, loop: false, volume: Number(select('#musicVolume').value), fadeInSec: 1, fadeOutSec: 1, originalAudioGain: 1 }));
  bind('#runKeyframe', () => runPrototype('evaluateLinearKeyframes', null, [[{ time: 0, value: 0 }, { time: 2, value: 1 }], Number(select('#keyframeTime').value)]));
  bind('#runEffect', () => {
    const type = select('#effectType').value;
    const paramKey = { vignette: 'amount', grain: 'amount', textFade: 'opacity', crossDissolve: 'progress' }[type];
    const instance = { effectId: 'demo', type, params: { [paramKey]: Number(select('#effectAmount').value) } };
    runPrototype('evaluateEffectStack', null, [[instance], Number(select('#effectTime').value), { target: 'export' }]);
  });

  return { runPrototype };
}
