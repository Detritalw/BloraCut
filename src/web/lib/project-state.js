// Single browser current-project state owner (module-map: Web composition/state).
// Feature panels receive getProject/setProject callbacks; they must not keep
// their own copies of the project or write preview-only values into it.
export function createProjectState({ onLoaded = () => {}, onError = () => {} } = {}) {
  let activeProject = null;

  function getProject() { return activeProject; }

  function setProject(project) {
    activeProject = project;
    onLoaded(project);
    return project;
  }

  function requireProject(message = '请先创建或选择项目') {
    if (!activeProject) { onError(new Error(message)); return null; }
    return activeProject;
  }

  return { getProject, setProject, requireProject };
}

export function createPreferences(storage = globalThis.localStorage) {
  function setPreference(key, value) { try { storage.setItem(key, String(value)); } catch {} }
  function getPreference(key, fallback) { try { return storage.getItem(key) ?? fallback; } catch { return fallback; } }
  return { setPreference, getPreference };
}
