import { canAdvanceRevision } from './revision.js';
import { validateTimeline } from './timeline-validation.js';

export function createHistoryOperations({ getProject, mutate, clone }) {
  function move(projectId, baseRevision, direction) {
    return mutate(() => {
      const project = getProject(projectId);
      if (!project) return { error: 'NOT_FOUND' };
      if (project.revision !== baseRevision) return { error: 'REVISION_CONFLICT', project };
      if (!canAdvanceRevision(project.revision)) return { error: 'REVISION_EXHAUSTED' };
      const source = direction === 'undo' ? project.history : project.redoStack;
      const destination = direction === 'undo' ? project.redoStack : project.history;
      const emptyError = direction === 'undo' ? 'NOTHING_TO_UNDO' : 'NOTHING_TO_REDO';
      if (!source.length) return { error: emptyError };
      const assetsById = new Map((project.assets ?? []).map((asset) => [asset.assetId, asset]));
      if (!validateTimeline(source.at(-1), { assetsById })) return { error: 'INVALID_HISTORY_SNAPSHOT' };
      destination.push(clone(project.timeline));
      project.timeline = source.pop();
      project.revision += 1;
      project.updatedAt = new Date().toISOString();
      project.auditLog ??= [];
      project.auditLog.push({ sequence: project.auditLog.length + 1, type: `timeline.${direction}`, revision: project.revision, at: project.updatedAt });
      return { project };
    });
  }

  return {
    undo(projectId, baseRevision) { return move(projectId, baseRevision, 'undo'); },
    redo(projectId, baseRevision) { return move(projectId, baseRevision, 'redo'); },
  };
}
