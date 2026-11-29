// Layout panel sizes & responsive sheet navigation (module-map: Web features/layout).
// Local-machine preferences only; never touches project state.
import { $ } from '../lib/dom.js';

export function mountLayout({ setPreference, getPreference }) {
  const shell = $('#shell');

  document.querySelectorAll('[data-panel]').forEach((button) => button.addEventListener('click', () => {
    const key = button.dataset.panel;
    const opening = !shell.classList.contains(`${key}-open`);
    shell.classList.remove('assets-open', 'agent-open');
    if (opening) shell.classList.add(`${key}-open`);
  }));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') shell.classList.remove('assets-open', 'agent-open'); });

  const assetHandle = $('#assetHandle');
  const timelineHandle = $('#timelineHandle');
  // Corrupted/NaN preferences must fall back to defaults, not write "NaNpx".
  const preferenceNumber = (key, fallback) => { const value = Number(getPreference(key, String(fallback))); return Number.isFinite(value) ? value : fallback; };
  const savedWidth = preferenceNumber('bloracut-assets-width', 250);
  const savedHeight = preferenceNumber('bloracut-timeline-height', 230);
  document.documentElement.style.setProperty('--assets-width', `${Math.max(190, Math.min(360, savedWidth))}px`);
  document.documentElement.style.setProperty('--timeline-height', `${Math.max(140, Math.min(360, savedHeight))}px`);

  function resize(handle, axis, event) {
    if (event.type === 'keydown') {
      const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -12 : 12;
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const key = axis === 'x' ? 'bloracut-assets-width' : 'bloracut-timeline-height';
      const next = preferenceNumber(key, axis === 'x' ? 250 : 230) + delta;
      const clamped = Math.max(axis === 'x' ? 190 : 140, Math.min(axis === 'x' ? 360 : 360, next));
      setPreference(key, clamped);
      document.documentElement.style.setProperty(axis === 'x' ? '--assets-width' : '--timeline-height', `${clamped}px`);
      return;
    }
    const move = (e) => {
      const value = axis === 'x' ? e.clientX : window.innerHeight - e.clientY;
      const clamped = Math.max(axis === 'x' ? 190 : 140, Math.min(axis === 'x' ? 360 : 360, value));
      const key = axis === 'x' ? 'bloracut-assets-width' : 'bloracut-timeline-height';
      setPreference(key, clamped);
      document.documentElement.style.setProperty(axis === 'x' ? '--assets-width' : '--timeline-height', `${clamped}px`);
    };
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop, { once: true });
  }

  assetHandle.addEventListener('pointerdown', (event) => resize(assetHandle, 'x', event));
  assetHandle.addEventListener('keydown', (event) => resize(assetHandle, 'x', event));
  timelineHandle.addEventListener('pointerdown', (event) => resize(timelineHandle, 'y', event));
  timelineHandle.addEventListener('keydown', (event) => resize(timelineHandle, 'y', event));

  return { resize };
}
