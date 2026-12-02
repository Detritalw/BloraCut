// BGM audition controller: keeps one <audio> element aligned with the main
// timeline clock. Preview-only; never writes Project state.
const DEFAULT_DECODE_ERROR = '浏览器无法解码该音频格式；请改用浏览器支持的音频文件。';

export function musicClipDuration(clip) {
  if (!clip) return null;
  if (clip.loop === true) return clip.loopDurationSec;
  return (clip.sourceOutSec ?? 0) - (clip.sourceInSec ?? 0);
}

export function bgmSourceTimeAt(clip, elapsedSec) {
  const unit = (clip.sourceOutSec ?? 0) - (clip.sourceInSec ?? 0);
  if (!Number.isFinite(unit) || unit <= 0) return null;
  const offset = clip.loop === true ? ((elapsedSec % unit) + unit) % unit : elapsedSec;
  return (clip.sourceInSec ?? 0) + offset;
}

export function bgmGainAtElapsed(clip, elapsedSec) {
  const duration = musicClipDuration(clip);
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const volume = clip.volume ?? 1;
  const fadeInSec = clip.fadeInSec ?? 0;
  const fadeOutSec = clip.fadeOutSec ?? 0;
  const fadeIn = fadeInSec > 0 ? Math.min(1, elapsedSec / fadeInSec) : 1;
  const remaining = duration - elapsedSec;
  const fadeOut = fadeOutSec > 0 ? Math.min(1, remaining / fadeOutSec) : 1;
  return Math.max(0, Math.min(1, volume * Math.min(fadeIn, fadeOut)));
}

export function createBgmPreview({ audio, onState = () => {}, requestFrame = requestAnimationFrame, cancelFrame = cancelAnimationFrame }) {
  let raf = null;
  let clip = null;
  let timelineClock = null;
  let stopped = true;
  let manualPaused = false;
  let playPending = false;
  let lastVolume = audio.volume;
  let lastMuted = audio.muted ?? false;
  let lastState = null;

  function report(state, details = {}) {
    if (state === lastState) return;
    lastState = state;
    onState({ state, ...details });
  }

  function schedule() {
    if (stopped) return;
    raf = requestFrame(update);
  }

  function update() {
    raf = null;
    if (stopped || !clip || !timelineClock) return;
    const timelineTimeSec = timelineClock();
    const elapsed = timelineTimeSec - clip.timelineStartSec;
    const duration = musicClipDuration(clip);
    if (!Number.isFinite(elapsed) || !Number.isFinite(duration) || duration <= 0 || elapsed < 0 || elapsed >= duration) {
      if (!audio.paused) audio.pause();
      audio.volume = 0;
      report('outside-track', { timelineTimeSec, elapsedSec: elapsed });
      schedule();
      return;
    }
    const sourceTime = bgmSourceTimeAt(clip, elapsed);
    if (audio.readyState >= 1 && sourceTime !== null) {
      const max = Number.isFinite(audio.duration) ? Math.max(0, audio.duration - 0.02) : sourceTime;
      if (Math.abs(audio.currentTime - sourceTime) > 0.2) audio.currentTime = Math.max(0, Math.min(sourceTime, max));
    }
    if (audio.paused && !manualPaused && !playPending) {
      playPending = true;
      Promise.resolve(audio.play()).then(() => { playPending = false; report('playing'); })
        .catch(() => { playPending = false; manualPaused = true; report('play-blocked', { message: '浏览器要求用户手势后才能播放音频。', timelineTimeSec }); });
    }
    audio.volume = bgmGainAtElapsed(clip, elapsed);
    report('playing', { timelineTimeSec, sourceTimeSec: sourceTime ?? 0 });
    schedule();
  }

  function onDecodeError() {
    if (stopped) return;
    stop();
    onState({ state: 'decode-error', message: DEFAULT_DECODE_ERROR });
  }

  audio.addEventListener?.('error', onDecodeError);

  function pause() {
    if (stopped) return;
    manualPaused = true;
    if (raf !== null) cancelFrame(raf);
    raf = null;
    audio.pause();
    report('paused');
  }

  async function resume() {
    if (stopped || !clip) return { ok: false };
    manualPaused = false;
    try {
      await audio.play();
      report('playing');
      update();
      return { ok: true };
    } catch {
      report('play-blocked', { message: '浏览器要求用户手势后播放音频。' });
      return { ok: false };
    }
  }

  function seek() {
    if (!stopped) update();
  }

  async function start({ mediaUrl, musicClip, musicDraft, clock }) {
    const nextClip = musicClip ?? musicDraft;
    if (!isUsableClip(nextClip) || typeof mediaUrl !== 'string' || !mediaUrl || typeof clock !== 'function') {
      return { ok: false, error: 'INVALID_CLIP' };
    }
    stop({ silent: true });
    clip = nextClip;
    timelineClock = clock;
    manualPaused = false;
    playPending = false;
    lastState = null;
    lastVolume = audio.volume;
    lastMuted = audio.muted ?? false;
    audio.loop = false;
    audio.muted = false;
    audio.src = mediaUrl;
    audio.preload = 'auto';
    stopped = false;
    try {
      await audio.play();
      report('playing');
      update();
      return { ok: true };
    } catch {
      stop({ silent: true });
      onState({ state: 'play-blocked', message: '浏览器要求用户手势后播放音频。' });
      return { ok: false, error: 'PLAY_BLOCKED' };
    }
  }

  function stop({ silent = false } = {}) {
    stopped = true;
    if (raf !== null) cancelFrame(raf);
    raf = null;
    playPending = false;
    manualPaused = false;
    audio.pause();
    audio.loop = false;
    audio.muted = lastMuted;
    audio.removeAttribute?.('src');
    audio.load?.();
    audio.volume = lastVolume;
    clip = null;
    timelineClock = null;
    lastState = null;
    if (!silent) report('stopped');
  }

  function destroy() {
    audio.removeEventListener?.('error', onDecodeError);
    stop({ silent: true });
  }

  return { start, pause, resume, seek, stop, destroy };
}

function isUsableClip(clip) {
  if (!clip || typeof clip !== 'object') return false;
  if (!Number.isFinite(clip.sourceInSec) || clip.sourceInSec < 0) return false;
  if (!Number.isFinite(clip.sourceOutSec) || clip.sourceOutSec <= clip.sourceInSec) return false;
  if (!Number.isFinite(clip.timelineStartSec) || clip.timelineStartSec < 0) return false;
  if (clip.loop === true && (!Number.isFinite(clip.loopDurationSec) || clip.loopDurationSec <= 0)) return false;
  return musicClipDuration(clip) > 0;
}