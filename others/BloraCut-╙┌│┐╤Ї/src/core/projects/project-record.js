import { randomUUID } from 'node:crypto';

export function createProjectSchema({ projectId, name, now }) {
  return {
    schemaVersion: 1,
    projectId,
    name: name.trim(),
    revision: 0,
    createdAt: now,
    updatedAt: now,
    assets: [],
    timeline: { tracks: [] },
    history: [],
    redoStack: [],
    proposals: [],
    advisories: [],
    auditLog: [],
  };
}

export function createProjectRecord(state, name, now = new Date().toISOString()) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) return { error: 'INVALID_PROJECT_NAME' };
  const project = createProjectSchema({ projectId: `prj_${randomUUID()}`, name, now });
  state.projects.push(project);
  return project;
}
