import path from 'node:path';
import { createProjectRecord } from './projects/project-record.js';
import { createTimelineOperations, isAssetReferenced } from './projects/timeline.js';
import { createJobOperations } from './projects/jobs.js';
import { createAdvisoryOperations, createAnalysisAdvisory } from './projects/advisories.js';
import { createProposalOperations } from './projects/proposals.js';
import { createAssetOperations } from './projects/assets.js';
import { removeAssetRecord } from './projects/asset-record.js';
import { createHistoryOperations } from './projects/history.js';
import { createProjectFilePersistence } from './projects/file-persistence.js';

const clone = (value) => structuredClone(value);

export function createProjectStore({
  filePath = process.env.BLORACUT_DATA_FILE ?? path.resolve('data/projects.json'),
  persistence = createProjectFilePersistence(filePath),
} = {}) {
  let state = { schemaVersion: 1, projects: [], jobs: [] };
  let queue = Promise.resolve();
  let activeDraft = null;
  let initialization;
  async function load() {
    const loaded = await persistence.load();
    if (loaded.changed) await persistence.save(loaded.state);
    state = loaded.state;
  }

  function ensureInitialized() {
    if (!initialization) {
      initialization = load().catch((error) => {
        initialization = undefined;
        throw error;
      });
    }
    return initialization;
  }

  function mutate(operation) {
    const next = queue.then(async () => {
      await ensureInitialized();
      const draft = clone(state);
      activeDraft = draft;
      let result;
      try {
        result = operation();
      } finally {
        activeDraft = null;
      }
      if (result?.error) return clone(result);
      await persistence.save(draft);
      state = draft;
      return clone(result);
    });
    queue = next.catch(() => {});
    return next;
  }

  function currentState() {
    return activeDraft ?? state;
  }

  function getProject(projectId) {
    return currentState().projects.find((project) => project.projectId === projectId) ?? null;
  }

  const assetOperations = createAssetOperations({
    getProject,
    getState: currentState,
    mutate,
    clone,
    removeAssetTransaction(projectId, assetId) {
      return mutate(() => {
        const project = getProject(projectId);
        if (!project) return null;
        if (isAssetReferenced(project, assetId)) return { error: 'ASSET_IN_USE' };
        return removeAssetRecord(project, assetId);
      });
    },
  });
  const timelineOperations = createTimelineOperations({ getProject, mutate, clone });
  const historyOperations = createHistoryOperations({ getProject, mutate, clone });
  const getJob = (jobId) => currentState().jobs.find((job) => job.jobId === jobId);
  const getJobs = () => currentState().jobs;
  const jobOperations = createJobOperations({
    getJob,
    getJobs,
    getState: currentState,
    getProject,
    mutate,
    createAdvisory: createAnalysisAdvisory,
  });
  const proposalOperations = createProposalOperations({ getProject, mutate, clone });
  const advisoryOperations = createAdvisoryOperations({ getProject, mutate, clone });

  return {
    ready: ensureInitialized,
    list() { return clone(currentState().projects); },
    get(projectId) { const project = getProject(projectId); return project ? clone(project) : null; },
    create({ name }) {
      return mutate(() => createProjectRecord(currentState(), name));
    },
    ...assetOperations,
    ...timelineOperations,
    ...proposalOperations,
    ...advisoryOperations,
    ...historyOperations,
    ...jobOperations,
  };
}
