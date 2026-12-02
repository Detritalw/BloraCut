// Owns browser current-project state and its single mutation queue.
// Feature panels receive getProject/setProject callbacks; they must not keep
// their own copies of the project or write preview-only values into it.
// mutateProject serializes revision-bearing writes per project so rapid clicks
// cannot race each other with a stale baseRevision.
export function createProjectState({ onLoaded = () => {}, onError = () => {} } = {}) {
  let activeProject = null;
  let projectGeneration = 0;
  let mutationQueue = Promise.resolve();

  function getProject() { return activeProject; }

  function setProject(project) {
    if (activeProject?.projectId !== project?.projectId) projectGeneration += 1;
    activeProject = project;
    onLoaded(project);
    return project;
  }

  function requireProject(message = '请先创建或选择项目') {
    if (!activeProject) { reportError(new Error(message)); return null; }
    return activeProject;
  }

  // task receives the freshest project snapshot at execution time (not click
  // time). Failures are reported and swallowed so one failed edit does not
  // poison later edits; returns the task result or null on failure/no project.
  function mutateProject(task, message) {
    const submittedGeneration = projectGeneration;
    const run = mutationQueue.then(async () => {
      const project = requireProject(message);
      if (!project) return null;
      if (projectGeneration !== submittedGeneration) {
        reportError(new Error('项目已切换，刚才的操作未应用；请重试。'));
        return null;
      }
      try { return await task(project); }
      catch (error) { reportError(error); return null; }
    });
    mutationQueue = run.catch(() => {});
    return run;
  }

  function reportError(error) {
    try { onError(error); } catch {}
  }

  return { getProject, setProject, requireProject, mutateProject };
}
