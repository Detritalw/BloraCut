// Layout panel sizes & responsive sheet navigation (module-map: Web features/layout).
// Local-machine preferences only; never touches project state.
import { $ } from '../lib/query.js';

export function mountLayout({ setPreference, getPreference, resetPreferences }) {
  const shell = $('#shell');
  const ASSET_DEFAULT = 250;
  const TIMELINE_DEFAULT = 230;

  function closeSheets() {
    shell.classList.remove('assets-open', 'agent-open');
    document.querySelectorAll('[data-panel]').forEach((button) => button.setAttribute('aria-expanded', 'false'));
  }

  document.querySelectorAll('[data-panel]').forEach((button) => button.addEventListener('click', () => {
    const key = button.dataset.panel;
    const opening = !shell.classList.contains(`${key}-open`);
    closeSheets();
    if (opening) shell.classList.add(`${key}-open`);
    button.setAttribute('aria-expanded', String(opening));
  }));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeSheets(); });

  const assetHandle = $('#assetHandle');
  const timelineHandle = $('#timelineHandle');
  // Corrupted/NaN preferences must fall back to defaults, not write "NaNpx".
  const preferenceNumber = (key, fallback) => { const value = Number(getPreference(key, String(fallback))); return Number.isFinite(value) ? value : fallback; };
  const bounds = (axis) => axis === 'x' ? { min: 190, max: 360, fallback: ASSET_DEFAULT, key: 'bloracut-assets-width', property: '--assets-width' } : { min: 140, max: 360, fallback: TIMELINE_DEFAULT, key: 'bloracut-timeline-height', property: '--timeline-height' };

  function apply(axis, value, persist = true) {
    const { min, max, key, property } = bounds(axis);
    const clamped = Math.max(min, Math.min(max, value));
    if (persist) setPreference(key, clamped);
    document.documentElement.style.setProperty(property, `${clamped}px`);
  }

  function resize(axis, event) {
    if (event.type === 'keydown') {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -12 : 12;
      apply(axis, preferenceNumber(bounds(axis).key, bounds(axis).fallback) + delta);
      return;
    }
    const move = (e) => apply(axis, axis === 'x' ? e.clientX : window.innerHeight - e.clientY);
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop, { once: true });
  }

  apply('x', preferenceNumber('bloracut-assets-width', ASSET_DEFAULT), false);
  apply('y', preferenceNumber('bloracut-timeline-height', TIMELINE_DEFAULT), false);
  assetHandle.addEventListener('pointerdown', (event) => resize('x', event));
  assetHandle.addEventListener('keydown', (event) => resize('x', event));
  timelineHandle.addEventListener('pointerdown', (event) => resize('y', event));
  timelineHandle.addEventListener('keydown', (event) => resize('y', event));

  $('#resetLayout').addEventListener('click', () => {
    resetPreferences?.();
    apply('x', ASSET_DEFAULT, false);
    apply('y', TIMELINE_DEFAULT, false);
    closeSheets();
  });

  return { resize };
}
