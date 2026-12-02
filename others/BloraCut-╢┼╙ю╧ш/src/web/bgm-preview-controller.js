export function createBgmPreview({ audio, onState = () => {}, requestFrame = requestAnimationFrame, cancelFrame = cancelAnimationFrame }) {
  let raf = null;
  let draft = null;
  let timelineClock = null;
  let stopped = true;
  let manualPaused = false;
  let lastVolume = audio.volume;

  function update() {
    if (stopped || !draft || !timelineClock) return;
    const timelineTime = timelineClock();
    const elapsed = timelineTime - draft.timelineStartSec;
    if (elapsed < 0 || elapsed >= draft.sourceOutSec - draft.sourceInSec) {
      if (!audio.paused) audio.pause();
      audio.volume = 0;
      onState({ state: 'outside-track', timelineTimeSec: timelineTime });
    } else {
      const sourceTime = draft.sourceInSec + elapsed;
      if (audio.readyState >= 1) {
        const max = Number.isFinite(audio.duration) ? Math.max(0, audio.duration - 0.02) : sourceTime;
        if (Math.abs(audio.currentTime - sourceTime) > 0.2) audio.currentTime = Math.max(0, Math.min(sourceTime, max));
      }
      if (audio.paused && !manualPaused) audio.play().catch(() => onState({ state: 'play-blocked' }));
      const fadeIn = draft.fadeInSec ? Math.min(1, elapsed / draft.fadeInSec) : 1;
      const remaining = draft.sourceOutSec - draft.sourceInSec - elapsed;
      const fadeOut = draft.fadeOutSec ? Math.min(1, remaining / draft.fadeOutSec) : 1;
      audio.volume = Math.max(0, Math.min(1, draft.volume * Math.min(fadeIn, fadeOut)));
    }
    raf = requestFrame(update);
  }

  function pause() {
    if (stopped) return;
    manualPaused = true;
    if (raf !== null) cancelFrame(raf);
    raf = null;
    audio.pause();
    onState({ state: 'paused' });
  }

  async function resume() {
    if (stopped || !draft) return { ok: false };
    manualPaused = false;
    try { await audio.play(); update(); onState({ state: 'playing' }); return { ok: true }; }
    catch { onState({ state: 'play-blocked', message: '浏览器要求用户手势后播放音频。' }); return { ok: false }; }
  }

  function seek() { if (!stopped) update(); }

  async function start({ mediaUrl, musicDraft, clock }) {
    stop();
    draft = musicDraft;
    timelineClock = clock;
    manualPaused = false;
    lastVolume = audio.volume;
    audio.loop = false;
    audio.src = mediaUrl;
    audio.preload = 'auto';
    audio.currentTime = draft.sourceInSec;
    stopped = false;
    try {
      await audio.play();
      onState({ state: 'playing' });
      update();
      return { ok: true };
    } catch {
      stop();
      onState({ state: 'play-blocked', message: '浏览器要求用户手势后播放音频。' });
      return { ok: false, error: 'PLAY_BLOCKED' };
    }
  }

  function stop() {
    stopped = true;
    if (raf !== null) cancelFrame(raf);
    raf = null;
    audio.pause();
    audio.loop = false;
    audio.removeAttribute('src');
    audio.load();
    audio.volume = lastVolume;
    draft = null;
    timelineClock = null;
  }

  return { start, pause, resume, seek, stop };
}
