export function createHistoryOperations({ getProject, mutate, clone }) {
  function move(projectId, baseRevision, direction) {
    return mutate(() => {
      const project = getProject(projectId);
      if (!project) return { error: 'NOT_FOUND' };
      if (project.revision !== baseRevision) return { error: 'REVISION_CONFLICT', project };
      const source = direction === 'undo' ? project.history : project.redoStack;
      const destination = direction === 'undo' ? project.redoStack : project.history;
      const emptyError = direction === 'undo' ? 'NOTHING_TO_UNDO' : 'NOTHING_TO_REDO';
      if (!source.length) return { error: emptyError };
      destination.push(clone(project.timeline));
      project.timeline = source.pop();
      project.revision += 1;
      project.updatedAt = new Date().toISOString();
      return { project };
    });
  }

  return {
    undo(projectId, baseRevision) { return move(projectId, baseRevision, 'undo'); },
    redo(projectId, baseRevision) { return move(projectId, baseRevision, 'redo'); },
  };
}
