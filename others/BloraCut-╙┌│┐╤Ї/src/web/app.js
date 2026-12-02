// Browser composition root (module-map: Web composition/state).
// Creates the single project-state instance and wires feature panels through
// injected callbacks. State and mutation serialization live in project-state.js.
import { createPreviewController } from '/preview-controller.js';
import { createBgmPreview } from '/bgm-preview-controller.js';
import { $ } from './lib/query.js';
import { createApi } from './lib/api.js';
import { createProjectState } from './lib/project-state.js';
import { createPreferences } from './lib/preferences.js';
import { createPreviewPresenter } from './preview/presenter.js';
import { mountWorkbench } from './composition.js';

const api = createApi();
const { setPreference, getPreference, resetPreferences } = createPreferences();
const timelineVideo = $('#timelineVideo');
const bgmAudio = $('#bgmAudio');
const previewPresenter = createPreviewPresenter();

function report(error) { $('#errorMessage').textContent = error.message; $('#saveStatus').textContent = '操作失败'; }

const previewController = createPreviewController({ video: timelineVideo, onTime: previewPresenter.renderTime, onState: previewPresenter.renderState });
const bgmPreview = createBgmPreview({ audio: bgmAudio, onState: (state) => { if (state.state === 'play-blocked' || state.state === 'decode-error') report(new Error(state.message)); } });

let workbench;
const projectState = createProjectState({
  onError: report,
  onLoaded: () => workbench?.refresh(),
});
const { getProject, setProject, requireProject, mutateProject } = projectState;
workbench = mountWorkbench({
  api,
  projectState: { getProject, setProject, requireProject, mutateProject },
  report,
  previewController,
  bgmPreview,
  timelineVideo,
  preferences: { setPreference, getPreference, resetPreferences },
});

try { await workbench.navigation.initialize(); }
catch (error) { report(error); }
