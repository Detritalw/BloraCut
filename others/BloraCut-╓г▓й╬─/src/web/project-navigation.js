import { $ } from './lib/query.js';
import { esc } from './lib/html.js';

export function createProjectNavigation({ api, setProject, getPreference, setPreference, report, resetPreview, resetAnalysisUi, select = $, documentRef = document, windowRef = window }) {
  let openingProject = null;

  async function loadProjects() {
    const { projects } = await api('/api/projects');
    select('#projectList').innerHTML = projects.length
      ? projects.map((project) => `<button class="project-item" data-project="${esc(project.projectId)}">${esc(project.name)}<span>r${project.revision}</span></button>`).join('')
      : '<div class="empty">尚无项目</div>';
    documentRef.querySelectorAll('[data-project]').forEach((button) => button.addEventListener('click', () => openProject(button.dataset.project)));
  }

  function openProject(projectId) {
    const run = (openingProject ?? Promise.resolve()).then(() => loadProject(projectId));
    openingProject = run.catch(() => {});
    return run;
  }

  async function createProject() {
    const name = windowRef.prompt('项目名称', '新项目');
    if (name === null) return;
    try {
      const { project } = await api('/api/projects', { method: 'POST', body: JSON.stringify({ name }) });
      await loadProjects();
      await openProject(project.projectId);
    } catch (error) { report(error); }
  }

  async function loadProject(projectId) {
    try {
      resetPreview();
      select('#playheadSeek').disabled = true;
      select('#playheadSeek').value = '0';
      select('#previewPlaceholder').innerHTML = '<strong>预览画布</strong>选择时间线视频片段后可播放。';
      const { project } = await api(`/api/projects/${encodeURIComponent(projectId)}`);
      resetAnalysisUi();
      setProject(project);
      setPreference('bloracut-last-project', JSON.stringify(projectId));
      select('#projectName').textContent = project.name;
      select('#revision').textContent = `Revision ${project.revision}`;
      select('#saveStatus').textContent = '已加载';
      select('#fileInput').disabled = false;
      select('#undo').disabled = !project.history.length;
      select('#redo').disabled = !project.redoStack.length;
      select('#errorMessage').textContent = '';
    } catch (error) {
      report(error);
    }
  }

  async function initialize() {
    await loadProjects();
    const recent = JSON.parse(getPreference('bloracut-last-project', 'null'));
    if (recent) await openProject(recent);
  }

  select('#newProject').addEventListener('click', createProject);
  select('#projectPicker').addEventListener('click', () => select('#projectList').scrollIntoView({ block: 'nearest' }));

  return { loadProjects, openProject, loadProject, initialize, createProject };
}
