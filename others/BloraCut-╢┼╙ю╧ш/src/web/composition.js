import { createProjectNavigation } from './project-navigation.js';
import { mountAssetsPanel } from './features/assets.js';
import { mountTimelinePanel } from './features/timeline.js';
import { mountPreviewPanel } from './features/preview.js';
import { mountClipSettings } from './features/clip-settings.js';
import { mountAnalysisReviewPanel } from './features/analysis-review.js';
import { mountProposalPanel } from './features/proposals.js';
import { mountExportPanel } from './features/export.js';
import { mountLayout } from './features/layout.js';
import { mountPrototypeDemos } from './analysis/prototype-demos.js';
import { createAssetClipController } from './timeline/asset-clip-controller.js';

export function mountWorkbench({ api, projectState, report, previewController, bgmPreview, timelineVideo, preferences }) {
  let assetsPanel;
  let timelinePanel;
  let clipSettings;
  let exportPanel;
  const clipSelection = { clipId: null };
  const previewPanel = mountPreviewPanel({ ...projectState, api, report, previewController, bgmPreview, timelineVideo });
  const reviewPanel = mountAnalysisReviewPanel({ ...projectState, api, report, previewController, bgmPreview, timelineVideo });
  const navigation = createProjectNavigation({
    api,
    setProject: projectState.setProject,
    ...preferences,
    report,
    resetPreview: previewPanel.resetPreview,
    resetAnalysisUi: reviewPanel.resetAnalysisUi,
  });
  const panelContext = { ...projectState, api, report, previewController, bgmPreview, timelineVideo, openProject: navigation.openProject, loadProjects: navigation.loadProjects };
  const assetClipController = createAssetClipController({ api, mutateProject: projectState.mutateProject, setProject: projectState.setProject, openProject: navigation.openProject, report });
  mountProposalPanel(panelContext);
  assetsPanel = mountAssetsPanel({ ...panelContext, previewAsset: previewPanel.previewAsset, resetPreview: previewPanel.resetPreview, addAssetToTimeline: assetClipController.addAsset });
  clipSettings = mountClipSettings({ ...panelContext, selection: clipSelection, onSelectionChanged: () => timelinePanel?.renderTimeline() });
  timelinePanel = mountTimelinePanel({ ...panelContext, onSelectClip: clipSettings.selectClip, getSelectedClipId: clipSettings.getSelectedClipId });
  mountPrototypeDemos({ api, getProject: projectState.getProject, report });
  exportPanel = mountExportPanel(panelContext);
  mountLayout(preferences);
  return {
    navigation,
    previewPanel,
    reviewPanel,
    refresh() {
      assetsPanel?.renderAssets();
      clipSettings?.render();
      timelinePanel?.renderTimeline();
      exportPanel?.renderTracks();
    },
  };
}
