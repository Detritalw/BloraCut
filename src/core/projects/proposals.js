import { randomUUID } from 'node:crypto';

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
  project.proposals ??= [];
  const proposal = { proposalId: `prop_${randomUUID()}`, projectId: project.projectId, baseRevision, summary: `演示提案：${prompt.slice(0, 120)}`, source: 'deterministic-demo', operations: clone(operations), status: 'pending', createdAt: new Date().toISOString() };
  project.proposals.push(proposal); project.updatedAt = proposal.createdAt;
  return proposal;
}

export function decideProposalRecord(project, proposalId, decision, operationValidator, clone) {
  if (!project) return { error: 'NOT_FOUND' };
  const proposal = (project.proposals ?? []).find((item) => item.proposalId === proposalId);
  if (!proposal) return { error: 'PROPOSAL_NOT_FOUND' };
  if (proposal.status !== 'pending') return { error: 'PROPOSAL_ALREADY_DECIDED', proposal };
  if (decision === 'reject') {
    proposal.status = 'rejected'; proposal.decidedAt = new Date().toISOString(); project.updatedAt = proposal.decidedAt; project.auditLog ??= []; project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'proposal.rejected', proposalId, at: project.updatedAt });
    return { proposal, project };
  }
  if (decision !== 'accept') return { error: 'INVALID_DECISION' };
  if (proposal.baseRevision !== project.revision) { proposal.status = 'stale'; proposal.decidedAt = new Date().toISOString(); project.updatedAt = proposal.decidedAt; return { stale: true, proposal, project }; }
  for (const operation of proposal.operations) {
    const issue = operationValidator(operation, project);
    if (issue) return { error: 'INVALID_OPERATION', details: issue };
  }
  const before = clone(project.timeline);
  for (const operation of proposal.operations) {
    const clip = project.timeline.tracks.flatMap((track) => track.clips).find((item) => item.clipId === operation.clipId);
    if (!clip) return { error: 'INVALID_OPERATION', details: '提案引用了不存在的片段。' };
    clip.sourceInSec = operation.sourceInSec;
    clip.sourceOutSec = operation.sourceOutSec;
  }
  project.history.push(before); project.redoStack = []; project.revision += 1; project.updatedAt = new Date().toISOString();
  project.auditLog ??= [];
  project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'proposal.accepted', proposalId, revision: project.revision, operations: clone(proposal.operations), at: project.updatedAt });
  proposal.status = 'accepted'; proposal.decidedAt = project.updatedAt; proposal.appliedRevision = project.revision;
  return { proposal, project };
}
