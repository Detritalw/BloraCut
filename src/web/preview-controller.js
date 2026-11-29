export function createPreviewController({ video, onTime = () => {}, onState = () => {}, requestFrame = requestAnimationFrame, cancelFrame = cancelAnimationFrame, now = () => performance.now(), mediaUrl = (projectId, assetId) => `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/media` }) {
  let project = null;
  let clips = [];
  let timelineTimeSec = 0;
  let frameId = null;
  let previousNow = null;
  let playing = false;
  let generation = 0;
  let activeClip = null;
  let activeRate = 1;
  const listeners = [];

  const emit = (state, details = {}) => onState({ state, timelineTimeSec, ...details });
  const locate = (time) => clips.find((clip) => time >= clip.timelineStartSec && time < clip.timelineStartSec + (clip.sourceOutSec - clip.sourceInSec) / (clip.speed?.rate ?? 1)) ?? null;

  function clearListeners() {
    while (listeners.length) {
      const [target, type, handler] = listeners.pop();
      target.removeEventListener(type, handler);
    }
  }

  function detachSource() {
    generation += 1;
    clearListeners();
    video.pause();
    video.removeAttribute('src');
    video.load();
    activeClip = null;
  }

  function setClip(clip, keepPlaying) {
    if (!clip) {
      detachSource();
      video.style.filter = '';
      emit('gap');
      return;
    }
    if (activeClip?.clipId === clip.clipId) {
      syncCurrentClip();
      return;
    }
    detachSource();
    activeClip = clip;
    activeRate = clip.speed?.rate ?? 1;
    const sourceTime = clip.sourceInSec + (timelineTimeSec - clip.timelineStartSec) * activeRate;
    const currentGeneration = generation;
    emit('loading', { clipId: clip.clipId, assetId: clip.assetId });
    video.src = mediaUrl(project.projectId, clip.assetId);
    const onLoaded = async () => {
      if (currentGeneration !== generation || !activeClip) return;
      const maxTime = Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.02) : sourceTime;
      video.currentTime = Math.max(0, Math.min(sourceTime, maxTime));
      video.playbackRate = activeRate;
      emit('ready', { clipId: clip.clipId, assetId: clip.assetId, sourceTimeSec: video.currentTime });
      if (keepPlaying) {
        try { await video.play(); emit('playing', { clipId: clip.clipId }); }
        catch { playing = false; previousNow = null; emit('play-blocked', { message: '浏览器要求用户手势后播放。' }); }
      }
    };
    const onError = () => { if (currentGeneration === generation) { playing = false; emit('decode-error', { message: '浏览器无法解码该媒体格式。' }); } };
    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    video.addEventListener('error', onError, { once: true });
    listeners.push([video, 'loadedmetadata', onLoaded], [video, 'error', onError]);
    video.load();
  }

  function syncCurrentClip() {
    if (!activeClip || video.readyState < 1) return;
    const sourceTime = activeClip.sourceInSec + (timelineTimeSec - activeClip.timelineStartSec) * activeRate;
    const end = activeClip.sourceOutSec;
    if (sourceTime >= end) { video.pause(); video.currentTime = Math.max(activeClip.sourceInSec, end - 0.02); return; }
    if (Math.abs(video.currentTime - sourceTime) > 0.18) video.currentTime = Math.max(0, Math.min(sourceTime, end - 0.02));
  }

  function tick(timestamp) {
    if (!playing) return;
    if (previousNow !== null) timelineTimeSec += Math.max(0, Math.min(0.1, (timestamp - previousNow) / 1000));
    previousNow = timestamp;
    if (timelineTimeSec >= project.durationSec) {
      timelineTimeSec = project.durationSec;
      playing = false;
      previousNow = null;
      video.pause();
      emit('ended');
      return;
    }
    const clip = locate(timelineTimeSec);
    if (clip?.clipId !== activeClip?.clipId) setClip(clip, true);
    else syncCurrentClip();
    onTime(timelineTimeSec);
    frameId = requestFrame(tick);
  }

  function validateSequence(nextProject) {
    const videoTracks = (nextProject.timeline?.tracks ?? []).filter((track) => track.kind === 'video');
    if (videoTracks.length !== 1) return { ok: false, reason: '试听预览仅支持一个视频轨。' };
    const ordered = [...videoTracks[0].clips].sort((a, b) => a.timelineStartSec - b.timelineStartSec);
    if (!ordered.length) return { ok: false, reason: '时间线上没有视频片段。' };
    let cursor = 0;
    for (const clip of ordered) {
      if (clip.effects?.length || (clip.speed?.rate ?? 1) !== 1) return { ok: false, reason: '试听预览仅支持 1× 且无特效片段。' };
      if (!Number.isFinite(clip.sourceInSec) || !Number.isFinite(clip.sourceOutSec) || clip.sourceOutSec <= clip.sourceInSec) return { ok: false, reason: '片段源范围无效。' };
      if (Math.abs(clip.timelineStartSec - cursor) > 0.001) return { ok: false, reason: '试听预览暂不支持片段间隙或重叠。' };
      cursor += clip.sourceOutSec - clip.sourceInSec;
    }
    return { ok: true, clips: ordered, durationSec: cursor };
  }

  async function play(nextProject) {
    stop();
    const validation = validateSequence(nextProject);
    if (!validation.ok) { emit('unsupported', { message: validation.reason }); return validation; }
    project = nextProject;
    clips = validation.clips.map((clip) => ({ ...clip, trackId: project.timeline.tracks.find((track) => track.kind === 'video')?.trackId, projectId: project.projectId }));
    project = { ...project, durationSec: validation.durationSec };
    if (timelineTimeSec >= validation.durationSec) timelineTimeSec = 0;
    playing = true;
    previousNow = now();
    const clip = locate(timelineTimeSec) ?? clips[0];
    if (timelineTimeSec < clip.timelineStartSec) timelineTimeSec = clip.timelineStartSec;
    setClip(clip, true);
    frameId = requestFrame(tick);
    return { ok: true, durationSec: validation.durationSec };
  }

  function pause() {
    playing = false;
    previousNow = null;
    if (frameId !== null) cancelFrame(frameId);
    frameId = null;
    video.pause();
    if (project) emit('paused');
  }

  function stop() {
    pause();
    detachSource();
    project = null;
    clips = [];
    timelineTimeSec = 0;
    video.style.filter = '';
    emit('stopped');
  }

  function seek(time) {
    if (!project || !Number.isFinite(time)) return false;
    timelineTimeSec = Math.max(0, Math.min(project.durationSec, time));
    const clip = locate(timelineTimeSec);
    if (clip?.clipId !== activeClip?.clipId) setClip(clip, playing);
    else syncCurrentClip();
    onTime(timelineTimeSec);
    emit(clip ? 'seeked' : 'gap');
    return Boolean(clip);
  }

  function setFilter(filter) { video.style.filter = filter || ''; }
  function currentTime() { return timelineTimeSec; }
  function currentClip() { return activeClip; }
  function isPlaying() { return playing; }
  function destroy() { stop(); }

  return { play, pause, stop, seek, setFilter, currentTime, currentClip, isPlaying, destroy, validateSequence };
}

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
