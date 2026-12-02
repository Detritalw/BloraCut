import { esc } from '../lib/html.js';

function clipDuration(clip) {
  if (clip.sourceOutSec === null) return 5;
  return Math.max(.25, (clip.sourceOutSec - clip.sourceInSec) / (clip.speed?.rate ?? 1));
}

function trackExtent(track) {
  const endPositions = track.clips.map((clip) => {
    const duration = clip.sourceOutSec === null
      ? 5
      : (clip.sourceOutSec - clip.sourceInSec) / (clip.speed?.rate ?? 1);
    return (clip.timelineStartSec + duration) * 12 + 60;
  });
  return Math.max(400, ...endPositions);
}

function renderClip(clip, project) {
  const asset = project.assets.find((item) => item.assetId === clip.assetId);
  const label = asset?.displayName ?? '素材';
  const title = asset?.displayName ?? clip.assetId;
  const duration = clipDuration(clip);
  const left = 87 + clip.timelineStartSec * 12;
  const width = Math.max(48, duration * 12);
  return `<div class="clip" data-preview-clip="${esc(clip.clipId)}" title="${esc(title)} · ${clip.timelineStartSec}s" style="left:${left}px;width:${width}px"><span>${esc(label)}</span><button type="button" data-move-clip="${esc(clip.clipId)}" aria-label="向后移动片段">→</button><button type="button" data-remove-clip="${esc(clip.clipId)}" aria-label="删除片段">×</button></div>`;
}

function renderTrack(track, project) {
  const width = Math.ceil(trackExtent(track) + 87);
  const clips = track.clips.length
    ? track.clips.map((clip) => renderClip(clip, project)).join('')
    : '<div class="track-empty">从左侧素材库登记后添加片段</div>';
  return `<div class="track" style="min-width:${width}px"><span class="track-label">${esc(track.name)}</span>${clips}</div>`;
}

export function renderTimeline(project) {
  const tracks = project.timeline.tracks ?? [];
  const content = tracks.length
    ? tracks.map((track) => renderTrack(track, project)).join('')
    : '<div class="empty">添加视频或音频轨道开始编辑</div>';
  return `<div id="timelinePlayhead" class="timeline-playhead"></div>${content}`;
}
