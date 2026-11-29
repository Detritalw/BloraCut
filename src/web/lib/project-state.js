// Single browser current-project state owner (module-map: Web composition/state).
// Feature panels receive getProject/setProject callbacks; they must not keep
// their own copies of the project or write preview-only values into it.
// mutateProject serializes revision-bearing writes per project so rapid clicks
// cannot race each other with a stale baseRevision.
export function createProjectState({ onLoaded = () => {}, onError = () => {} } = {}) {
  let activeProject = null;
  let mutationQueue = Promise.resolve();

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

  // task receives the freshest project snapshot at execution time (not click
  // time). Failures are reported and swallowed so one failed edit does not
  // poison later edits; returns the task result or null on failure/no project.
  function mutateProject(task, message) {
    const run = mutationQueue.then(async () => {
      const project = requireProject(message);
      if (!project) return null;
      try { return await task(project); }
      catch (error) { onError(error); return null; }
    });
    mutationQueue = run.catch(() => {});
    return run;
  }

  return { getProject, setProject, requireProject, mutateProject };
}

export function createPreferences(storage = globalThis.localStorage) {
  function setPreference(key, value) { try { storage.setItem(key, String(value)); } catch {} }
  function getPreference(key, fallback) { try { return storage.getItem(key) ?? fallback; } catch { return fallback; } }
  const reserved = new Set(['bloracut-last-project']);
  function resetPreferences() {
    try {
      for (const key of Object.keys(storage)) if (key.startsWith('bloracut-') && !reserved.has(key)) storage.removeItem(key);
    } catch {}
  }
  return { setPreference, getPreference, resetPreferences };
}
