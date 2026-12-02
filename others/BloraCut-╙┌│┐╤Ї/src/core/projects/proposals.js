import { randomUUID } from 'node:crypto';
import { canAdvanceRevision } from './revision.js';
import { isValidTimelineSnapshot } from './timeline-validation.js';

export function createProposalOperations({ getProject, mutate, clone }) {
  return {
    createProposal(projectId, prompt, baseRevision, operations) {
      return mutate(() => createProposalRecord(getProject(projectId), prompt, baseRevision, operations, clone));
    },
    decideProposal(projectId, proposalId, decision, operationValidator) {
      return mutate(() => decideProposalRecord(getProject(projectId), proposalId, decision, operationValidator, clone));
    },
  };
}

export function createProposalRecord(project, prompt, baseRevision, operations, clone) {
  if (!project) return null;
  if (typeof prompt !== 'string' || !prompt.trim() || !Number.isSafeInteger(baseRevision) || baseRevision < 0 || !Array.isArray(operations) || operations.length === 0) {
    return { error: 'INVALID_PROPOSAL' };
  }
  project.proposals ??= [];
  const proposal = {
    proposalId: `prop_${randomUUID()}`,
    projectId: project.projectId,
    baseRevision,
    summary: `演示提案：${prompt.slice(0, 120)}`,
    source: 'deterministic-demo',
    operations: clone(operations),
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  project.proposals.push(proposal);
  project.updatedAt = proposal.createdAt;
  return proposal;
}

export function decideProposalRecord(project, proposalId, decision, operationValidator, clone) {
  if (!project) return { error: 'NOT_FOUND' };
  const proposal = (project.proposals ?? []).find((item) => item.proposalId === proposalId);
  if (!proposal) return { error: 'PROPOSAL_NOT_FOUND' };
  if (proposal.status !== 'pending') return { error: 'PROPOSAL_ALREADY_DECIDED', proposal };
  if (decision === 'reject') {
    rejectProposal(project, proposal, proposalId);
    return { proposal, project };
  }
  if (decision !== 'accept') return { error: 'INVALID_DECISION' };
  if (proposal.baseRevision !== project.revision) {
    markProposalStale(project, proposal);
    return { stale: true, proposal, project };
  }
  if (!canAdvanceRevision(project.revision)) return { error: 'REVISION_EXHAUSTED' };
  if (!isValidTimelineSnapshot(project.timeline)) return { error: 'INVALID_TIMELINE_SNAPSHOT' };
  if (!Array.isArray(proposal.operations) || proposal.operations.length === 0 || typeof operationValidator !== 'function') {
    return { error: 'INVALID_PROPOSAL' };
  }
  const clipsById = indexClips(project.timeline.tracks);
  const validation = validateProposalOperations(proposal.operations, clipsById, project, operationValidator);
  if (validation.error) return validation;

  const before = clone(project.timeline);
  for (const operation of proposal.operations) {
    const clip = validation.clipsById.get(operation.clipId);
    clip.sourceInSec = operation.sourceInSec;
    clip.sourceOutSec = operation.sourceOutSec;
  }
  project.history.push(before);
  project.redoStack = [];
  project.revision += 1;
  project.updatedAt = new Date().toISOString();
  appendAudit(project, {
    type: 'proposal.accepted',
    proposalId,
    revision: project.revision,
    operations: clone(proposal.operations),
    at: project.updatedAt,
  });
  proposal.status = 'accepted';
  proposal.decidedAt = project.updatedAt;
  proposal.appliedRevision = project.revision;
  return { proposal, project };
}

function indexClips(tracks) {
  return new Map(tracks.flatMap((track) => track.clips.map((clip) => [clip.clipId, clip])));
}

function validateProposalOperations(operations, clipsById, project, operationValidator) {
  const changedClipIds = new Set();
  for (const operation of operations) {
    if (!isValidTrimOperation(operation) || changedClipIds.has(operation.clipId)) {
      return { error: 'INVALID_OPERATION', details: '提案包含重复或无效的片段引用。' };
    }
    changedClipIds.add(operation.clipId);
    let issue;
    try {
      issue = operationValidator(operation, project);
    } catch {
      return { error: 'INVALID_OPERATION', details: '提案操作校验失败。' };
    }
    if (issue) return { error: 'INVALID_OPERATION', details: issue };
    if (!clipsById.has(operation.clipId)) {
      return { error: 'INVALID_OPERATION', details: '提案引用了不存在的片段。' };
    }
    const clip = clipsById.get(operation.clipId);
    if (operation.sourceInSec < clip.sourceInSec || (clip.sourceOutSec !== null && operation.sourceOutSec > clip.sourceOutSec)) {
      return { error: 'INVALID_OPERATION', details: '提案片段范围超出原片范围。' };
    }
  }
  return { clipsById };
}

function isValidTrimOperation(operation) {
  return Boolean(operation && typeof operation === 'object' && !Array.isArray(operation)
    && operation.op === 'clip.trim'
    && typeof operation.clipId === 'string' && operation.clipId
    && Number.isFinite(operation.sourceInSec) && operation.sourceInSec >= 0
    && Number.isFinite(operation.sourceOutSec) && operation.sourceOutSec > operation.sourceInSec);
}

function rejectProposal(project, proposal, proposalId) {
  proposal.status = 'rejected';
  proposal.decidedAt = new Date().toISOString();
  project.updatedAt = proposal.decidedAt;
  appendAudit(project, { type: 'proposal.rejected', proposalId, at: project.updatedAt });
}

function markProposalStale(project, proposal) {
  proposal.status = 'stale';
  proposal.decidedAt = new Date().toISOString();
  project.updatedAt = proposal.decidedAt;
  appendAudit(project, { type: 'proposal.stale', proposalId: proposal.proposalId, revision: project.revision, at: project.updatedAt });
}

function appendAudit(project, entry) {
  project.auditLog ??= [];
  project.auditLog.push({ sequence: project.auditLog.length + 1, ...entry });
}
