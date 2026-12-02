import { validatePreviewSequence } from './preview/sequence.js';
import { createTimelineClock } from './preview/timeline-clock.js';
import { createPreviewClipPlayer } from './preview/clip-player.js';

export function createPreviewController({ video, onTime = () => {}, onState = () => {}, requestFrame = requestAnimationFrame, cancelFrame = cancelAnimationFrame, now = () => performance.now(), mediaUrl = (projectId, assetId) => `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/media` }) {
  let project = null;
  let clips = [];
  let timelineTimeSec = 0;
  let playing = false;
  const clock = createTimelineClock({ requestFrame, cancelFrame, now, onTick: advance });

  const emit = (state, details = {}) => onState({ state, timelineTimeSec, ...details });
  const locate = (time) => clips.find((clip) => time >= clip.timelineStartSec && time < clip.timelineStartSec + (clip.sourceOutSec - clip.sourceInSec) / (clip.speed?.rate ?? 1)) ?? null;
  const clipPlayer = createPreviewClipPlayer({
    video,
    getProject: () => project,
    getTimelineTime: () => timelineTimeSec,
    isPlaying: () => playing,
    stopClock: () => { playing = false; clock.stop(); },
    onDecodeError: () => { playing = false; },
    emit,
    mediaUrl,
  });

  function advance(elapsedSec) {
    if (!playing) { clock.stop(); return; }
    timelineTimeSec += elapsedSec;
    if (timelineTimeSec >= project.durationSec) {
      timelineTimeSec = project.durationSec;
      playing = false;
      clock.stop();
      video.pause();
      emit('ended');
      return;
    }
    const clip = locate(timelineTimeSec);
    if (clip?.clipId !== clipPlayer.currentClip()?.clipId) clipPlayer.setClip(clip, true);
    else clipPlayer.sync();
    onTime(timelineTimeSec);
  }

  async function play(nextProject) {
    stop();
    const validation = validatePreviewSequence(nextProject);
    if (!validation.ok) { emit('unsupported', { message: validation.reason }); return validation; }
    project = nextProject;
    clips = validation.clips.map((clip) => ({ ...clip, trackId: project.timeline.tracks.find((track) => track.kind === 'video')?.trackId, projectId: project.projectId }));
    project = { ...project, durationSec: validation.durationSec };
    if (timelineTimeSec >= validation.durationSec) timelineTimeSec = 0;
    playing = true;
    const clip = locate(timelineTimeSec) ?? clips[0];
    if (timelineTimeSec < clip.timelineStartSec) timelineTimeSec = clip.timelineStartSec;
    clipPlayer.setClip(clip, true);
    clock.start();
    return { ok: true, durationSec: validation.durationSec };
  }

  function pause() {
    playing = false;
    clock.stop();
    video.pause();
    if (project) emit('paused');
  }

  function stop() {
    pause();
    clipPlayer.detach();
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
    if (clip?.clipId !== clipPlayer.currentClip()?.clipId) clipPlayer.setClip(clip, playing);
    else clipPlayer.sync();
    onTime(timelineTimeSec);
    emit(clip ? 'seeked' : 'gap');
    return Boolean(clip);
  }

  function setFilter(filter) { video.style.filter = filter || ''; }

  function setOriginalAudio({ gain = 1, muted = false } = {}) {
    const volume = Number.isFinite(gain) ? Math.max(0, Math.min(1, gain)) : 1;
    video.volume = volume;
    video.muted = Boolean(muted) || volume === 0;
  }

  function currentTime() { return timelineTimeSec; }
  function currentClip() { return clipPlayer.currentClip(); }
  function isPlaying() { return playing; }
  function destroy() { stop(); }

  return { play, pause, stop, seek, setFilter, setOriginalAudio, currentTime, currentClip, isPlaying, destroy, validateSequence: validatePreviewSequence };
}
