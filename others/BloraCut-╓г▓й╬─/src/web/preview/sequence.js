export function validatePreviewSequence(nextProject) {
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
