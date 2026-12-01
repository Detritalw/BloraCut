import path from 'node:path';
import { createProjectRecord } from './projects/project-record.js';
import { createTimelineOperations, isAssetReferenced } from './projects/timeline.js';
import { createJobOperations } from './projects/jobs.js';
import { createAnalysisAdvisory } from './projects/advisories.js';
import { createAdvisoryOperations } from './projects/advisories.js';
import { createProposalOperations } from './projects/proposals.js';
import { createAssetOperations } from './projects/assets.js';
import { removeAssetRecord } from './projects/asset-record.js';
import { createHistoryOperations } from './projects/history.js';
import { createProjectFilePersistence } from './projects/file-persistence.js';

const clone = (value) => structuredClone(value);

export function createProjectStore({ filePath = process.env.BLORACUT_DATA_FILE ?? path.resolve('data/projects.json') } = {}) {
  let state = { schemaVersion: 1, projects: [], jobs: [] };
  let queue = Promise.resolve();
  const persistence = createProjectFilePersistence(filePath);

  async function load() {
    const loaded = await persistence.load();
    state = loaded.state;
    if (loaded.changed) await persistence.save(state);
  }

  function mutate(operation) {
    const next = queue.then(async () => {
      const previous = state;
      state = clone(state);
      try {
        const result = operation();
        if (result?.error) { state = previous; return clone(result); }
        await persistence.save(state);
        return clone(result);
      } catch (error) {
        state = previous;
        throw error;
      }
    });
    queue = next.catch(() => {});
    return next;
  }

  function getFromState(projectId) {
    return state.projects.find((project) => project.projectId === projectId) ?? null;
  }

  const assetOperations = createAssetOperations({
    getProject: getFromState,
    getState: () => state,
    mutate,
    clone,
    removeAssetTransaction(projectId, assetId) {
      return mutate(() => {
        const project = getFromState(projectId);
        if (!project) return null;
        if (isAssetReferenced(project, assetId)) return { error: 'ASSET_IN_USE' };
        return removeAssetRecord(project, assetId);
      });
    },
  });
  const timelineOperations = createTimelineOperations({ getProject: getFromState, mutate, clone });
  const historyOperations = createHistoryOperations({ getProject: getFromState, mutate, clone });
  const jobOperations = createJobOperations({
    getJob: (jobId) => state.jobs.find((job) => job.jobId === jobId),
    getJobs: () => state.jobs,
    getState: () => state,
    getProject: getFromState,
    mutate,
    createAdvisory: createAnalysisAdvisory,
  });
  const proposalOperations = createProposalOperations({ getProject: getFromState, mutate, clone });
  const advisoryOperations = createAdvisoryOperations({ getProject: getFromState, mutate, clone });

  return {
    async ready() { await load(); },
    list() { return clone(state.projects); },
    get(projectId) { const project = getFromState(projectId); return project ? clone(project) : null; },
    create({ name }) {
      return mutate(() => createProjectRecord(state, name));
    },
    ...assetOperations,
    ...timelineOperations,
    ...proposalOperations,
    ...advisoryOperations,
    ...historyOperations,
    ...jobOperations,
  };
}
