import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createProjectRecord, addRegisteredAsset, addImportedAssetRecord, removeAssetRecord, applyTimelineOperation } from './projects/domain.js';

const clone = (value) => structuredClone(value);

export function createProjectStore({ filePath = process.env.BLORACUT_DATA_FILE ?? path.resolve('data/projects.json') } = {}) {
  let state = { schemaVersion: 1, projects: [], jobs: [] };
  let queue = Promise.resolve();

  async function load() {
    await mkdir(path.dirname(filePath), { recursive: true });
    try {
      const parsed = JSON.parse(await readFile(filePath, 'utf8'));
      if (parsed.schemaVersion === 0 && Array.isArray(parsed.projects)) {
        state = { schemaVersion: 1, projects: parsed.projects.map((project) => ({ ...project, schemaVersion: 1, history: project.history ?? [], redoStack: project.redoStack ?? [], proposals: project.proposals ?? [], advisories: project.advisories ?? [], auditLog: project.auditLog ?? [] })), jobs: [] };
        await persist();
        return;
      }
      if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.projects) || !Array.isArray(parsed.jobs)) {
        throw new Error('数据文件 schema 无效');
      }
      state = parsed;
      let interrupted = false;
      for (const job of state.jobs) {
        if (job.status === 'running') {
          job.status = 'failed';
          job.error = '服务重启时任务中断；请创建新的任务。';
          job.finishedAt = new Date().toISOString();
          job.sequence = (job.sequence ?? 0) + 1;
          job.events ??= [];
          job.events.push({ sequence: job.sequence, type: 'failed', createdAt: job.finishedAt, error: job.error });
          interrupted = true;
        }
      }
      if (interrupted) await persist();
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw new Error(`无法读取项目数据：${error.message}`, { cause: error });
    }
  }

  async function persist() {
    await mkdir(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(state, null, 2), { mode: 0o600, flag: 'wx' });
    await rename(temporary, filePath);
  }

  function mutate(operation) {
    const next = queue.then(async () => {
      const previous = state;
      state = clone(state);
      try {
        const result = operation();
        if (result?.error) { state = previous; return clone(result); }
        await persist();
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

  return {
    async ready() { await load(); },
    list() { return clone(state.projects); },
    get(projectId) { const project = getFromState(projectId); return project ? clone(project) : null; },
    create({ name }) {
      return mutate(() => createProjectRecord(state, name));
    },
    addAsset(projectId, input) {
      return mutate(() => {
        const project = getFromState(projectId);
        return project ? addRegisteredAsset(project, input) : null;
      });
    },
    addImportedAsset(projectId, media) {
      return mutate(() => {
        const project = getFromState(projectId);
        return project ? addImportedAssetRecord(project, media) : null;
      });
    },
    removeAsset(projectId, assetId) {
      return mutate(() => {
        const project = getFromState(projectId);
        return project ? removeAssetRecord(project, assetId) : null;
      });
    },
    findAsset(assetId) {
      for (const project of state.projects) {
        const asset = project.assets.find((item) => item.assetId === assetId);
        if (asset) return { projectId: project.projectId, asset: clone(asset) };
      }
      return null;
    },
    applyOperation(projectId, baseRevision, operation) {
      return mutate(() => {
        const project = getFromState(projectId);
        if (!project) return { error: 'NOT_FOUND' };
        if (project.revision !== baseRevision) return { error: 'REVISION_CONFLICT', project };
        return applyTimelineOperation(project, operation, clone);
      });
    },
    createProposal(projectId, prompt, baseRevision, operations) {
      return mutate(() => {
        const project = getFromState(projectId);
        if (!project) return null;
        project.proposals ??= [];
        const proposal = { proposalId: `prop_${randomUUID()}`, projectId, baseRevision, summary: `演示提案：${prompt.slice(0, 120)}`, source: 'deterministic-demo', operations: clone(operations), status: 'pending', createdAt: new Date().toISOString() };
        project.proposals.push(proposal); project.updatedAt = proposal.createdAt;
        return proposal;
      });
    },
    decideProposal(projectId, proposalId, decision, operationValidator) {
      return mutate(() => {
        const project = getFromState(projectId);
        if (!project) return { error: 'NOT_FOUND' };
        const proposal = (project.proposals ?? []).find((item) => item.proposalId === proposalId);
        if (!proposal) return { error: 'PROPOSAL_NOT_FOUND' };
        if (proposal.status !== 'pending') return { error: 'PROPOSAL_ALREADY_DECIDED', proposal };
        if (decision === 'reject') { proposal.status = 'rejected'; proposal.decidedAt = new Date().toISOString(); project.updatedAt = proposal.decidedAt; project.auditLog ??= []; project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'proposal.rejected', proposalId, at: project.updatedAt }); return { proposal, project }; }
        if (decision !== 'accept') return { error: 'INVALID_DECISION' };
        if (decision === 'accept' && proposal.baseRevision !== project.revision) { proposal.status = 'stale'; proposal.decidedAt = new Date().toISOString(); project.updatedAt = proposal.decidedAt; return { stale: true, proposal, project }; }
        const operations = proposal.operations;
        for (const operation of operations) {
          const issue = operationValidator(operation, project);
          if (issue) return { error: 'INVALID_OPERATION', details: issue };
        }
        const before = clone(project.timeline);
        for (const operation of operations) {
          const clip = project.timeline.tracks.flatMap((track) => track.clips).find((item) => item.clipId === operation.clipId);
          // Validator contract guarantees the clip exists; guard anyway so a
          // faulty validator can never crash the shared mutation queue.
          if (!clip) return { error: 'INVALID_OPERATION', details: '提案引用了不存在的片段。' };
          clip.sourceInSec = operation.sourceInSec;
          clip.sourceOutSec = operation.sourceOutSec;
        }
        project.history.push(before); project.redoStack = []; project.revision += 1; project.updatedAt = new Date().toISOString();
        project.auditLog ??= [];
        project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'proposal.accepted', proposalId, revision: project.revision, operations: clone(operations), at: project.updatedAt });
        proposal.status = 'accepted'; proposal.decidedAt = project.updatedAt; proposal.appliedRevision = project.revision;
        return { proposal, project };
      });
    },
    undo(projectId, baseRevision) {
      return mutate(() => {
        const project = getFromState(projectId);
        if (!project) return { error: 'NOT_FOUND' };
        if (project.revision !== baseRevision) return { error: 'REVISION_CONFLICT', project };
        if (!project.history.length) return { error: 'NOTHING_TO_UNDO' };
        project.redoStack.push(clone(project.timeline)); project.timeline = project.history.pop(); project.revision += 1; project.updatedAt = new Date().toISOString();
        return { project };
      });
    },
    redo(projectId, baseRevision) {
      return mutate(() => {
        const project = getFromState(projectId);
        if (!project) return { error: 'NOT_FOUND' };
        if (project.revision !== baseRevision) return { error: 'REVISION_CONFLICT', project };
        if (!project.redoStack.length) return { error: 'NOTHING_TO_REDO' };
        project.history.push(clone(project.timeline)); project.timeline = project.redoStack.pop(); project.revision += 1; project.updatedAt = new Date().toISOString();
        return { project };
      });
    },
    createJob(input) {
      return mutate(() => {
        const existing = input.idempotencyKey && state.jobs.find((job) => job.projectId === input.projectId && job.idempotencyKey === input.idempotencyKey);
        if (existing) return existing;
        const now = new Date().toISOString();
        // The initial snapshot event carries the full job payload so SSE
        // clients receive status/input on first connect, not only on replay.
        const job = { schemaVersion: 1, jobId: `job_${randomUUID()}`, projectId: input.projectId, kind: input.kind, status: 'queued', progress: 0, sequence: 1, createdAt: now, error: null, ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}), ...(input.input ? { input: clone(input.input) } : {}) };
        job.events = [{ sequence: 1, type: 'snapshot', createdAt: now, progress: 0 }];
        state.jobs.push(job);
        return job;
      });
    },
    completeAnalysisJob(jobId, result, baseRevision) {
      return mutate(() => {
        const job = state.jobs.find((item) => item.jobId === jobId);
        if (!job) return { error: 'JOB_NOT_FOUND' };
        if (job.status === 'cancelled') return { error: 'JOB_CANCELLED' };
        if (job.status !== 'running' || job.kind !== 'analyze') return { error: 'INVALID_JOB_TRANSITION' };
        const project = getFromState(job.projectId);
        if (!project) return { error: 'PROJECT_NOT_FOUND' };
        let advisory = null;
        if (result?.validation?.complete && result?.recommendation?.actionable) {
          project.advisories ??= [];
          advisory = {
            advisoryId: `adv_${randomUUID()}`,
            kind: 'color-recommendation',
            sourceJobId: jobId,
            projectId: project.projectId,
            assetId: job.input?.assetId,
            baseRevision,
            methodVersion: result.methodVersion,
            recommendation: clone(result.recommendation),
            status: project.revision === baseRevision ? 'pending' : 'stale',
            createdAt: new Date().toISOString(),
            ...(project.revision !== baseRevision ? { staleReason: 'PROJECT_REVISION_CHANGED_DURING_ANALYSIS' } : {}),
          };
          project.advisories.push(advisory);
        }
        job.result = { ...clone(result), ...(advisory ? { advisoryId: advisory.advisoryId, advisoryStatus: advisory.status } : {}) };
        job.status = 'completed'; job.progress = 1; job.finishedAt = new Date().toISOString(); job.sequence += 1;
        job.events ??= [];
        job.events.push({ sequence: job.sequence, type: 'completed', createdAt: job.finishedAt, progress: 1 });
        return { job, advisory };
      });
    },
    listAdvisories(projectId) { const project = getFromState(projectId); return project ? clone(project.advisories ?? []) : null; },
    decideAdvisory(projectId, advisoryId, decision, validate) {
      return mutate(() => {
        const project = getFromState(projectId);
        if (!project) return { error: 'PROJECT_NOT_FOUND' };
        const advisory = (project.advisories ?? []).find((item) => item.advisoryId === advisoryId);
        if (!advisory) return { error: 'ADVISORY_NOT_FOUND' };
        if (advisory.status === 'stale' && decision === 'reject') {
          advisory.status = 'rejected'; advisory.decidedAt = new Date().toISOString(); project.updatedAt = advisory.decidedAt;
          project.auditLog ??= [];
          project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'advisory.rejected', advisoryId, sourceJobId: advisory.sourceJobId, at: project.updatedAt });
          return { advisory, project };
        }
        if (advisory.status !== 'pending') return { error: 'ADVISORY_ALREADY_DECIDED', advisory };
        if (decision === 'reject') {
          advisory.status = 'rejected'; advisory.decidedAt = new Date().toISOString(); project.updatedAt = advisory.decidedAt;
          project.auditLog ??= [];
          project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'advisory.rejected', advisoryId, sourceJobId: advisory.sourceJobId, at: project.updatedAt });
          return { advisory, project };
        }
        if (decision !== 'accept') return { error: 'INVALID_DECISION' };
        if (project.revision !== advisory.baseRevision) {
          advisory.status = 'stale'; advisory.decidedAt = new Date().toISOString(); project.updatedAt = advisory.decidedAt;
          return { stale: true, advisory, project };
        }
        const validation = validate(advisory);
        if (validation) return { error: 'INVALID_ADVISORY', details: validation };
        advisory.status = 'accepted'; advisory.decidedAt = new Date().toISOString(); advisory.reviewedRevision = project.revision; advisory.applied = false; project.updatedAt = advisory.decidedAt;
        project.auditLog ??= [];
        project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'advisory.accepted-for-review', advisoryId, sourceJobId: advisory.sourceJobId, revision: project.revision, applied: false, at: project.updatedAt });
        return { advisory, project };
      });
    },
    listJobs(projectId) { return clone(state.jobs.filter((job) => !projectId || job.projectId === projectId)); },
    getJob(jobId) { const job = state.jobs.find((item) => item.jobId === jobId); return job ? clone(job) : null; },
    transitionJob(jobId, status, { progress, error, result } = {}) {
      return mutate(() => {
        const job = state.jobs.find((item) => item.jobId === jobId);
        if (!job) return null;
        if (['completed', 'failed', 'cancelled'].includes(job.status)) return { error: 'JOB_TERMINAL' };
        if (!['running', 'completed', 'failed'].includes(status)) return { error: 'INVALID_JOB_TRANSITION' };
        if (status === 'running' && job.status !== 'queued') return { error: 'INVALID_JOB_TRANSITION' };
        if (status !== 'running' && job.status !== 'running') return { error: 'INVALID_JOB_TRANSITION' };
        job.status = status;
        if (Number.isFinite(progress)) job.progress = Math.max(0, Math.min(1, progress));
        if (status === 'completed') job.progress = 1;
        if (error) job.error = String(error).slice(0, 500);
        if (status === 'completed' && result) job.result = clone(result);
        job.sequence += 1;
        const now = new Date().toISOString();
        if (['completed', 'failed'].includes(status)) job.finishedAt = now;
        job.events ??= [];
        job.events.push({ sequence: job.sequence, type: status, createdAt: now, progress: job.progress, ...(job.error ? { error: job.error } : {}) });
        return job;
      });
    },
    cancelJob(jobId) {
      return mutate(() => { const job = state.jobs.find((item) => item.jobId === jobId); if (!job) return null; if (job.status === 'queued' || job.status === 'running') { job.status = 'cancelled'; job.sequence += 1; job.finishedAt = new Date().toISOString(); job.events ??= []; job.events.push({ sequence: job.sequence, type: 'cancelled', createdAt: job.finishedAt }); } return job; });
    },
    getJobEvents(jobId, afterSequence = 0) {
      const job = state.jobs.find((item) => item.jobId === jobId);
      return job ? clone((job.events ?? [{ sequence: job.sequence, type: 'snapshot' }]).filter((event) => event.sequence > afterSequence).map((event) => ({ ...event, job: { ...clone(job), events: undefined } }))) : null;
    },
  };
}
