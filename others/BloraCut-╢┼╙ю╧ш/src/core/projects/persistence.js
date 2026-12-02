import { isValidTimelineSnapshot, validateTimeline } from './timeline-validation.js';
import { canAdvanceEventSequence } from './event-sequence.js';
import { isStorageNameForAsset } from '../media/types.js';

export function migrateProjectStore(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('数据文件 schema 无效');
  if (parsed.schemaVersion === 0 && Array.isArray(parsed.projects)) {
    if (!parsed.projects.every((project) => isProjectRecord(project, { legacy: true }))) throw new Error('数据文件 schema 无效');
    const state = {
      schemaVersion: 1,
      projects: parsed.projects.map((project) => ({
        ...project,
        schemaVersion: 1,
        assets: project.assets ?? [],
        history: project.history ?? [],
        redoStack: project.redoStack ?? [],
        proposals: project.proposals ?? [],
        advisories: project.advisories ?? [],
        auditLog: project.auditLog ?? [],
      })),
      jobs: [],
    };
    validateStoreIdentity(state);
    return { migrated: true, state };
  }
  if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.projects) || !parsed.projects.every((project) => isProjectRecord(project))
    || !Array.isArray(parsed.jobs) || !parsed.jobs.every(isJobRecord)) throw new Error('数据文件 schema 无效');
  validateStoreIdentity(parsed);
  return { migrated: false, state: parsed };
}

function validateStoreIdentity(state) {
  const projectIds = new Set();
  const assetIds = new Set();
  const proposalIds = new Set();
  const advisoryIds = new Set();
  for (const project of state.projects) {
    if (projectIds.has(project.projectId)) throw new Error('数据文件包含重复 projectId');
    projectIds.add(project.projectId);
    if (project.revision !== undefined && (!Number.isSafeInteger(project.revision) || project.revision < 0 || project.revision === Number.MAX_SAFE_INTEGER)) throw new Error('数据文件 schema 无效：revision');
    for (const field of ['history', 'redoStack', 'proposals', 'advisories', 'auditLog']) {
      if (project[field] !== undefined && !Array.isArray(project[field])) throw new Error(`数据文件 schema 无效：${field}`);
    }
    for (const proposal of project.proposals ?? []) {
      if (!isProposalRecord(proposal, project.projectId) || proposalIds.has(proposal.proposalId)) throw new Error('数据文件 schema 无效：proposal');
      proposalIds.add(proposal.proposalId);
    }
    for (const advisory of project.advisories ?? []) {
      if (!isAdvisoryRecord(advisory, project.projectId) || advisoryIds.has(advisory.advisoryId)) throw new Error('数据文件 schema 无效：advisory');
      advisoryIds.add(advisory.advisoryId);
    }
    if (project.history !== undefined && (!Array.isArray(project.history) || !project.history.every(isTimelineSnapshot))
      || project.redoStack !== undefined && (!Array.isArray(project.redoStack) || !project.redoStack.every(isTimelineSnapshot))) throw new Error('数据文件 schema 无效：历史快照');
    validateAuditLog(project.auditLog ?? []);
    const projectAssets = new Map();
    for (const asset of project.assets) {
      if (!asset || typeof asset !== 'object' || Array.isArray(asset)
        || typeof asset.assetId !== 'string' || !asset.assetId || assetIds.has(asset.assetId)
        || !['video', 'audio', 'image', 'other'].includes(asset.kind)
        || !['registered', 'ready'].includes(asset.status)
        || (asset.storageName !== undefined && !isStorageNameForAsset(asset.storageName, asset.assetId))) throw new Error('数据文件 schema 无效：无效或重复 assetId');
      assetIds.add(asset.assetId);
      projectAssets.set(asset.assetId, asset);
    }
    if (!validateTimeline(project.timeline, { assetsById: projectAssets })) throw new Error('数据文件 schema 无效：Timeline 或 asset 引用');
  }
  const jobsById = new Map();
  for (const job of state.jobs) {
    if (jobsById.has(job.jobId) || !projectIds.has(job.projectId)) throw new Error('数据文件包含重复 jobId 或无效 projectId 引用');
    jobsById.set(job.jobId, job);
  }
  for (const project of state.projects) {
    if (project.advisories?.some((advisory) => {
      const job = jobsById.get(advisory.sourceJobId);
      return !job || job.projectId !== project.projectId || job.kind !== 'analyze' || job.status !== 'completed'
        || job.input?.assetId !== advisory.assetId;
    })) throw new Error('数据文件 schema 无效：advisory sourceJobId');
  }
}

function validateAuditLog(entries) {
  if (entries.some((entry, index) => !isAuditEntry(entry, index + 1))) {
    throw new Error('数据文件 schema 无效：审计日志');
  }
}

function isAuditEntry(entry, expectedSequence) {
  return Boolean(entry && typeof entry === 'object' && !Array.isArray(entry)
    && entry.sequence === expectedSequence
    && typeof entry.type === 'string' && entry.type.length > 0
    && typeof entry.at === 'string' && Number.isFinite(Date.parse(entry.at)));
}

function isTimelineSnapshot(timeline) {
  return isValidTimelineSnapshot(timeline);
}

function isProposalRecord(proposal, projectId) {
  if (!(proposal && typeof proposal === 'object' && !Array.isArray(proposal)
    && typeof proposal.proposalId === 'string' && proposal.proposalId
    && proposal.projectId === projectId
    && Number.isSafeInteger(proposal.baseRevision) && proposal.baseRevision >= 0
    && typeof proposal.summary === 'string'
    && typeof proposal.source === 'string'
    && Array.isArray(proposal.operations) && proposal.operations.length > 0
    && ['pending', 'accepted', 'rejected', 'stale'].includes(proposal.status)
    && typeof proposal.createdAt === 'string' && Number.isFinite(Date.parse(proposal.createdAt))
    && (proposal.decidedAt === undefined || (typeof proposal.decidedAt === 'string' && Number.isFinite(Date.parse(proposal.decidedAt))))
    && (proposal.appliedRevision === undefined || (Number.isSafeInteger(proposal.appliedRevision) && proposal.appliedRevision >= 0)))) return false;
  if (proposal.status === 'pending') return proposal.decidedAt === undefined && proposal.appliedRevision === undefined;
  if (proposal.status === 'accepted') return proposal.decidedAt !== undefined && proposal.appliedRevision !== undefined;
  return proposal.decidedAt !== undefined && proposal.appliedRevision === undefined;
}

function isAdvisoryRecord(advisory, projectId) {
  if (!(advisory && typeof advisory === 'object' && !Array.isArray(advisory)
    && typeof advisory.advisoryId === 'string' && advisory.advisoryId
    && advisory.projectId === projectId
    && typeof advisory.kind === 'string' && advisory.kind
    && typeof advisory.sourceJobId === 'string' && advisory.sourceJobId
    && typeof advisory.assetId === 'string' && advisory.assetId
    && Number.isSafeInteger(advisory.baseRevision) && advisory.baseRevision >= 0
    && typeof advisory.methodVersion === 'string'
    && advisory.recommendation && typeof advisory.recommendation === 'object' && !Array.isArray(advisory.recommendation)
    && ['pending', 'accepted', 'rejected', 'stale'].includes(advisory.status)
    && typeof advisory.createdAt === 'string' && Number.isFinite(Date.parse(advisory.createdAt))
    && (advisory.decidedAt === undefined || (typeof advisory.decidedAt === 'string' && Number.isFinite(Date.parse(advisory.decidedAt)))))) return false;
  if (advisory.status === 'pending') return advisory.decidedAt === undefined && advisory.reviewedRevision === undefined && advisory.applied === undefined;
  if (advisory.status === 'accepted') return advisory.decidedAt !== undefined
    && advisory.reviewedRevision === advisory.baseRevision && advisory.applied === false;
  const staleAtCreation = advisory.status === 'stale' && advisory.staleReason === 'PROJECT_REVISION_CHANGED_DURING_ANALYSIS';
  return (advisory.decidedAt !== undefined || staleAtCreation)
    && advisory.reviewedRevision === undefined && advisory.applied === undefined;
}

function isProjectRecord(project, { legacy = false } = {}) {
  return Boolean(project && typeof project === 'object' && !Array.isArray(project)
    && typeof project.projectId === 'string' && project.projectId.length > 0
    && (Array.isArray(project.assets) || (legacy && project.assets === undefined))
    && project.timeline && typeof project.timeline === 'object' && !Array.isArray(project.timeline)
    && Array.isArray(project.timeline.tracks)
    && project.timeline.tracks.every((track) => track && typeof track === 'object' && !Array.isArray(track) && Array.isArray(track.clips)));
}

function isJobRecord(job) {
  if (!job || typeof job !== 'object' || Array.isArray(job)
    || typeof job.jobId !== 'string' || !job.jobId
    || typeof job.projectId !== 'string' || !job.projectId
    || typeof job.kind !== 'string' || !job.kind
    || !['queued', 'running', 'completed', 'failed', 'cancelled'].includes(job.status)
    || (job.progress !== undefined && (!Number.isFinite(job.progress) || job.progress < 0 || job.progress > 1))
    || (job.error !== undefined && job.error !== null && typeof job.error !== 'string')
    || (job.createdAt !== undefined && (typeof job.createdAt !== 'string' || !Number.isFinite(Date.parse(job.createdAt))))
    || (job.finishedAt !== undefined && (typeof job.finishedAt !== 'string' || !Number.isFinite(Date.parse(job.finishedAt))))
    || (job.result !== undefined && (!job.result || typeof job.result !== 'object' || Array.isArray(job.result)))
    || (job.sequence !== undefined && (!Number.isSafeInteger(job.sequence) || job.sequence < 0 || job.sequence === Number.MAX_SAFE_INTEGER))
    || (job.status === 'running' && !canAdvanceEventSequence(job.sequence ?? 0))
    || (job.events !== undefined && (!Array.isArray(job.events) || !job.events.every(isJobEvent)))) return false;
  if (job.status === 'completed' && ((job.progress !== undefined && job.progress !== 1) || job.error)) return false;
  if (job.status === 'failed' && job.error === null) return false;
  if (job.status === 'failed' && job.result !== undefined) return false;
  if (['queued', 'running', 'cancelled'].includes(job.status) && job.error) return false;
  if (['queued', 'running'].includes(job.status) && job.result !== undefined) return false;
  if (['queued', 'running'].includes(job.status) && job.finishedAt !== undefined) return false;
  if (['completed', 'failed', 'cancelled'].includes(job.status) && job.finishedAt === null) return false;
  if (job.events?.length) {
    const eventSequences = job.events.map((event) => event.sequence);
    if (eventSequences.some((sequence, index) => index > 0 && sequence !== eventSequences[index - 1] + 1)) return false;
    if (job.sequence !== undefined && eventSequences.at(-1) !== job.sequence) return false;
  }
  return true;
}

function isJobEvent(event) {
  return Boolean(event && typeof event === 'object' && !Array.isArray(event)
    && Number.isSafeInteger(event.sequence) && event.sequence > 0 && event.sequence < Number.MAX_SAFE_INTEGER
    && typeof event.type === 'string' && event.type.length > 0
    && typeof event.createdAt === 'string' && Number.isFinite(Date.parse(event.createdAt)));
}

export function recoverInterruptedJobs(state, now = new Date().toISOString()) {
  if (state.jobs.some((job) => job.status === 'running' && !canAdvanceEventSequence(job.sequence ?? 0))) {
    throw new Error('无法安全恢复事件序号耗尽的运行中任务');
  }
  let recovered = false;
  for (const job of state.jobs) {
    if (job.status !== 'running') continue;
    job.status = 'failed';
    job.error = '服务重启时任务中断；请创建新的任务。';
    job.finishedAt = now;
    job.sequence = (job.sequence ?? 0) + 1;
    job.events ??= [];
    job.events.push({ sequence: job.sequence, type: 'failed', createdAt: job.finishedAt, error: job.error });
    recovered = true;
  }
  return recovered;
}
