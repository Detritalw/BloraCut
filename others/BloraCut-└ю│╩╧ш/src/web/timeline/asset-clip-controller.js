export function createAssetClipController({ api, mutateProject, setProject, openProject, report }) {
  async function addAsset(assetId) {
    return mutateProject(async (activeProject) => {
      const asset = activeProject.assets.find((item) => item.assetId === assetId);
      if (!asset) throw new Error('素材已不存在，请刷新后重试。');
      const track = activeProject.timeline.tracks.find((item) => item.kind === asset.kind) || activeProject.timeline.tracks[0];
      if (!track) throw new Error('请先添加视频或音频轨');
      const duration = asset.durationSec ?? 5;
      const timelineStartSec = Math.max(0, ...track.clips.map((clip) => clip.timelineStartSec + (clip.sourceOutSec === null ? 5 : (clip.sourceOutSec - clip.sourceInSec) / (clip.speed?.rate ?? 1))));
      try {
        const { project } = await api(`/api/projects/${activeProject.projectId}/operations`, { method: 'POST', body: JSON.stringify({ baseRevision: activeProject.revision, operation: { op: 'clip.add', trackId: track.trackId, assetId, sourceInSec: 0, sourceOutSec: duration, timelineStartSec } }) });
        setProject(project);
        return project;
      } catch (error) {
        if (error.code === 'REVISION_CONFLICT') {
          await openProject(activeProject.projectId);
          report(new Error('项目版本已变化，已为你刷新到最新版本；请重试刚才的操作。'));
          return null;
        }
        throw error;
      }
    });
  }

  return { addAsset };
}
