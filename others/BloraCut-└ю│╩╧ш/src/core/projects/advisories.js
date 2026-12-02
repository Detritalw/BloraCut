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
  const createdAt = new Date().toISOString();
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
    createdAt,
    ...(stale ? { staleReason: 'PROJECT_REVISION_CHANGED_DURING_ANALYSIS' } : {}),
  };
  project.advisories.push(advisory);
  if (stale) appendAudit(project, { type: 'advisory.stale', advisoryId: advisory.advisoryId, sourceJobId: job.jobId, revision: project.revision, at: createdAt });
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
    appendAudit(project, { type: 'advisory.stale', advisoryId, sourceJobId: advisory.sourceJobId, revision: project.revision, at: project.updatedAt });
    return { stale: true, advisory, project };
  }
  if (!isStructurallyReviewable(advisory)) return { error: 'INVALID_ADVISORY' };
  if (typeof validate !== 'function') return { error: 'INVALID_ADVISORY' };
  let validation;
  try {
    validation = validate(advisory);
  } catch {
    return { error: 'INVALID_ADVISORY' };
  }
  if (validation) return { error: 'INVALID_ADVISORY', details: validation };
  advisory.status = 'accepted'; advisory.decidedAt = new Date().toISOString(); advisory.reviewedRevision = project.revision; advisory.applied = false; project.updatedAt = advisory.decidedAt;
  project.auditLog ??= [];
  project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'advisory.accepted-for-review', advisoryId, sourceJobId: advisory.sourceJobId, revision: project.revision, applied: false, at: project.updatedAt });
  return { advisory, project };
}

function isStructurallyReviewable(advisory) {
  const recommendation = advisory.recommendation;
  const effects = Array.isArray(recommendation?.structuredEffects)
    ? recommendation.structuredEffects
    : recommendation?.structuredEffect ? [recommendation.structuredEffect] : null;
  const effectsValid = Array.isArray(effects) && effects.length > 0 && effects.every(isReviewableEffect);
  const params = recommendation?.params;
  const legacyParamsValid = params && typeof params === 'object' && !Array.isArray(params)
    && Object.values(params).every((value) => typeof value === 'number' && Number.isFinite(value));
  return advisory.kind === 'color-recommendation'
    && typeof advisory.methodVersion === 'string' && advisory.methodVersion.length > 0
    && recommendation?.actionable === true
    && (effectsValid || legacyParamsValid)
    && typeof recommendation.recommendationId === 'string' && recommendation.recommendationId.length > 0
    && Array.isArray(recommendation.reasons) && recommendation.reasons.length > 0
    && recommendation.reasons.every((reason) => typeof reason === 'string' && reason.length > 0);
}

function isReviewableEffect(effect) {
  return Boolean(effect) && typeof effect === 'object' && !Array.isArray(effect)
    && typeof effect.effectId === 'string' && effect.effectId.length > 0
    && typeof effect.type === 'string' && effect.type.length > 0
    && effect.params && typeof effect.params === 'object' && !Array.isArray(effect.params)
    && Object.values(effect.params).every((value) => typeof value === 'number' && Number.isFinite(value))
    && (effect.keyframes === undefined || Array.isArray(effect.keyframes));
}

function rejectAdvisory(project, advisory, advisoryId) {
  advisory.status = 'rejected'; advisory.decidedAt = new Date().toISOString(); project.updatedAt = advisory.decidedAt;
  appendAudit(project, { type: 'advisory.rejected', advisoryId, sourceJobId: advisory.sourceJobId, at: project.updatedAt });
  return { advisory, project };
}

function appendAudit(project, entry) {
  project.auditLog ??= [];
  project.auditLog.push({ sequence: project.auditLog.length + 1, ...entry });
}
