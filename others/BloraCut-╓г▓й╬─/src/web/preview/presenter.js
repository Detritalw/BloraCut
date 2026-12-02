import { $ } from '../lib/query.js';

const STATE_LABELS = {
  loading: '正在加载片段…',
  ready: '片段已就绪',
  playing: '试听播放中（临时预览）',
  paused: '已暂停',
  ended: '时间线播放完成',
  gap: '播放头位于空隙',
  unsupported: '该时间线超出试听子集',
  'decode-error': '浏览器无法解码此格式',
  'play-blocked': '请点击播放以授权浏览器播放',
};

export function createPreviewPresenter({ documentRef = document, select = $ } = {}) {
  function renderTime(time) {
    const displayed = select('#playhead');
    if (displayed) {
      const minutes = Math.floor(time / 60);
      const seconds = time - minutes * 60;
      displayed.textContent = `${String(minutes).padStart(2, '0')}:${seconds.toFixed(1).padStart(4, '0')}`;
    }
    const seek = select('#playheadSeek');
    if (seek && documentRef.activeElement !== seek) seek.value = String(time);
    const marker = select('#timelinePlayhead');
    if (marker) marker.style.left = `${87 + time * 12}px`;
  }

  function renderState(state) {
    select('#previewState').textContent = STATE_LABELS[state.state] ?? state.message ?? state.state;
    select('#timelinePlay').disabled = state.state === 'unsupported' || state.state === 'empty';
    select('#timelinePause').disabled = state.state === 'paused' || state.state === 'stopped';
    if (state.state === 'unsupported') select('#previewPlaceholder').textContent = state.message;
  }

  return { renderTime, renderState };
}
