import { randomUUID } from 'node:crypto';

export function createAdvisoryOperations({ getProject, mutate, clone }) {
  return {
    listAdvisories(projectId) {
      const project = getProject(projectId);
      return project ? clone(project.advisories ?? []) : null;
    },
    decideAdvisory(projectId, advisoryId, decision, validate) {
      return mutate(() => decideAdvisoryRecord(getProject(projectId), advisoryId, decision, validate));
    },
  };
}

export function createAnalysisAdvisory(project, job, result, baseRevision, cloneValue = structuredClone) {
  if (!result?.validation?.complete || !result?.recommendation?.actionable) return null;
  project.advisories ??= [];
  const stale = project.revision !== baseRevision;
  const advisory = {
    advisoryId: `adv_${randomUUID()}`,
    kind: 'color-recommendation',
    sourceJobId: job.jobId,
    projectId: project.projectId,
    assetId: job.input?.assetId,
    baseRevision,
    methodVersion: result.methodVersion,
    recommendation: cloneValue(result.recommendation),
    status: stale ? 'stale' : 'pending',
    createdAt: new Date().toISOString(),
    ...(stale ? { staleReason: 'PROJECT_REVISION_CHANGED_DURING_ANALYSIS' } : {}),
  };
  project.advisories.push(advisory);
  return advisory;
}

export function decideAdvisoryRecord(project, advisoryId, decision, validate) {
  if (!project) return { error: 'PROJECT_NOT_FOUND' };
  const advisory = (project.advisories ?? []).find((item) => item.advisoryId === advisoryId);
  if (!advisory) return { error: 'ADVISORY_NOT_FOUND' };
  if (advisory.status === 'stale' && decision === 'reject') return rejectAdvisory(project, advisory, advisoryId);
  if (advisory.status !== 'pending') return { error: 'ADVISORY_ALREADY_DECIDED', advisory };
  if (decision === 'reject') return rejectAdvisory(project, advisory, advisoryId);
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
}

function rejectAdvisory(project, advisory, advisoryId) {
  advisory.status = 'rejected'; advisory.decidedAt = new Date().toISOString(); project.updatedAt = advisory.decidedAt;
  project.auditLog ??= [];
  project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'advisory.rejected', advisoryId, sourceJobId: advisory.sourceJobId, at: project.updatedAt });
  return { advisory, project };
}
