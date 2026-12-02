import { basicColorToCssFilter, readBasicColor } from '../lib/speed-color.js';

export function createPreviewClipPlayer({ video, getProject, getTimelineTime, isPlaying, stopClock, onDecodeError, emit, mediaUrl }) {
  let generation = 0;
  let activeClip = null;
  let activeRate = 1;
  const listeners = [];

  function clearListeners() {
    while (listeners.length) {
      const [target, type, handler] = listeners.pop();
      target.removeEventListener(type, handler);
    }
  }

  function detach() {
    generation += 1;
    clearListeners();
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.style.filter = '';
    activeClip = null;
  }

  function sync() {
    if (!activeClip || video.readyState < 1) return;
    const sourceTime = activeClip.sourceInSec + (getTimelineTime() - activeClip.timelineStartSec) * activeRate;
    const end = activeClip.sourceOutSec;
    if (sourceTime >= end) {
      video.pause();
      video.currentTime = Math.max(activeClip.sourceInSec, end - 0.02);
      return;
    }
    if (Math.abs(video.currentTime - sourceTime) > 0.18) video.currentTime = Math.max(0, Math.min(sourceTime, end - 0.02));
  }

  function setClip(clip, keepPlaying) {
    if (!clip) {
      detach();
      video.style.filter = '';
      emit('gap');
      return;
    }
    if (activeClip?.clipId === clip.clipId) {
      activeRate = clip.speed?.rate ?? 1;
      video.playbackRate = activeRate;
      video.style.filter = basicColorToCssFilter(readBasicColor(clip.effects));
      sync();
      return;
    }
    detach();
    activeClip = clip;
    activeRate = clip.speed?.rate ?? 1;
    video.style.filter = basicColorToCssFilter(readBasicColor(clip.effects));
    video.preservesPitch = true;
    const sourceTime = clip.sourceInSec + (getTimelineTime() - clip.timelineStartSec) * activeRate;
    const currentGeneration = generation;
    emit('loading', { clipId: clip.clipId, assetId: clip.assetId });
    video.src = mediaUrl(getProject().projectId, clip.assetId);
    const onLoaded = async () => {
      if (currentGeneration !== generation || !activeClip) return;
      const maxTime = Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.02) : sourceTime;
      video.currentTime = Math.max(0, Math.min(sourceTime, maxTime));
      video.playbackRate = activeRate;
      emit('ready', { clipId: clip.clipId, assetId: clip.assetId, sourceTimeSec: video.currentTime });
      if (!keepPlaying) return;
      try {
        await video.play();
        if (currentGeneration === generation && activeClip?.clipId === clip.clipId && isPlaying()) emit('playing', { clipId: clip.clipId });
      } catch {
        if (currentGeneration === generation && activeClip?.clipId === clip.clipId) {
          stopClock();
          emit('play-blocked', { message: '浏览器要求用户手势后播放。' });
        }
      }
    };
    const onError = () => {
      if (currentGeneration !== generation) return;
      onDecodeError();
      emit('decode-error', { message: '浏览器无法解码该媒体格式。' });
    };
    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    video.addEventListener('error', onError, { once: true });
    listeners.push([video, 'loadedmetadata', onLoaded], [video, 'error', onError]);
    video.load();
  }

  return { setClip, sync, detach, currentClip: () => activeClip };
}
